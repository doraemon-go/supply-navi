import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import worker,{refresh} from '../dist/server/index.js';
class Bucket{
 map=new Map();
 async get(k){const v=this.map.get(k);if(!v)return null;return {etag:v.etag,json:async()=>JSON.parse(v.body),body:new Response(v.body).body}}
 async put(k,b,opt={}){const prev=this.map.get(k);if(opt.onlyIf?.etagMatches&&prev?.etag!==opt.onlyIf.etagMatches)return null;if(opt.onlyIf?.etagDoesNotMatch==='*'&&prev)return null;const body=typeof b==='string'?b:new TextDecoder().decode(b);this.map.set(k,{body,etag:crypto.randomUUID()});return this.map.get(k)}
}
const bucket=new Bucket(),env={BUCKET:bucket};
const res=await worker.fetch(new Request('https://example.org/'),env);assert.match(await res.text(),/医薬品供給状況検索/);
const get=()=>worker.fetch(new Request('https://example.org/data/index.json'),env).then(r=>r.json());
const meta=await get();const failure=await refresh(bucket,async()=>{throw Error("simulated upstream failure")});assert.ok(failure.error);assert.equal((await get()).success,meta.success);
const snap=await worker.fetch(new Request('https://example.org/data/'+meta.file),env);assert.equal((await snap.json()).rows.length,meta.count);
if(process.env.VERIFIED_XLSX){
 const [y,m,d]=meta.date.split("-").map(Number);
 const label="令和"+(y-2018)+"年"+m+"月"+d+"日";
 const load=async u=>u.endsWith('.xlsx')?new Response(readFileSync(process.env.VERIFIED_XLSX)):new Response('<a href="'+meta.source+'">医療用医薬品供給状況（'+label+'現在）</a>');
 const next=await refresh(bucket,load);assert.equal(next.error,"");assert.equal((await get()).sha256,next.sha256);
 const prev=await get();prev.checked='2020-01-01';prev.sha256='force-parse';await bucket.put('data/index.json',JSON.stringify(prev));
 const reparsed=await refresh(bucket,load);assert.equal(reparsed.error,"");assert.equal(reparsed.count,meta.count);
}
console.log("Worker seed, failure flag, preserved snapshot, recovery and pointer persistence passed.");
