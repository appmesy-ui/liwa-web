import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { splitNote } from "../lib/pending.ts";
import { teachable } from "../lib/machine-cause.ts";

const response={json:(body,opts)=>({body,status:opts?.status??200})};
function loadRoute(path,client){
 const src=stripTypeScriptTypes(readFileSync(path,"utf8"),{mode:"strip"}).replace(/^import .*?;\s*$/gm,"").replace(/^export /gm,"");
 return new Function("createRouteHandlerClient","cookies","NextResponse","splitNote","teachable",src+"\nreturn {GET, PATCH:typeof PATCH==='undefined'?undefined:PATCH};")(()=>client,()=>({}),response,splitNote,teachable);
}
const event={id:"e1",org_id:"o1",plant_id:"p1",line_id:"l1",machine_id:null,startup_gap:true,duration_s:1380,
 started_at:"2026-12-23T05:00:00Z",ended_at:"2026-12-23T05:23:00Z",status:"pending",notes:"test",classified_at:null};
function mock({signedIn=true,visible=true, writable=true}={}){
 const calls=[];let update=null;
 const client={auth:{getUser:async()=>({data:{user:signedIn?{id:"u1"}:null},error:null})},schema(name){assert.equal(name,"liwa");return this;},
 from(table){
   let head=false;let where={};let ins=null;
   const q={select(cols,opts){calls.push([table,"select",cols]);head=!!opts?.head;return q;},
     eq(k,v){where[k]=v;calls.push([table,"eq",k,v]);return q;},
     or(v){calls.push([table,"or",v]);return q;},order(){return q;},limit(){return q;},range(){return q;},gte(){return q;},lte(){return q;},
     in(k,v){calls.push([table,"in",k,v]);return q;},
     update(v){ins=v;update=v;return q;},
     maybeSingle:async()=>{
       if(table==="events")return {data:visible&&(!ins||writable)?{...event,...ins}:null,error:null};
       if(table==="lines")return {data:{name:"Línea 1"},error:null};
       if(table==="plants")return {data:{timezone:"Europe/Madrid"},error:null};
       return {data:null,error:null};
     },
     then(resolve,reject){
       let data=[];
       if(table==="events")data=visible?[event]:[];
       if(table==="v_events_ui")data=[{id:event.id,level2:null,level3:null}];
       if(table==="plants")data=[{id:"p1",timezone:"Europe/Madrid"}];
       if(table==="lines")data=[{id:"l1",code:"L1"}];
       if(table==="taxonomy_nodes")data=[{id:"t1",name:"Causa",parent_id:null}];
       return Promise.resolve({data:head?null:data,count:head?data.length:null,error:null}).then(resolve,reject);
     }
   };return q;
 }};
 return {client,calls,getUpdate:()=>update};
}
test("pending API blocks unauthenticated access before reading events",async()=>{
 const m=mock({signedIn:false});const r=await loadRoute("app/api/downtimes/route.ts",m.client).GET({url:"https://test.invalid/api/downtimes?state=pending"});
 assert.equal(r.status,401);assert.equal(m.calls.length,0);
});
test("pending API reads only RLS-visible events and returns line startup flag, time zone and duration",async()=>{
 const m=mock();const r=await loadRoute("app/api/downtimes/route.ts",m.client).GET({url:"https://test.invalid/api/downtimes?state=pending"});
 assert.equal(r.status,200);assert.equal(r.body.rows[0].startup_gap,true);assert.equal(r.body.rows[0].duration_s,1380);
 assert.equal(r.body.rows[0].plant_timezone,"Europe/Madrid");assert.equal(r.body.rows[0].machine_code,null);
 assert.deepEqual(m.calls.find(x=>x[0]==="v_events_ui"&&x[1]==="in"),["v_events_ui","in","id",["e1"]]);
 const hidden=mock({visible:false});const h=await loadRoute("app/api/downtimes/route.ts",hidden.client).GET({url:"https://test.invalid/api/downtimes?state=pending"});
 assert.equal(h.body.rows.length,0);assert.ok(hidden.calls.every(x=>x[0]!=="v_events_ui"));
});
test("classification GET and PATCH reject anonymous requests",async()=>{
 const m=mock({signedIn:false});const route=loadRoute("app/api/[id]/classify/route.ts",m.client);
 assert.equal((await route.GET({}, {params:{id:"e1"}})).status,401);
 assert.equal((await route.PATCH({json:async()=>({taxonomy_node_id:"t1"})},{params:{id:"e1"}})).status,401);
 assert.equal(m.calls.length,0);
});
test("classification uses scoped event/ taxonomy and records acting user on successful PATCH",async()=>{
 const m=mock();const route=loadRoute("app/api/[id]/classify/route.ts",m.client);
 const get=await route.GET({}, {params:{id:"e1"}});
 assert.equal(get.body.event.startup_gap,true);assert.equal(get.body.event.plant_timezone,"Europe/Madrid");
 assert.ok(m.calls.some(x=>x.join("|")==="taxonomy_nodes|eq|org_id|o1"));
 assert.ok(m.calls.some(x=>x.join("|")==="taxonomy_nodes|or|plant_id.is.null,plant_id.eq.p1"));
 const patch=await route.PATCH({json:async()=>({taxonomy_node_id:"t1",notes:"confirmado"})},{params:{id:"e1"}});
 assert.equal(patch.status,200);assert.equal(m.getUpdate().classified_by,"u1");
 assert.equal(m.getUpdate().status,"classified");assert.ok(!("startup_gap" in m.getUpdate()));
});
test("RLS-hidden or non-writable event never returns a successful classification",async()=>{
 const m=mock({visible:false});const route=loadRoute("app/api/[id]/classify/route.ts",m.client);
 assert.equal((await route.GET({}, {params:{id:"e1"}})).status,404);
 assert.equal((await route.PATCH({json:async()=>({taxonomy_node_id:"t1"})},{params:{id:"e1"}})).status,404);
 const denied=mock({writable:false});assert.equal((await loadRoute("app/api/[id]/classify/route.ts",denied.client).PATCH({json:async()=>({taxonomy_node_id:"t1"})},{params:{id:"e1"}})).status,404);
});
