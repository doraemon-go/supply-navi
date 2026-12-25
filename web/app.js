"use strict";
const $=id=>document.getElementById(id);
const {clean,fold,compact,terms,finder,suggest,alternatives,cat,jp,prepare,match,readRows,buildCross,comparable,periodOK}=Supply;
const icons={search:'<circle cx="10.5" cy="10.5" r="6.8"/><path d="m16 16 4.7 4.7"/>',book:'<path d="M4 4h7q2 0 2 2v14q-1.5-2-4-2H4zM13 6q0-2 2-2h5v14h-4q-2 0-3 2"/>',history:'<path d="M3 11a9 9 0 1 1 1.8 6M3 4v7h7m2-4v5l4 2"/>',help:'<circle cx="12" cy="12" r="9"/><path d="M9.2 9a2.9 2.9 0 1 1 4.4 2.5Q12 12.5 12 14m0 3h.01"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/>',grid:'<rect x="3.5" y="3.5" width="6" height="6" rx="1"/><rect x="14.5" y="3.5" width="6" height="6" rx="1"/><rect x="3.5" y="14.5" width="6" height="6" rx="1"/><rect x="14.5" y="14.5" width="6" height="6" rx="1"/>',normal:'<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5 5.5-6"/>',limited:'<path d="m10.5 4-8 14a1.5 1.5 0 0 0 1.3 2.3h16.4a1.5 1.5 0 0 0 1.3-2.3l-8-14a1.8 1.8 0 0 0-3 0Z"/><path d="M12 9v4m0 3h.01"/>',stopped:'<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',unknown:'<circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/>',columns:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m6-16v16"/>',download:'<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',upload:'<path d="M12 16V4m-4 4 4-4 4 4M4 16v4h16v-4"/>',down:'<path d="m6 9 6 6 6-6"/>',sort:'<path d="m8 9 4-4 4 4m-8 6 4 4 4-4"/>',up:'<path d="m6 15 6-6 6 6"/>',left:'<path d="m15 6-6 6 6 6"/>',right:'<path d="m9 6 6 6-6 6"/>',database:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0"/>',external:'<path d="M13 4h7v7m0-7L10 14m0-8H4v14h14v-6"/>',x:'<path d="m6 6 12 12M18 6 6 18"/>'};
const icon=name=>'<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(icons[name]||"")+'</svg>';
document.querySelectorAll("[data-icon]").forEach(n=>n.outerHTML=icon(n.dataset.icon));
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const nfmt=n=>Number(n).toLocaleString("ja-JP");
const val=v=>clean(v)||"未公表";
const ymd=s=>s?s.replaceAll("-","/"):"未公表";
const strip=v=>clean(v).replace(/^[①-⑳]/,"").replace(/^[1-9](?=[限通供])|^[0-9ア-エ]+[.:]\s*/,"");
const volume=v=>clean(v).replace(/^(Aプラス|[A-D])[.]\s*/,"")||"未公表";
const tag=(c,raw="")=>'<span class="tag '+c+'">'+icon(c)+esc(c==="unknown"&&raw?raw:jp[c])+'</span>';
const responseHint=v=>(v.match(/[（(](.*)[）)]/)||[])[1]||"";
const S={...prepare({fields:[],rows:[]}),events:[],meta:{},master:[],cross:new Map(),crossRows:[],adopted:new Set(),past:new Set(),results:[],history:[],tab:"search",status:"all",page:1,hpage:1,mpage:1,mscope:"all",sort:"updated",dir:-1,showSummary:true,cols:["name","spec","response","volume","updated"],imported:""};
const columnLabels={name:"医薬品名 / 一般名",spec:"規格単位",maker:"製造販売業者",response:"出荷対応",volume:"出荷量",updated:"情報更新日",ingredient:"一般名・成分名",form:"剤形（販売名表記）",route:"薬剤区分",reason:"供給制限の理由",outlook:"解除・解消見込み",timing:"解除・解消／在庫消尽時期",responseDate:"出荷対応更新日",otherDate:"その他の更新日",yj:"YJコード",makerUrl:"メーカー公式案内"};
const kinds=["すべて","限定出荷へ変更","供給停止へ変更","供給回復","限定出荷で再開","解除・解消見込み等の変更","新規掲載","掲載終了","出荷対応変更","出荷量変更"];
$("changeKind").innerHTML=kinds.map(x=>'<option>'+esc(x)+'</option>').join("");
const collator=new Intl.Collator("ja",{numeric:true,sensitivity:"base"});
let pageSize=25;
let dbPromise;
function db(){if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{const q=indexedDB.open("supply-navi-local-v1",1);q.onupgradeneeded=()=>q.result.createObjectStore("settings");q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)});return dbPromise}
async function storage(key,value){const conn=await db();return new Promise((resolve,reject)=>{const write=value!==undefined;const t=conn.transaction("settings",write?"readwrite":"readonly");const s=t.objectStore("settings");const q=write?s.put(value,key):s.get(key);t.oncomplete=()=>resolve(q.result);t.onerror=t.onabort=()=>reject(t.error||Error("端末への保存に失敗しました"))})}
function notify(msg){$("toast").textContent=msg;clearTimeout(notify.timer);notify.timer=setTimeout(()=>$("toast").textContent="",4300)}
function dialog(title,body){$("dialogTitle").textContent=title;$("dialogBody").innerHTML=body;if(!$("dialog").open)$("dialog").showModal();$("dialog").scrollTop=0}
function empty(head,detail=""){return '<div class="empty"><strong>'+esc(head)+'</strong>'+esc(detail)+'</div>'}
function pagination(id,page,total,which){
 const max=Math.max(1,Math.ceil(total/pageSize));$(id).innerHTML='<span>'+nfmt(total?1+(page-1)*pageSize:0)+'–'+nfmt(Math.min(page*pageSize,total))+' / '+nfmt(total)+' 件</span><div class="buttons"><button class="iconbtn" data-pager="'+which+'" data-go="'+(page-1)+'" aria-label="前のページ" '+(page<=1?"disabled":"")+'>'+icon("left")+'</button><span class="pagecurrent">'+page+' / '+max+'</span><button class="iconbtn" data-pager="'+which+'" data-go="'+(page+1)+'" aria-label="次のページ" '+(page>=max?"disabled":"")+'>'+icon("right")+'</button></div>';
}
function getValue(r,k){
 if(k==="updated"||k.endsWith("Date"))return ymd(r[k]);
 if(k==="makerUrl")return "未公表";
 if(["reason","outlook","route"].includes(k)){const t=strip(r[k]);return t==="-"?"該当なし":val(t)}
 if(k==="volume")return val(r.volume);
 return val(r[k]);
}
function medButton(r){return '<button class="drug" data-drug="'+esc(r.yj)+'">'+esc(clean(r.name))+'</button>'+(S.adopted.has(r.yj)?'<span class="hospital">採用</span>':'')}
function inlineNotice(r){
 if(!S.showSummary||!$("only").checked||!["limited","stopped"].includes(S.status)||!S.adopted.has(r.yj))return "";
 const notice=window.supplyNotices?.[r.yj];
 if(notice?.reviewPending)return '<span class="inline-notice"><span class="notice-source">メーカー案内</span> '+noticeLink(notice)+' <span class="smallnote">本文未確認</span></span>';
 if(!notice?.brief)return "";
 const date=notice.documentMonth?"（"+notice.documentMonth+"）":"";
 return '<span class="inline-notice"><span class="notice-source">メーカー案内'+esc(date)+'</span> '+esc(notice.brief)+'</span>';
}
function cell(r,k){
 if(k==="name")return '<span class="product-title">'+medButton(r)+'</span>'+'<span class="sub">'+esc(val(r.ingredient))+'</span><span class="sub mobile-sub">'+esc(val(r.spec))+'</span>'+inlineNotice(r);
 if(k==="response")return tag(r.category,r.response)+(responseHint(r.response)?'<span class="sub">'+esc(responseHint(r.response))+'</span>':"");
 if(k==="volume")return '<span class="mobile-label">出荷量　</span>'+esc(volume(r.volume));
 return ((!["name","response","spec","maker","ingredient"].includes(k))?'<span class="mobile-label">'+esc(columnLabels[k])+'　</span>':'')+esc(getValue(r,k));
}
function reindex(){
 S.matched=S.master.map((r,i)=>({...match(r,S.byId,S.byName,S.cross),row:r,i}));
 S.adopted=new Set(S.matched.map(m=>m.id).filter(Boolean));S.past=new Set(S.matched.map(m=>m.id||m.past).filter(Boolean));
 const ended=new Map();
 for(const e of S.events){if(e.kind!=="掲載終了")continue;const name=compact(e.name);if(!ended.has(name))ended.set(name,new Set());ended.get(name).add(e.id)}
 for(const m of S.matched){const r=m.row;if(r.manual||r.yj||r.hot||r.jan||r.gs1||m.id)continue;
  const ids=ended.get(compact(r.name));if(ids?.size===1)S.past.add([...ids][0]);
 }
}
// Say when a filter, not the search word, is hiding products.
function noResults(anyStatus,anyProduct,only){
 if(only&&!S.master.length)return empty("採用薬が登録されていません","「採用薬マスター」でファイルを取り込んでください。");
 if(anyStatus)return empty("「"+jp[S.status]+"」に該当する医薬品はありません","他の出荷対応には "+nfmt(anyStatus)+" 品目あります。")+'<div class="emptyaction"><button class="btn" data-status="all">すべての出荷対応を表示</button></div>';
 if(anyProduct)return empty("採用薬の中には該当する医薬品がありません","採用薬以外を含めると "+nfmt(anyProduct)+" 品目あります。")+'<div class="emptyaction"><button class="btn" data-widen="1">採用薬以外も表示</button></div>';
 return empty("該当する医薬品がありません","検索語を短くするか、別の名称で検索してください。");
}
function renderSearch(){
 const found=finder($("query").value),only=$("only").checked;
 const base=S.rows.filter(r=>(!only||S.adopted.has(r.yj))&&found(r.text));
 const counts={all:base.length,normal:0,limited:0,stopped:0,unknown:0};for(const r of base)counts[r.category]++;
 const cats=["all","normal","limited","stopped"];if(counts.unknown||S.status==="unknown")cats.push("unknown");
 $("cards").innerHTML=cats.map(c=>'<button class="metric '+c+'" aria-pressed="'+(S.status===c)+'" data-status="'+c+'"><span class="metriclabel"><span class="metricicon">'+icon(c==="all"?"grid":c)+'</span>'+jp[c]+'</span><b>'+nfmt(counts[c])+'<small>品目</small></b></button>').join("");
 S.results=base.filter(r=>S.status==="all"||r.category===S.status).sort((a,b)=>{
  const x=a[S.sort]||"",y=b[S.sort]||"";
  return (!x&&y?1:x&&!y?-1:collator.compare(x,y)*S.dir)||collator.compare(a.name,b.name)||a.yj.localeCompare(b.yj);
 });
 $("resultCount").textContent=nfmt(S.results.length)+" 品目";
 const items=S.results.slice((S.page-1)*pageSize,S.page*pageSize);
 $("searchTable").innerHTML=items.length?'<table class="results"><thead><tr>'+S.cols.map(k=>'<th aria-sort="'+(k===S.sort?(S.dir===1?"ascending":"descending"):"none")+'"><button data-sort="'+k+'">'+esc(columnLabels[k])+icon(k===S.sort?(S.dir===1?"up":"down"):"sort")+'</button></th>').join("")+'</tr></thead><tbody>'+items.map(r=>'<tr>'+S.cols.map((k,i)=>'<td class="'+k+(!["name","response","maker","spec","ingredient"].includes(k)?" wide-mobile":"")+(k==="updated"?" num":"")+'">'+cell(r,k)+'</td>').join("")+'</tr>').join("")+'</tbody></table>':noResults(base.length,only&&S.master.length?S.rows.filter(r=>found(r.text)).length:0,only);
 pagination("searchPage",S.page,S.results.length,"search");
}
function renderHistory(){
 const period=$("period").value,n=Number(period),kind=$("changeKind").value,only=$("historyOnly").checked;
 S.history=S.events.filter(e=>(period==="latest"?e.date===S.meta.date:periodOK(e.date,n))&&(kind===kinds[0]||e.kind===kind)&&(!only||S.past.has(e.id))).sort((a,b)=>Number(S.past.has(b.id))-Number(S.past.has(a.id))||b.date.localeCompare(a.date)||collator.compare(a.name,b.name));
 $("histCount").textContent=nfmt(S.history.length)+" 件";
 $("historyTable").innerHTML=S.history.length?'<table class="history"><thead><tr><th>公表日</th><th>医薬品名</th><th>変更内容</th><th>前回</th><th>今回</th></tr></thead><tbody>'+S.history.slice((S.hpage-1)*pageSize,S.hpage*pageSize).map(e=>'<tr><td class="num">'+ymd(e.date)+'</td><td>'+(S.byId.has(e.id)?medButton(S.byId.get(e.id)):esc(clean(e.name)))+'<span class="sub">'+esc(e.maker)+'</span></td><td>'+esc(e.kind)+'</td><td>'+esc(val(e.before))+'</td><td>'+esc(val(e.after))+'</td></tr>').join("")+'</tbody></table>':empty("この期間・条件での変更はありません","比較の開始日 "+ymd(S.meta.since)+"。初回取得分は変更件数に含みません。");
 pagination("historyPage",S.hpage,S.history.length,"history");
}
function renderMaster(){
 const list=S.matched||[];const bad=list.filter(m=>!m.id).length;
 $("masterCount").textContent="照合 "+nfmt(list.length-bad)+" / "+nfmt(list.length)+" 行";
 $("crossStatus").textContent=S.crossRows.length?nfmt(S.crossRows.length)+" 行登録済み":"未登録";
 $("masterDelete").disabled=!S.master.length&&!S.crossRows.length;
 $("masterFilters").innerHTML=[["all","すべて",list.length],["miss","未照合",bad]].map(([k,t,n])=>'<button data-mscope="'+k+'" class="'+(k===S.mscope?"selected":"")+'">'+t+' '+nfmt(n)+'</button>').join("");
 const shown=list.filter(m=>S.mscope==="all"||!m.id);
 S.mpage=Math.min(S.mpage,Math.max(1,Math.ceil(shown.length/pageSize)));
 $("masterTable").innerHTML=shown.length?'<table class="mastertbl"><thead><tr><th>取り込み名・コード</th><th>照合品目</th><th>出荷対応</th><th>照合方法</th><th>操作</th></tr></thead><tbody>'+shown.slice((S.mpage-1)*pageSize,S.mpage*pageSize).map(m=>'<tr><td>'+esc(m.row.name||"名称なし")+'<span class="sub">'+esc([m.row.yj,m.row.hot,m.row.jan,m.row.gs1].filter(Boolean).join(" / "))+'</span></td><td>'+(m.id?medButton(S.byId.get(m.id)):"未照合")+'</td><td>'+(m.id?tag(S.byId.get(m.id).category,S.byId.get(m.id).response):"－")+'</td><td>'+esc(m.why)+'</td><td><button class="btn" data-edit="'+m.i+'">照合修正</button></td></tr>').join("")+'</tbody></table>':empty(S.master.length?"未照合の品目はありません":"採用薬が登録されていません","テンプレートに販売名またはコードを入力して取り込めます。");
 pagination("masterPage",S.mpage,shown.length,"master");
}
function render(){
 if(S.tab==="search")renderSearch();if(S.tab==="history")renderHistory();if(S.tab==="master")renderMaster();
}
function tab(t,updateHash=true){
 if(!["search","history","master"].includes(t))t="search";S.tab=t;
 const labels={search:["医薬品供給状況検索","販売名・成分名・製造販売業者から、医薬品の供給状況を検索できます。"],history:["供給状況の変更履歴","前回の公表データと比較し、採用薬に関する変更を優先して表示します。"],master:["採用薬マスター","院内の採用薬を登録して、供給状況と変更履歴を絞り込めます。"]};
 [$("title").textContent,$("subtitle").textContent]=labels[t];
 for(const k of Object.keys(labels))$(k+"View").hidden=k!==t;
 document.querySelectorAll("[data-tab]").forEach(b=>{b.classList.toggle("active",b.dataset.tab===t);b.setAttribute("aria-current",b.dataset.tab===t?"page":"false")});
 if(updateHash)history.replaceState(null,"","#"+t);render();
}
function noticeLink(notice){
 return '<a href="'+esc(notice.url)+'" target="_blank" rel="noopener noreferrer">'+esc(notice.label)+'を開く</a>';
}
function manufacturerNotice(r){
 if(!S.adopted.has(r.yj)||!["limited","stopped"].includes(r.category))return "";
 const notice=window.supplyNotices?.[r.yj];
 if(!notice)return "<h3>メーカー案内</h3><p>該当する供給案内は未確認です。</p>";
 if(notice.reviewPending)return '<h3>メーカー案内</h3><p>'+noticeLink(notice)+'</p><p class="smallnote">本文未確認。リンク先で医療関係者向けの確認画面が表示される場合があります。</p>';
 const heading=notice.label==="メーカーの参考ページ"?"メーカー案内":"メーカー案内のAI要約";
 return '<h3>'+heading+'</h3><p>'+esc(notice.summary)+'</p><p>'+noticeLink(notice)+'</p><p class="smallnote">資料確認日 2026年12月1日。要約は各資料の公表時点の内容です。</p>';
}
function detail(id){
 const r=S.byId.get(id);if(!r)return;
 const key=comparable(r),{strict,related}=alternatives(S.rows,r);
 for(const list of [strict,related])list.sort((a,b)=>Number(b.category==="normal")-Number(a.category==="normal")||collator.compare(a.name,b.name));
 const compare=list=>list.map(p=>'<div class="compare"><div>'+medButton(p)+'<span class="sub">'+esc(p.maker)+' · '+esc(val(p.spec))+' · '+esc(val(p.form))+'</span></div>'+tag(p.category,p.response)+'</div>').join("");
 dialog(clean(r.name),tag(r.category,r.response)+' <span class="smallnote">'+esc(r.response)+'</span><dl>'+["ingredient","spec","form","route","maker","yj","volume","reason","outlook","timing","responseDate","otherDate"].map(k=>'<dt>'+esc(columnLabels[k])+'</dt><dd>'+esc(getValue(r,k))+'</dd>').join("")+'</dl>'+manufacturerNotice(r)+'<h3>同一成分・同一規格・同一剤形の他社製剤</h3><p class="warn">成分・規格単位・薬剤区分・YJ先頭9桁と、販売名に明記された剤形が一致する候補です。変更にあたっては、適応・用法、製剤特性、院内の採用・処方ルールを個別に確認してください。</p>'+(strict.length?compare(strict):empty(key?"一致する他社製剤はありません":"剤形等の情報が不足し、厳密な比較ができません"))+(related.length?'<h3>表記の確認が必要な他社製剤</h3><p class="warn">YJ先頭9桁は同じですが、成分名・規格・剤形などの表記が異なるか、販売名から剤形を判別できない候補です。徐放性の違いなどを含むことがあります。</p>'+compare(related):"")+'<button class="btn" id="ingredientSearch">'+icon("search")+'同一成分を広く検索</button>');
 $("ingredientSearch").onclick=()=>{$("dialog").close();$("query").value=clean(r.ingredient);$("only").checked=false;S.page=1;S.status="all";tab("search")};
}
function help(){
 dialog("使い方・データについて",'<h3>医薬品を探す</h3><p>検索語をスペースで区切ると、すべてを含む品目を表示します。出荷対応のカードで絞り込み、品名を押すと詳細と他社製剤を確認できます。</p><h3>採用薬の状況を確認する</h3><p>「採用薬マスター」でExcelまたはCSVを取り込みます。検索画面の「採用薬のみ」と「限定出荷」「供給停止」を組み合わせてください。変更履歴の「供給回復」では通常出荷に戻った採用薬を確認できます。</p><h3>更新日と回復予定の読み方</h3><p>情報更新日は出荷対応とその他の更新日の新しい方です。詳細で両方を確認できます。「解除・解消／在庫消尽時期」は原表の自由記述です。掲載終了は回復に含めません。</p><h3>データの出典</h3><p>厚生労働省「医療用医薬品供給状況報告」を供給ナビが加工しました。製品別メーカー案内は元表に収録されていません。取得時点の全国の公表情報で、個々の卸の在庫を示すものではありません。</p><p><a href="'+$("official").href+'" target="_blank" rel="noopener">厚労省の公表ページ</a> ／ <a href="https://www.mhlw.go.jp/chosakuken/index.html" target="_blank" rel="noopener">利用規約（PDL1.0）</a></p><p><a href="README.txt" target="_blank">起動・運用ガイド</a></p>');
}
let sheetPromise;
function sheet(){if(!sheetPromise)sheetPromise=new Promise((resolve,reject)=>{const s=document.createElement("script");s.src="vendor/xlsx.full.min.js";s.onload=()=>resolve(window.XLSX);s.onerror=()=>{sheetPromise=null;reject(Error("Excel処理を読み込めません"))};document.head.append(s)});return sheetPromise}
async function matrixFor(file){
 if(file.size>45*1024*1024)throw Error("45 MB以下のファイルを指定してください");
 const XLSX=await sheet(),data=await file.arrayBuffer();let book;
 if(/\.(csv|tsv|txt)$/i.test(file.name)){
   let txt;try{txt=new TextDecoder("utf-8",{fatal:true}).decode(data)}catch{txt=new TextDecoder("shift_jis").decode(data)}
   book=XLSX.read(txt.replace(/^\uFEFF/,""),{type:"string",raw:true});
 }else book=XLSX.read(data,{type:"array",cellDates:false});
 return XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1,raw:false,defval:"",blankrows:false});
}
async function importFile(input,isCross){
 const file=input.files[0];if(!file)return;
 try{
  const rows=readRows(await matrixFor(file));
  if(!rows.length)throw Error("データ行がありません");
  if(isCross&&!buildCross(rows).size)throw Error("YJとHOT・JAN・GS1のいずれかが必要です");
  if((isCross?S.crossRows:S.master).length&&!confirm("この端末の"+(isCross?"コード対応表":"採用薬一覧")+"を取り込んだ内容で置き換えますか？"))return;
  if(isCross){
   const kept=rows.filter(r=>r.yj&&(r.hot||r.jan||r.gs1)).map(({yj,hot,jan,gs1})=>({yj,hot,jan,gs1}));
   await storage("cross",kept);S.crossRows=kept;S.cross=buildCross(kept);
  }else{
   const identity=r=>JSON.stringify([r.yj,r.hot,r.jan,r.gs1,r.name]);
   const prior=new Map(S.master.filter(r=>r.manual).map(r=>[identity(r),r.manual]));
   for(const r of rows)if(prior.has(identity(r)))r.manual=prior.get(identity(r));
   await storage("master",rows);S.master=rows;
  }
  reindex();S.mpage=1;renderMaster();notify(nfmt(rows.length)+" 行を取り込みました");
 }catch(err){notify("取り込み失敗　"+err.message)}finally{input.value=""}
}
function edit(i){
 const r=S.master[i];dialog("採用薬の照合修正",'<p>'+esc(r.name||r.yj||r.hot||r.jan||r.gs1)+'</p><p>販売名・成分名・YJコードで検索し、指定する品目を選んでください。</p><input id="matchquery" type="text" aria-label="照合候補を検索"><div id="matchoptions"></div>'+(r.manual?'<button class="btn" id="unfix">手動指定を取り消す</button>':""));
 const field=$("matchquery");field.value=r.name||r.yj||"";
 function candidates(){
  const {list,loose}=suggest(S.rows,field.value);
  const note=loose?"入力した名称と完全には一致しない、近い候補です。":"";
  const more=list.length>30?nfmt(list.length)+" 件中、先頭30件を表示しています。":"";
  $("matchoptions").innerHTML=(note||more?'<p class="smallnote">'+note+more+'</p>':"")+list.slice(0,30).map(p=>'<button class="choice" data-pick="'+esc(p.yj)+'">'+esc(clean(p.name))+' <span class="sub">'+esc([p.yj,clean(p.spec),p.maker].join(" ／ "))+'</span></button>').join("")||(terms(field.value).length?empty("候補が見つかりません","販売名の一部や成分名に変えて検索してください。"):empty("候補を検索してください"));
 }
 async function fix(id){const next=S.master.map((x,j)=>j===i?{...x,manual:id}:x);try{await storage("master",next);S.master=next;reindex();render();$("dialog").close();notify("照合を更新しました")}catch{notify("端末に保存できませんでした")}}
 field.oninput=candidates;$("matchoptions").onclick=e=>{const b=e.target.closest("[data-pick]");if(b)fix(b.dataset.pick)};if($("unfix"))$("unfix").onclick=()=>fix("");candidates();
}
function columns(){
 const make=k=>'<label class="field"><input type="checkbox" value="'+k+'" '+(S.cols.includes(k)?"checked":"")+' '+(["name","response"].includes(k)?"disabled":"")+'>'+esc(columnLabels[k])+'</label>';
 dialog("表示項目と並べ替え",'<label class="field">並べ替え <select id="sortKey">'+Object.entries(columnLabels).map(([k,v])=>'<option value="'+k+'" '+(k===S.sort?"selected":"")+'>'+esc(v)+'</option>').join("")+'</select><select id="sortDir"><option value="1" '+(S.dir===1?"selected":"")+'>昇順</option><option value="-1" '+(S.dir===-1?"selected":"")+'>降順</option></select></label>'+Object.keys(columnLabels).map(make).join("")+'<label class="field"><input id="showSummary" type="checkbox" '+(S.showSummary?"checked":"")+'>メーカー案内の要約（採用薬の限定出荷・供給停止）</label><button class="btn primary" id="setCols">適用</button>');
 $("setCols").onclick=()=>{S.showSummary=$("showSummary").checked;S.cols=[...$("dialogBody").querySelectorAll("input[value]:checked")].map(b=>b.value);S.sort=$("sortKey").value;S.dir=Number($("sortDir").value);S.page=1;render();$("dialog").close();Promise.all([storage("cols",S.cols),storage("showSummary",S.showSummary)]).catch(()=>notify("列設定は今回の画面にのみ適用しました"))};
}
function exportDialog(){
 const h=S.tab==="history";const list=h?S.history:S.results;
 if(!list.length){notify("出力する行がありません");return}
 dialog("検索・表示条件に一致した全件を出力",'<p>'+nfmt(list.length)+' 件。Excel・CSVには全項目を収録し、印刷には表示中の列を使用します。</p><div class="options"><button class="btn" data-out="excel">'+icon("download")+'Excel（.xlsx）</button><button class="btn" data-out="csv">'+icon("download")+'CSV（UTF-8 BOM付き）</button><button class="btn" data-out="print">A4で印刷</button></div>');
}
function exportData(kind){
 const isHistory=S.tab==="history";
 const keys=isHistory?["date","name","id","kind","before","after","maker"]:(kind==="print"?S.cols:Object.keys(columnLabels));
 const titles=isHistory?["公表日","医薬品名","YJコード","変更内容","前回","今回","製造販売業者"]:keys.map(k=>k==="name"?(kind==="print"?"医薬品名・一般名":"医薬品名"):columnLabels[k]);
 const rows=(isHistory?S.history:S.results).map(r=>keys.map(k=>isHistory?val(r[k]):k==="name"&&kind==="print"?clean(r.name)+" / "+clean(r.ingredient):getValue(r,k)));
 return {isHistory,titles,rows};
}
function printPreview({isHistory,titles,rows}){
 const preview=$("printRoot"),opener=$(isHistory?"historyExport":"export");
 const scrollTop=window.scrollY;
 preview.innerHTML='<div class="print-controls"><button class="btn" type="button" id="leavePrint">結果に戻る</button><button class="btn primary" type="button" id="runPrint">印刷する</button><p id="printHint">iPhoneで印刷画面が開かないときは、Safariで開き、共有メニューの「プリント」を選んでください。</p></div>'
   +'<h1>'+(isHistory?"供給状況の変更履歴":"医薬品供給状況検索")+'</h1><p>出典　厚生労働省「医療用医薬品供給状況報告」を加工　公表日 '+esc(ymd(S.meta.date))+'　'+nfmt(rows.length)+' 件</p>'
   +'<div class="print-table"><table><thead><tr>'+titles.map(t=>'<th scope="col">'+esc(t)+'</th>').join("")+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v)+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>';
 $("dialog").close();
 document.body.classList.add("print-preview");
 $("leavePrint").onclick=()=>{
  document.body.classList.remove("print-preview");
  preview.replaceChildren();
  window.scrollTo(0,scrollTop);
  opener.focus({preventScroll:true});
 };
 $("runPrint").onclick=()=>{
  if(typeof window.print==="function")window.print();
  else $("printHint").textContent="Safariで供給ナビを開き、印刷プレビューから共有メニューの「プリント」を選んでください。";
 };
 window.scrollTo(0,0);
 $("runPrint").focus({preventScroll:true});
}
function csvFile(titles,rows,name){
 const csv=[titles,...rows].map(r=>r.map(v=>{
  let value=String(v);
  if(/^[\s]*[=+@-]/.test(value))value="'"+value;
  return '"'+value.replaceAll('"','""')+'"';
 }).join(",")).join("\r\n");
 return new File(["\uFEFF",csv],name+".csv",{type:"text/csv;charset=utf-8"});
}
async function excelFile(titles,rows,name){
 const XLSX=await sheet(),book=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([titles,...rows]),"検索結果");
 XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([["出典","厚生労働省 医療用医薬品供給状況報告（供給ナビが加工）"],["公式URL",$("official").href],["原表",S.meta.source],["公表日",S.meta.date]]),"出典");
 const bytes=XLSX.write(book,{bookType:"xlsx",type:"array"});
 return new File([bytes],name+".xlsx",{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
}
let exportUrl;
function releaseExportUrl(){
 if(!exportUrl)return;
 const url=exportUrl;
 exportUrl=null;
 // Safari may still be consuming the link after the dialog closes.
 setTimeout(()=>URL.revokeObjectURL(url),60000);
}
$("dialog").addEventListener("close",()=>{if(!$("dialog").open)releaseExportUrl()});
function fileReady(file){
 releaseExportUrl();
 exportUrl=URL.createObjectURL(file);
 $("dialogTitle").textContent="ファイルを保存";
 $("dialogBody").innerHTML='<p>'+esc(file.name)+'</p><div class="options export-actions"><button class="btn primary" type="button" id="shareExport" hidden>共有・「ファイル」に保存</button><a class="btn" id="downloadExport">'+icon("download")+'ダウンロード</a></div><p id="exportHint" role="status">iPhoneで保存画面が開かないときは、Safariで供給ナビを開いて出力してください。</p><button class="btn" type="button" id="backToExport">出力形式に戻る</button>';
 const link=$("downloadExport");
 link.href=exportUrl;
 link.download=file.name;
 const shareButton=$("shareExport");
 const shareData={files:[file]};
 if(typeof navigator.share==="function"&&navigator.canShare?.(shareData)){
  shareButton.hidden=false;
  // Call share directly from this tap after the file has been prepared.
  shareButton.onclick=async()=>{
   try{await navigator.share(shareData)}
   catch(err){
    const hint=$("exportHint");
    if(hint&&err.name!=="AbortError")hint.textContent="共有を開けませんでした。「ダウンロード」をお試しください。iPhoneではSafariからも保存できます。";
   }
  };
 }
 $("backToExport").onclick=()=>{releaseExportUrl();exportDialog()};
 (shareButton.hidden?link:shareButton).focus();
}
async function output(kind){
 const data=exportData(kind);
 if(kind==="print"){printPreview(data);return}
 const filename="医薬品供給状況_"+(S.meta.date||"");
 const options=$("dialogBody").querySelector(".options");
 const buttons=options.querySelectorAll("button");
 buttons.forEach(b=>b.disabled=true);
 const status=document.createElement("p");
 status.setAttribute("role","status");
 status.textContent="ファイルを準備しています…";
 options.after(status);
 try{
  const file=kind==="csv"?csvFile(data.titles,data.rows,filename):await excelFile(data.titles,data.rows,filename);
  if(options.isConnected&&$("dialog").open)fileReady(file);
 }catch(err){
  if(options.isConnected&&$("dialog").open){
   status.textContent="ファイルを作成できませんでした。もう一度お試しください。";
   buttons.forEach(b=>b.disabled=false);
  }
 }
}
function resetSearch(){S.page=1;renderSearch();$("searchTable").scrollTop=0}
let frame=0;
$("query").oninput=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(resetSearch)};
$("only").onchange=resetSearch;
for(const id of ["period","changeKind","historyOnly"])$(id).onchange=()=>{S.hpage=1;renderHistory()};
$("columns").onclick=columns;$("export").onclick=$("historyExport").onclick=exportDialog;$("help").onclick=help;
$("close").onclick=()=>$("dialog").close();$("dialog").onclick=e=>{if(e.target===$("dialog")){const b=$("dialog").getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)$("dialog").close()}};
$("import").onchange=e=>importFile(e.target,false);$("crosswalk").onchange=e=>importFile(e.target,true);
$("masterDelete").onclick=async()=>{if(confirm("この端末の採用薬・手動照合・コード対応表をすべて消去しますか？")){try{await storage("master",[]);S.master=[];await storage("cross",[]);S.crossRows=[];S.cross=new Map();S.mpage=1;reindex();render();notify("消去しました")}catch{notify("端末への保存に失敗しました")}}};
document.addEventListener("click",e=>{
 const b=e.target.closest("button");if(!b)return;const a=b.dataset;
 if(a.tab)tab(a.tab);
 if(a.status){S.status=a.status;resetSearch()}
 if(a.widen){$("only").checked=false;resetSearch()}
 if(a.query){$("query").value=a.query;S.status="all";resetSearch();$("query").focus()}
 if(a.sort){S.dir=a.sort===S.sort?-S.dir:1;S.sort=a.sort;resetSearch()}
 if(a.drug)detail(a.drug);
 if(a.pager){S[{search:"page",history:"hpage",master:"mpage"}[a.pager]]=Number(a.go);render();$(a.pager+"Table").scrollTop=0}
 if(a.mscope){S.mscope=a.mscope;S.mpage=1;renderMaster()}
 if(a.edit!==undefined)edit(Number(a.edit));
 if(a.out)output(a.out).catch(err=>notify("出力失敗　"+err.message));
});
document.addEventListener("keydown",e=>{if(e.key==="/"&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!$("dialog").open&&!/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)){e.preventDefault();tab("search");$("query").focus()}});
window.addEventListener("hashchange",()=>tab(location.hash.slice(1),false));
async function getJSON(path){const r=await fetch(path,{cache:"no-cache"});if(!r.ok)throw Error("HTTP "+r.status);return r.json()}
function showMeta(meta){
 $("asof").textContent=ymd(meta.date);$("period").options[0].textContent="最新の公表分（"+ymd(meta.date).slice(5)+"）";const fmt=s=>s?new Intl.DateTimeFormat("ja-JP",{timeZone:"Asia/Tokyo",dateStyle:"short",timeStyle:"short"}).format(new Date(s)):"未取得";
 $("updated").textContent="最終取得成功　"+fmt(meta.success)+" JST";
 let msg=meta.error?"更新失敗。前回成功時のデータを表示しています。最終確認 "+fmt(meta.checked)+"。 "+meta.error:"";
 if(!msg&&Date.now()-Date.parse(meta.checked)>48*3600000)msg="最終確認から48時間以上経過しています。公表元で最新状況を確認してください。";
 $("notice").innerHTML=msg?'<p class="alert">'+esc(msg)+'</p>':"";
}
async function start(){
 try{
  const meta=await getJSON("data/index.json");if(!meta.file)throw Error(meta.error||"利用可能なスナップショットがありません");
  const data=await getJSON("data/"+meta.file);if(data.schema!==1||data.rows.length!==meta.count)throw Error("公表データの形式を確認できません");
  Object.assign(S,prepare(data));S.events=data.events;S.meta=meta;showMeta(meta);
  try{const [master,cross,cols,showSummary]=await Promise.all(["master","cross","cols","showSummary"].map(k=>storage(k)));S.showSummary=showSummary!==false;S.master=master||[];S.crossRows=cross||[];S.cross=buildCross(S.crossRows);if(cols?.includes("name")&&cols.includes("response"))S.cols=cols.filter(k=>Object.hasOwn(columnLabels,k))}
  catch{notify("このブラウザでは採用薬の端末保存を利用できません")}
  reindex();tab(location.hash.slice(1)||"search",false);
 }catch(err){$("notice").innerHTML='<p class="alert">データを読み込めません。'+esc(err.message)+'　<button id="retry">再読み込み</button></p>';$("retry").onclick=()=>location.reload();$("asof").textContent="未取得";$("resultCount").textContent="読み込み失敗"}
}
start();
