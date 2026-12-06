// The worker reads only the official OOXML report, with a streaming worksheet reader.
export const SOURCE="https://www.mhlw.go.jp/stf/seisakunitsuite/bunya/kenkou_iryou/iryou/kouhatu-iyaku/04_00003.html";
export const fields="yj name ingredient spec maker route response volume reason outlook timing responseDate otherDate form".split(" ");
const needles=["YJコード","品名","成分名","規格単位","製造販売業者名","薬剤区分","「出荷対応」の状況","「出荷量」の現在の状況","供給停止の理由","供給停止の解消見込み","在庫消尽時期","報告内容として追加","以外の情報を更新した日"];
const decode=s=>s.replace(/\r\n?/g,"\n").replace(/&(amp|quot|apos|lt|gt|#x[0-9a-f]+|#\d+);/gi,(_,k)=>k[0]==="#"?String.fromCodePoint(k[1]==="x"?parseInt(k.slice(2),16):Number(k.slice(1))):({amp:"&",lt:"<",gt:">",quot:'"',apos:"'"}[k]));
const attr=(s,k)=>decode(s.match(new RegExp('(?:^|\\s)'+k+'=["\']([^"\']*)["\']'))?.[1]||"");
export function discover(html){
 const found=[];
 for(const a of html.matchAll(/<a\b([^>]+)>([\s\S]*?)<\/a>/gi)){
  const href=attr(a[1],"href"),text=decode(a[2].replace(/<[^>]+>/g,"")).normalize("NFKC");
  if(!href||!text.includes("医療用医薬品供給状況"))continue;
  const u=new URL(href,SOURCE),m=text.match(/令和\s*(\d+)\s*年\s*(\d+)\s*月\s*(\d+)\s*日/);
  if(m&&u.origin===new URL(SOURCE).origin&&u.pathname.toLowerCase().endsWith(".xlsx"))found.push({source:u.href,date:[2018+Number(m[1]),m[2].padStart(2,"0"),m[3].padStart(2,"0")].join("-")});
 }
 if(!found.length)throw Error("公表日の付いた公式Excelリンクが見つかりません");
 return found.sort((a,b)=>b.date.localeCompare(a.date))[0];
}
function zip(buffer){
 const bytes=new Uint8Array(buffer),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true);
 let end=bytes.length-22;while(end>=0&&end>bytes.length-65558&&u32(end)!==0x06054b50)end--;
 if(end<0||u32(end)!==0x06054b50)throw Error("ExcelのZIP構造を確認できません");
 const entries=new Map();let off=u32(end+16);
 for(let i=0;i<u16(end+10);i++){
  if(u32(off)!==0x02014b50)throw Error("Excel索引の形式が変更されました");
  const n=u16(off+28),extra=u16(off+30),comment=u16(off+32),name=new TextDecoder().decode(bytes.subarray(off+46,off+46+n));
  entries.set(name,{method:u16(off+10),size:u32(off+20),raw:u32(off+24),start:u32(off+42)});off+=46+n+extra+comment;
 }
 function stream(name){
  const e=entries.get(name);if(!e||e.raw>65000000)throw Error("Excel構造の確認が必要です "+name);
  const start=e.start+30+u16(e.start+26)+u16(e.start+28);
  const source=new Response(bytes.subarray(start,start+e.size)).body;
  if(e.method===0)return source;if(e.method===8)return source.pipeThrough(new DecompressionStream("deflate-raw"));
  throw Error("未対応のExcel圧縮形式");
 }
 return {has:k=>entries.has(k),stream,text:n=>new Response(stream(n)).text()};
}
function texts(xml){return [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(x=>decode(x[1])).join("")}
function parseCells(xml,strings){
 const row=[];
 for(const c of xml.matchAll(/<c\b([^>]*?)(?:\s*\/>|>([\s\S]*?)<\/c>)/g)){
  const letters=attr(c[1],"r").match(/^[A-Z]+/)?.[0];if(!letters)continue;
  const i=[...letters].reduce((n,l)=>26*n+l.charCodeAt(0)-64,0)-1;
  const raw=c[2]||"",type=attr(c[1],"t"),v=raw.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1]||"";
  row[i]=(type==="s"?strings[Number(v)]:type==="inlineStr"?texts(raw):decode(v)).trim();
 }
 return row;
}
function excelDate(s){
 if(!s)return "";
 const value=s.normalize("NFKC").trim();
 if(/^\d{4,5}(?:\.\d+)?$/.test(value))return new Date(Date.UTC(1899,11,30)+Math.floor(Number(value))*86400000).toISOString().slice(0,10);
 const parts=value.match(/^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?(?:[T ]\d{2}:.*)?$/);
 if(!parts)return s;
 const [,year,month,day]=parts, iso=[year,month.padStart(2,"0"),day.padStart(2,"0")].join("-");
 const stamp=Date.parse(iso);
 return Number.isFinite(stamp)&&new Date(stamp).toISOString().startsWith(iso)?iso:s;
}
export async function parseWorkbook(bytes){
 const z=zip(bytes);const book=await z.text("xl/workbook.xml"),rels=await z.text("xl/_rels/workbook.xml.rels");
 const targetSheet=[...book.matchAll(/<sheet\b([^>]*)>/g)].find(s=>attr(s[1],"name").includes("供給状況"));if(!targetSheet)throw Error("供給状況シートがありません");
 const rel=[...rels.matchAll(/<Relationship\b([^>]*)>/g)].find(r=>attr(r[1],"Id")===attr(targetSheet[1],"r:id"));if(!rel)throw Error("供給状況シート参照がありません");
 const target=attr(rel[1],"Target"),path=target.startsWith("/")?target.slice(1):"xl/"+target;
 const strings=z.has("xl/sharedStrings.xml")?[...(await z.text("xl/sharedStrings.xml")).matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(m=>texts(m[1])):[];
 const reader=z.stream(path).getReader(),decoder=new TextDecoder(),rows=[],seen=new Set();let rest="",mapping;
 while(true){
  const {value,done}=await reader.read();rest+=decoder.decode(value,{stream:!done});let end;
  while((end=rest.indexOf("</row>"))!==-1){
   const xml=rest.slice(0,end);rest=rest.slice(end+6);const row=parseCells(xml,strings);
   if(!mapping){
    const headers=row.map(s=>s?.normalize("NFKC").replaceAll("\n",""));if(!headers.some(s=>s?.includes("YJコード")))continue;
    mapping=needles.map((term,j)=>{const ids=headers.flatMap((s,i)=>s?.includes(term)&&!(j===9&&s.includes("在庫消尽"))?[i]:[]);if(ids.length!==1)throw Error("公表列の変更 "+term);return ids[0]});continue;
   }
   if(!row.some(Boolean))continue;
   const record=mapping.map(i=>row[i]||"");record[0]=record[0].normalize("NFKC").toUpperCase();
   if(!record[0]||!record[1]||seen.has(record[0]))throw Error("識別コードの欠損・重複または販売名欠損");
   seen.add(record[0]);record[11]=excelDate(record[11]);record[12]=excelDate(record[12]);record.push("");rows.push(record);
  }
  if(done)break;
 }
 if(rows.length<1000)throw Error("取得品目数が少なすぎます");return rows;
}
const category=s=>s.includes("通常出荷")?"normal":s.includes("限定出荷")?"limited":s.includes("供給停止")?"stopped":"unknown";
export function changes(prior,current,date){
 const a=new Map(prior.map(r=>[r[0],r])),b=new Map(current.map(r=>[r[0],r])),events=[];
 for(const id of [...new Set([...a.keys(),...b.keys()])].sort()){
  const x=a.get(id),y=b.get(id),r=y||x;
  const add=(kind,before="",after="")=>events.push({date,id,name:r[1],ingredient:r[2],maker:r[4],kind,before,after});
  if(!x){add("新規掲載","",y[6]);continue}if(!y){add("掲載終了",x[6],"");continue}
  if(x[6]!==y[6]){
   const old=category(x[6]),next=category(y[6]);let kind="出荷対応変更";
   if(next==="normal"&&["limited","stopped"].includes(old))kind="供給回復";
   else if(old==="stopped"&&next==="limited")kind="限定出荷で再開";
   else if(next==="stopped")kind="供給停止へ変更";else if(next==="limited"&&old!=="limited")kind="限定出荷へ変更";
   add(kind,x[6],y[6]);
  }
  const p=x.slice(9,11).filter(Boolean).join(" / "),q=y.slice(9,11).filter(Boolean).join(" / ");
  if(p!==q)add("解除・解消見込み等の変更",p,q);if(x[7]!==y[7])add("出荷量変更",x[7],y[7]);
 }
 return events;
}
