// The build adds a compressed, read-only copy of the UI and a known-good first snapshot.
import {SOURCE,fields,discover,parseWorkbook,changes} from "./ingest.js";
const PTR="data/index.json", jsonHeaders={"content-type":"application/json; charset=utf-8","cache-control":"no-store"};
const response=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:jsonHeaders});
function seeded(path){
 const item=ASSETS[path];if(!item)return null;
 const arr=typeof Uint8Array.fromBase64==="function"?Uint8Array.fromBase64(item[1]):Uint8Array.from(atob(item[1]),c=>c.charCodeAt(0));
 return new Response(new Response(arr).body.pipeThrough(new DecompressionStream("gzip")),{headers:{"content-type":item[0],"cache-control":path===PTR?"no-store":"no-cache","x-content-type-options":"nosniff","referrer-policy":"no-referrer"}});
}
async function official(url){
 const r=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(45000),headers:{Accept:"*/*"}});
 if(!r.ok)throw Error("厚労省から取得できません（HTTP "+r.status+"）");return r;
}
async function hash(bytes){return [...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(n=>n.toString(16).padStart(2,"0")).join("")}
async function snapshot(bucket,m){
 const path="data/"+m.file;const stored=await bucket.get(path);if(stored)return stored.json();
 const local=seeded(path);if(!local)throw Error("前回のデータが見つかりません");return local.json();
}
export async function refresh(bucket,load=official){
 const entry=await bucket.get(PTR),prior=entry?await entry.json():await seeded(PTR).json();
 // Simultaneous or repeated triggers are idempotent; a newer pointer wins.
 if(entry&&prior.readerVersion===1&&!prior.error&&Date.now()-Date.parse(prior.checked)<30*60000)return prior;
 const onlyIf=entry?{etagMatches:entry.etag}:{etagDoesNotMatch:"*"};
 let next;
 try{
  const remote=discover(await (await load(SOURCE)).text());
  if(remote.date<prior.date)throw Error("公表日が前回より古いため保持します");
  const bytes=await (await load(remote.source)).arrayBuffer();const digest=await hash(bytes);
  const stamp=new Date().toISOString();next={...prior,...remote,checked:stamp,success:stamp,error:""};
  if(digest!==prior.sha256||remote.date!==prior.date||prior.readerVersion!==1){
   const rows=await parseWorkbook(bytes);
   if(rows.length<prior.count*0.85)throw Error("品目数が15%を超えて減少しました");
   const old=await snapshot(bucket,prior);const ev=changes(old.rows,rows,remote.date);
   const payload=JSON.stringify({schema:1,fields,rows,events:old.events.concat(ev),date:remote.date});
   const identity=(await hash(new TextEncoder().encode(payload))).slice(0,16);
   next.readerVersion=1;next.file="snapshots/"+remote.date+"-"+identity+".json";next.sha256=digest;next.count=rows.length;
   // Archive before the pointer switch. Readers always see one complete generation.
   await bucket.put("data/"+next.file,payload,{httpMetadata:{contentType:"application/json; charset=utf-8"}});
  }else if(!entry){
   await bucket.put("data/"+prior.file,await seeded("data/"+prior.file).arrayBuffer(),{httpMetadata:{contentType:"application/json; charset=utf-8"}});
  }
 }catch(err){next={...prior,checked:new Date().toISOString(),error:String(err.message||err).slice(0,240)}}
 const saved=await bucket.put(PTR,JSON.stringify(next),{onlyIf,httpMetadata:{contentType:"application/json"}});
 if(!saved){const latest=await bucket.get(PTR);return latest.json()}
 return next;
}
export default {
 async fetch(req,env){
  const path=new URL(req.url).pathname.slice(1)||"index.html";
  if(path==="api/refresh"){
   if(req.method!=="POST")return response({error:"POST required"},405);
   if(req.headers.get("Origin")&&req.headers.get("Origin")!==new URL(req.url).origin)return response({error:"Origin mismatch"},403);
   try{const m=await refresh(env.BUCKET);return response(m,m.error?502:200)}catch{return response({error:"更新ストレージに接続できません"},503)}
  }
  if(!["GET","HEAD"].includes(req.method))return response({error:"Method not allowed"},405);
  if(path===PTR||/^data\/snapshots\/\d{4}-\d\d-\d\d-[a-f0-9]{16}\.json$/.test(path)){
   try{
    const obj=await env.BUCKET.get(path);
    if(obj)return new Response(obj.body,{headers:{"content-type":"application/json; charset=utf-8","cache-control":path===PTR?"no-store":"private, max-age=86400"}});
   }catch{
    if(path===PTR){const meta=await seeded(path).json();return response({...meta,error:"更新ストレージを参照できないため、同梱した初回データを表示しています"})}
   }
  }
  return seeded(path)||response({error:"Not found"},404);
 },
 async scheduled(controller,env,ctx){ctx.waitUntil(refresh(env.BUCKET).then(m=>{if(m.error)throw Error(m.error)}))}
};
