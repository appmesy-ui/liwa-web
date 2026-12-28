import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only";

function mockAssignment({ signedIn = true, role = "viewer", lines = [{id:"l1",org_id:"o1",plant_id:"p1"}] } = {}) {
  let privilegedCalls = 0;
  let rpcCalls = 0;
  const auth = {
    auth: { getUser: async () => ({data:{user:signedIn?{id:"user1"}:null},error:null}) },
    schema() { return this; },
    from() {
      const q = {select(){return q},eq(){return q},single:async()=>({data:{id:"t1",org_id:"o1",plant_id:"p1"},error:null})};
      return q;
    },
    rpc: async (name) => ({data:name==="is_admin_of"?role==="admin":role==="plant_manager",error:null}),
  };
  const privileged = {
    schema(){return this;},
    from(){return {select(){return this},in:async()=>({data:lines,error:null})}},
    rpc:async(name,params)=>{
      rpcCalls++;
      assert.equal(name,"assign_lines_to_today_shift");
      assert.deepEqual(params,{p_org_id:"o1",p_plant_id:"p1",p_template_id:"t1",p_line_ids:["l1"]});
      return {data:[{si_id:"s1",added_cnt:1,removed_cnt:0}],error:null};
    },
  };
  const clean=stripTypeScriptTypes(readFileSync("app/api/shifts/templates/[templateId]/lines/route.ts","utf8").replace(/^\uFEFF/,""),{mode:"strip"})
    .replace(/^import .*?;\s*$/gm,"").replace(/^export /gm,"");
  const post=new Function("createRouteHandlerClient","createClient","cookies","NextResponse",clean+"\nreturn POST;")(
    ()=>auth,()=>{privilegedCalls++;return privileged},()=>({}),{json:(body,opts)=>({body,status:opts?.status??200})});
  return { post: (body)=>post({json:async()=>body},{params:{templateId:"t1"}}), counts:()=>({privilegedCalls,rpcCalls}) };
}
test("asignación: sin sesión no llega al servidor privilegiado",async()=>{
  const mock=mockAssignment({signedIn:false});
  assert.equal((await mock.post({lineIds:["l1"]})).status,401);
  assert.deepEqual(mock.counts(),{privilegedCalls:0,rpcCalls:0});
});
test("asignación: viewer no puede cambiar plantillas",async()=>{
  const mock=mockAssignment();
  assert.equal((await mock.post({lineIds:["l1"]})).status,403);
  assert.deepEqual(mock.counts(),{privilegedCalls:0,rpcCalls:0});
});
test("asignación: administrador y gerente de planta acceden",async()=>{
  for (const role of ["admin","plant_manager"]) {
    const mock=mockAssignment({role});
    assert.equal((await mock.post({lineIds:["l1","l1"],openToday:true})).status,200);
    assert.deepEqual(mock.counts(),{privilegedCalls:1,rpcCalls:1});
  }
});
test("asignación: rechaza líneas faltantes o de otra planta",async()=>{
  for (const lines of [[],[{id:"l1",org_id:"o1",plant_id:"p2"}]]) {
    const mock=mockAssignment({role:"admin",lines});
    assert.equal((await mock.post({lineIds:["l1"]})).status,400);
    assert.equal(mock.counts().rpcCalls,0);
  }
});
test("asignación: un cuerpo mal formado no borra asignaciones",async()=>{
  const mock=mockAssignment({role:"admin"});
  assert.equal((await mock.post({})).status,400);
  assert.deepEqual(mock.counts(),{privilegedCalls:0,rpcCalls:0});
});
