import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { pickShift } from "../lib/shifts.ts";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only";

const clean = stripTypeScriptTypes(readFileSync("app/api/ingest-production/route.ts", "utf8"), {mode:"strip"})
  .replace(/^import .*?;\s*$/gm, "").replace(/^export /gm, "");
const payload = {org_id:"o1",plant_id:"p1",machine_code:"M1",
  window_start:"2026-12-23T06:00:00+01:00",window_end:"2026-12-23T06:01:00+01:00",
  status:"run",good_units_inc:500,scrap_units_inc:2};

function mock({ shiftLines=[], noShift=false, failWrite=false, failLookup=false, access={ok:true,orgIds:["o1"]} }={}) {
  const rows=new Map(), events=[];
  let writes=0, gapQueries=0;
  const keyOf = (row) => [row.org_id,row.plant_id,row.machine_id,row.ts_start,row.ts_end].join("|");
  const supabase = {from(table) {
    const filters={};
    let op="select", value, ltStart=null;
    const q={select(){return q},eq(k,v){filters[k]=v;return q},lte(){return q},gt(){return q},
      lt(k,v){if(k==="ts_start")ltStart=v;return q},order(){return q},limit(){return q},
      upsert(row,opts){
        assert.equal(table,"production");assert.equal(opts.onConflict,"org_id,plant_id,machine_id,ts_start,ts_end");
        assert.equal(opts.ignoreDuplicates,true);op="upsert";value=row;return q;
      },
      insert(row){op="insert";value=row;return q;},
      maybeSingle(){return Promise.resolve(failLookup?{data:null,error:{message:"lookup error"}}:
        {data:rows.get(keyOf(filters))??null,error:null});},
      then(resolve,reject){
        let response;
        if(table==="machines") response={data:[{id:filters.code,line_id:"l1",ideal_cycle_s:.1}],error:null};
        else if(table==="shift_instances") response={data:noShift?[]:[{shift_instance_id:"s1",shift_instance_lines:shiftLines}],error:null};
        else if(table==="production" && op==="upsert"){
          writes++;
          if(failWrite) response={data:null,error:{code:"XX000"}};
          else if(rows.has(keyOf(value))) response={data:[],error:null};
          else {rows.set(keyOf(value),{...value,id:String(rows.size+1)});response={data:[{id:String(rows.size)}],error:null};}
        } else if(table==="production" && ltStart){
          gapQueries++;response={data:[...rows.values()].filter(r=>r.line_id===filters.line_id&&r.shift_instance_id===filters.shift_instance_id&&r.ts_start<ltStart),error:null};
        } else if(table==="events" && op==="insert"){events.push(value);response={error:null};}
        else if(table==="events"){response={data:events,error:null};}
        else throw Error("Unexpected "+table+" "+op);
        return Promise.resolve(response).then(resolve,reject);
      }
    };return q;
  }};
  const post=new Function("pickShift","requireIngestOrgs","createClient","NextResponse",clean+"\nreturn POST;")(
    pickShift,async()=>access,()=>supabase,{json:(body,opts)=>({body,status:opts?.status??200})});
  return {post:body=>post({json:async()=>body}),rows,events,stats:()=>({writes,gapQueries})};
}
test("initial 500 and exact retry count once",async()=>{
  const m=mock();
  const a=await m.post(payload), b=await m.post(payload);
  assert.equal(a.body.inserted,1);
  assert.equal(b.body.ok,true);assert.equal(b.body.inserted,0);assert.equal(b.body.duplicates,1);
  assert.equal(m.rows.size,1);assert.equal([...m.rows.values()][0].good_units,500);
});
test("same instant with another timezone representation counts once",async()=>{
  const m=mock();
  await m.post(payload);
  const retry=await m.post({...payload,window_start:"2026-12-23T05:00:00Z",window_end:"2026-12-23T05:01:00Z"});
  assert.equal(retry.body.duplicates,1);
});
test("different amounts or run time in same window flag conflict, never overwrite",async()=>{
  const m=mock();await m.post(payload);
  for(const changed of [{good_units_inc:999},{scrap_units_inc:10},{status:"stop"}]){
    const r=await m.post({...payload,...changed});
    assert.equal(r.body.conflicts,1);assert.equal(r.body.ok,false);assert.equal(r.body.inserted,0);
  }
  assert.equal([...m.rows.values()][0].good_units,500);assert.equal([...m.rows.values()][0].scrap_units,2);
});
test("same counts on different windows or machines are valid",async()=>{
  const m=mock();
  const r=await m.post([payload,{...payload,window_start:"2026-12-23T05:01:00Z",window_end:"2026-12-23T05:02:00Z"},{...payload,machine_code:"M2"}]);
  assert.equal(r.body.inserted,3);assert.equal(m.rows.size,3);
});
test("mixed batch reports true insert, retry and conflict separately",async()=>{
  const m=mock();
  const r=await m.post([payload,payload,{...payload,good_units_inc:1000}]);
  assert.equal(r.body.inserted,1);assert.equal(r.body.duplicates,1);assert.equal(r.body.conflicts,1);
});
test("bad values and missing shift never insert",async()=>{
  const m=mock();
  const r=await m.post([null,{...payload,status:3},{...payload,good_units_inc:-1},{...payload,scrap_units_inc:1.2},{...payload,good_units_inc:2147483648},{...payload,window_end:payload.window_start}]);
  assert.equal(r.body.inserted,0);assert.equal(m.stats().writes,0);
  const missing=mock({noShift:true});assert.equal((await missing.post(payload)).body.ok,false);assert.equal(missing.stats().writes,0);
});
test("failure to write or verify is never falsely acknowledged",async()=>{
  const m=mock({failWrite:true});
  assert.equal((await m.post(payload)).body.ok,false);
  const missing=mock({failLookup:true});await missing.post(payload);
  assert.equal((await missing.post(payload)).body.ok,false);
});
test("the API delegates startup gap generation to the DB trigger",async()=>{
  const m=mock();
  const later={...payload,window_start:"2026-12-23T05:10:00Z",window_end:"2026-12-23T05:11:00Z"};
  const a=await m.post(later);const b=await m.post(later);
  assert.equal(a.body.inserted,1);assert.equal(b.body.duplicates,1);
  assert.equal(m.events.length,0);assert.equal(m.stats().gapQueries,0);
});
test("sin sesión ni token no se escribe nada",async()=>{
  const m=mock({access:{ok:false,response:{status:401,body:{ok:false}}}});
  assert.equal((await m.post(payload)).status,401);assert.equal(m.stats().writes,0);
});
test("un token no puede escribir en otra organización",async()=>{
  const m=mock({access:{ok:true,orgIds:["o2"]}});
  const r=await m.post(payload);
  assert.equal(r.body.inserted,0);assert.equal(m.stats().writes,0);
});
test("un turno de otras líneas no recibe la producción",async()=>{
  const other=mock({shiftLines:[{line_id:"l2"}]});
  assert.equal((await other.post(payload)).body.inserted,0);assert.equal(other.rows.size,0);
  const own=mock({shiftLines:[{line_id:"l2"},{line_id:"l1"}]});
  assert.equal((await own.post(payload)).body.inserted,1);
});
