import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {discover,changes,parseWorkbook} from "../worker/ingest.js";
const root=new URL("../",import.meta.url),read=k=>fs.readFileSync(new URL(k,root));
vm.runInThisContext(read("web/core.js").toString());
const {prepare,readRows,buildCross,match,fold,terms,periodOK,comparable}=globalThis.Supply;
const meta=JSON.parse(read("web/data/index.json")),data=JSON.parse(read("web/data/"+meta.file));
const {rows,byId,byName}=prepare(data);
const search=q=>rows.filter(r=>terms(q).every(t=>r.text.includes(t)));
if(meta.date==="2026-11-26"){
 assert.equal(rows.length,16430);assert.equal(search("どぶとれ").length,3);
 assert.equal(search("ﾄﾞﾌﾞﾄﾚ 共和 ６００").length,1);
 assert.equal(search("どぶとれ").every(r=>r.category==="stopped"&&r.volume.includes("出荷停止")),true);
}
assert.equal(fold("ｱﾑﾛｼﾞﾋﾟﾝ"),fold("あむろじぴん"));
assert.equal(periodOK("2026-11-21",7,"2026-11-27"),true);assert.equal(periodOK("2026-11-20",7,"2026-11-27"),false);
const ctx=vm.createContext({});vm.runInContext(read("web/vendor/xlsx.full.min.js").toString(),ctx);
const xlsx=ctx.XLSX;const sample=xlsx.read(read("web/templates/sample.xlsx").toString("base64"),{type:"base64"});
const matrix=xlsx.utils.sheet_to_json(sample.Sheets[sample.SheetNames[0]],{header:1,raw:false});
const imported=readRows(matrix);assert.equal(imported.length,4);
if(meta.date==="2026-11-26")assert.deepEqual(Array.from(imported,r=>!!match(r,byId,byName,new Map()).id),[true,true,true,false]);
const master=readRows([["基準番号（ＨＯＴコード）","個別医薬品コード","販売包装単位コード"],["9000000010001","2119404A1026","14999999999999"],["9000000020001","4419002B1033","14999999999998"]]);
const cross=buildCross(master),m=r=>match(r,byId,byName,cross);
assert.equal(m({hot:"900000001"}).id,"2119404A1026");assert.equal(m({hot:"9000000"}).id,"");
assert.equal(m({gs1:"(01)14999999999999(17)281231"}).id,"2119404A1026");
assert.equal(m({yj:"4419002B1033",gs1:"14999999999999"}).id,"");
assert.equal(m({name:"ポララミン散１％",yj:"2119404A1026"}).id,"");
assert.equal(m({jan:"4000000000001",name:"ポララミン散１％"}).id,"");
assert.equal(m({manual:"2119404A1026"}).id,"2119404A1026");
const first=data.rows[0];
const statuses=["①通常出荷","②限定出荷（自社の事情）","⑤供給停止"];
const rr=(id,s)=>first.map((v,i)=>i===0?id:i===6?statuses[s]:v);
const before=[rr("a",0),rr("b",1),rr("c",1),rr("d",2),rr("e",2),rr("f",1)];
const after=[rr("a",1),rr("b",2),rr("c",0),rr("d",1),rr("e",0),rr("g",0)];
after[0][10]="2027年1月";const events=changes(before,after,"2026-11-27");
assert.deepEqual(events.map(e=>e.kind),["限定出荷へ変更","解除・解消見込み等の変更","供給停止へ変更","供給回復","限定出荷で再開","供給回復","掲載終了","新規掲載"]);
assert.deepEqual(changes(before,before,"2026-11-27"),[]);
const linked=rows.find(r=>comparable(r)),key=comparable(linked);assert.ok(key);
assert.notEqual(comparable({...linked,yj:"X001"}),key);assert.notEqual(comparable({...linked,signature:"徐放錠"}),key);
assert.throws(()=>discover('<a href="other.xlsx">別資料</a>'));
if(process.env.VERIFIED_XLSX){
 const b=fs.readFileSync(process.env.VERIFIED_XLSX);const parsed=await parseWorkbook(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));assert.deepEqual(parsed,data.rows);
}
console.log("Search, real Excel template, mapping conflicts, recovery, delisting, comparisons and JST periods passed.");
