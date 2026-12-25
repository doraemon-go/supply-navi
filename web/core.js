(function(root){
"use strict";
const clean=v=>String(v??"").normalize("NFKC").trim();
const fold=v=>clean(v).toLowerCase().replace(/[ぁ-ゖ]/g,c=>String.fromCharCode(c.charCodeAt(0)+96))
 // A dash typed between katakana is a long-vowel mark (カロナ-ル).
 .replace(/([ァ-ヶー])[-‐‑‒–—―−](?=[ァ-ヶ])/g,"$1ー").replace(/\s+/g," ");
const compact=v=>fold(v).replace(/\s/g,"");
const searchable=v=>fold(v).replace(/(\d),(?=\d{3})/g,"$1");
const terms=q=>searchable(q).replace(/、/g," ").split(" ").filter(Boolean);
// A number must start at its own boundary, so 5mg finds neither 2.5mg nor 25mg.
function has(text,t){
 if(!/^\d/.test(t))return text.includes(t);
 for(let i=text.indexOf(t);i>=0;i=text.indexOf(t,i+1))if(!i||!/[\d.]/.test(text[i-1]))return true;
 return false;
}
// カロナール500 also finds カロナール錠500: name and strength may be typed without a space.
const pieces=t=>/[ァ-ヶ一-龠]/.test(t)?t.replace(/([ァ-ヶー一-龠々]|[a-z]{2})(?=\d)/g,"$1 ").replace(/(\d[a-zμ%]*)(?=[ァ-ヶ一-龠])/g,"$1 ").split(" "):[t];
function finder(q){
 const list=terms(q).map(t=>[t,pieces(t)]);
 return text=>list.every(([t,p])=>has(text,t)||(p.length>1&&p.every(x=>has(text,x))));
}
// Candidates for a person to choose from. Never used for automatic matching.
function suggest(rows,name){
 const text=fold(name).replace(/ \| /g," "),bare=text.replace(/[「『(\[].*?[」』)\]]/g," ");
 const stem=(bare.match(/[ァ-ヶー]{3,}|[ァ-ヶー一-龠]{2,}/)||[""])[0],strength=(bare.match(/\d[\d.]*(?:mg|μg|g|ml|%)?/)||[""])[0];
 const tries=[text,bare,stem&&strength?stem+" "+strength:"",stem];
 for(let i=0;i<tries.length;i++){
  if(!terms(tries[i]).length)continue;
  const ok=finder(tries[i]),list=rows.filter(r=>ok(r.text));
  if(list.length)return {list,loose:i>0};
 }
 return {list:[],loose:false};
}
const cat=s=>s.includes("通常出荷")?"normal":s.includes("限定出荷")?"limited":s.includes("供給停止")?"stopped":"unknown";
const jp={normal:"通常出荷",limited:"限定出荷",stopped:"供給停止",unknown:"不明",all:"全品目"};
const aliases={
 name:["医薬品名","薬品名","採用薬名","販売名","品名","薬剤名","商品名","医薬品名称","品目名","薬剤名称","薬品名称","販売名称","商品名称","採用薬品名"],
 yj:["YJコード","個別医薬品コード","個別医薬品コード(YJコード)","YJ"],
 hot:["HOTコード","HOT","HOT13","HOT9","HOT7","HOT11","基準番号(HOTコード)","HOTコード(13桁)","基準番号(HOT番号)"],
 jan:["JANコード","JAN","統一商品コード(JANコード)"],
 gs1:["GS1コード","GS1","GTIN","GTINコード","販売包装単位コード","調剤包装単位コード","販売包装単位のGTIN","調剤包装単位のGTIN"]
};
function keyFor(raw){
 const s=compact(raw).replace(/[「」\s]/g,"");
 for(const [key,list] of Object.entries(aliases))if(list.some(v=>compact(v)===s))return key;
 if(/^(個別医薬品コード|yjコード)/.test(s))return "yj";
 if(/^(基準番号.*hot|hot(コード|番号|[0-9]))/.test(s))return "hot";
 if(/^(販売包装単位|調剤包装単位).*(コード|gtin)/.test(s))return "gs1";
 return "";
}
function readRows(matrix){
 const hi=matrix.slice(0,30).findIndex(r=>r.some(x=>keyFor(x)));
 if(hi<0)throw Error("列名を認識できません。テンプレートの見出しを使用してください。");
 const keys=matrix[hi].map(keyFor);
 return matrix.slice(hi+1).map(r=>{
  const obj={name:"",yj:"",hot:"",jan:"",gs1:""};
  r.forEach((val,i)=>{const k=keys[i],v=clean(val);if(k&&v&&!obj[k].split(" | ").some(x=>compact(x)===compact(v)))obj[k]=obj[k]?obj[k]+" | "+v:v});
  return obj;
 }).filter(r=>Object.values(r).some(Boolean));
}
function ids(kind,v){
 const parts=clean(v).split(/\s*\|\s*/).filter(Boolean);
 return parts.map(s=>{
  if(kind==="yj")return s.toUpperCase();
  if(kind==="gs1"){
    const m=s.match(/^(?:\(01\)|\]C101)(\d{14})(?:$|\(.*|.*)/);
    if(m)return m[1];
    if(/^01\d{14}$/.test(s))return s.slice(2);
  }
  return s;
 });
}
function push(map,k,v){if(!map.has(k))map.set(k,new Set());map.get(k).add(v)}
function buildCross(rows){
 const out=new Map();
 for(const r of rows){if(!r.yj)continue;const y=ids("yj",r.yj);if(y.length!==1)continue;
  for(const kind of ["hot","jan","gs1"])for(const s of ids(kind,r[kind])){
    if(!/^\d+$/.test(s))continue;
    push(out,kind+":"+s,y[0]);
    if(kind==="hot"&&s.length===13)for(const len of [7,9,11])push(out,"hot:"+s.slice(0,len),y[0]);
  }
 }
 return out;
}
// A list may carry several name columns (医薬品名 and 販売名); each is looked up.
const named=(row,byName)=>[...new Set(String(row.name??"").split(" | ").flatMap(n=>byName.get(compact(n))||[]))];
function match(row,byId,byName,cross){
 if(row.manual){return byId.has(row.manual)?{id:row.manual,why:"手動照合"}:{id:"",why:"手動指定品は掲載終了",past:row.manual}}
 const choices=[];let unresolved=false,provided=false;
 for(const k of ["yj","hot","jan","gs1"])for(const code of ids(k,row[k])){
   provided=true; const set=k==="yj"?new Set([code]):cross.get(k+":"+code);
   if(!set?.size){unresolved=true;continue}
   choices.push(set);
 }
 if(provided){
   if(!choices.length||(unresolved&&!row.yj))return {id:"",why:"コード対応未確認"};
   let candidates=[...choices[0]].filter(id=>choices.every(set=>set.has(id)));
   if(candidates.length===1){const id=candidates[0];
    const names=named(row,byName);
    if(names.length&&!names.includes(id))return {id:"",why:"コードと販売名の不一致"};
    return byId.has(id)?{id,why:unresolved?"YJ一致（併記コード未確認）":"コード一致"}:{id:"",past:id,why:"公表データに該当なし"}}
   return {id:"",why:candidates.length?"複数の照合候補":"コード間の不一致"};
 }
 const names=named(row,byName);
 return names.length===1?{id:names[0],why:"販売名完全一致"}:{id:"",why:names.length?"同名の複数候補":"該当する販売名なし"};
}
// Use only dosage-form wording explicitly present in the approved product name.
const formPatterns=[
 /(?:口腔内崩壊錠|OD錠)/i, /(?:チュアブル錠)/, /(?:徐放性錠|徐放錠|CR錠|SR錠|LA錠|L錠|R錠)/i,
 /(?:腸溶錠|配合錠|舌下錠|バッカル錠|トローチ錠|発泡錠)/,
 /(?:徐放細粒|腸溶性顆粒|徐放顆粒|ドライシロップ|シロップ用)/,
 /(?:点眼懸濁液|点眼液|眼軟膏|点耳液|点鼻液|吸入液|吸入粉末剤)/,
 /(?:キット点滴静注用|点滴静注液|点滴静注用|静注液|静注用|注射液|注射用)/,
 /(?:軟膏|クリーム|ローション|テープ|パップ|坐剤|坐薬|内用液|シロップ|カプセル|細粒|顆粒|錠|散(?=$|[0-9(〈・%\s]))/
];
function namedForm(name){
 const text=clean(name).split(/[「『]/)[0];
 const modifiers=(text.match(/(?:徐放|腸溶|持続|放出制御|後発性|速放|懸濁|乳濁|リポソーム|プレフィルド|シリンジ|バッグ|キット|ペン|カートリッジ|皮下|筋注|静注|配合|小児|OD|CR|SR|LA)/gi)||[]).map(v=>v.toUpperCase());
 for(const p of formPatterns){const m=text.match(p);if(m)return {display:m[0],signature:[m[0].toUpperCase(),...modifiers].join("/")}}
 return {display:"",signature:""};
}
function prepare(snapshot){
 const rows=snapshot.rows.map(values=>{
   const r=Object.fromEntries(snapshot.fields.map((k,i)=>[k,values[i]||""]));
   const f=namedForm(r.name);r.form=f.display;r.signature=f.signature;
   r.category=cat(r.response);r.updated=[r.responseDate,r.otherDate].filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)).sort().pop()||"";
   r.text=searchable([r.name,r.ingredient,r.maker,r.yj,r.spec].join(" "));return r;
 });
 const byId=new Map(rows.map(r=>[r.yj,r]));const byName=new Map();
 for(const r of rows){const k=compact(r.name);if(!byName.has(k))byName.set(k,[]);byName.get(k).push(r.yj)}
 return {rows,byId,byName};
}
const standardYJ=yj=>/^\d{4}[A-Z0-9]{3}[A-Z][0-9]{4}$/.test(yj);
function comparable(r){
 if(!r.signature||!r.ingredient||!r.spec||!standardYJ(r.yj))return "";
 return [compact(r.ingredient),compact(r.spec),compact(r.route),r.signature,r.yj.slice(0,9)].join("|");
}
// strict: every published field agrees. related: same first 9 YJ digits, but wording differs or names no form.
function alternatives(rows,r){
 const key=comparable(r),strict=[],related=[];
 if(standardYJ(r.yj))for(const p of rows){
  if(p.yj===r.yj||p.maker===r.maker||p.yj.slice(0,9)!==r.yj.slice(0,9)||!standardYJ(p.yj))continue;
  (key&&comparable(p)===key?strict:related).push(p);
 }
 return {strict,related};
}
function dayJST(date=new Date()){return new Date(date.getTime()+9*3600000).toISOString().slice(0,10)}
function periodOK(date,n,today=dayJST()){const age=(Date.parse(today)-Date.parse(date))/86400000;return age>=0&&(!n||age<n)}
const api={clean,fold,compact,terms,finder,suggest,alternatives,cat,jp,readRows,buildCross,match,prepare,comparable,dayJST,periodOK};
root.Supply=api;if(typeof module!=="undefined")module.exports=api;
})(globalThis);
