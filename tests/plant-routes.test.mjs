import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as time from "../lib/plant-time.ts";
import { summarizeMachineShiftRows } from "../lib/machine-shift-report.ts";
import { loadOpenShifts } from "../lib/open-shifts.ts";
import { byLinePlace, finishedUnits, loadLineOutputs, outputByLine } from "../lib/line-output.ts";
import { machineState } from "../lib/live-machines.ts";
import { pickShift } from "../lib/shifts.ts";

// Prueba de contrato de las rutas reales, con transporte Supabase en memoria.
// No se usa un servidor, no se escriben datos y no hacen falta credenciales.
class ReportPlantError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}
const plant = { id: "p1", orgId: "o1", name: "Plant A", timezone: "Europe/Madrid" };
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only";

function mockRoute(path, { data = {}, scope = async () => plant } = {}) {
  const calls = [];
  function from(table) {
    const q = { then(resolve) { return Promise.resolve({ data: data[table] ?? [], error: null }).then(resolve); } };
    for (const op of ["select","eq","gte","lt","lte","gt","order","in","limit","not","single","range"]) {
      q[op] = (...args) => { calls.push([table,op,...args]); return q; };
    }
    return q;
  }
  const client = { from, schema() { return client; } };
  const clean = stripTypeScriptTypes(readFileSync(path,"utf8"),{ mode:"strip" })
    .replace(/^import .*?;\s*$/gm,"").replace(/^export /gm,"");
  const names = ["createClient","NextResponse","getReportPlant","getScopedPlant","ReportPlantError","summarizeMachineShiftRows","loadOpenShifts","byLinePlace","finishedUnits","loadLineOutputs","outputByLine","machineState","pickShift",...Object.keys(time)];
  const values = [() => client,{ json:(body,opts)=>({ body,status:opts?.status??200 }) },scope,scope,ReportPlantError,summarizeMachineShiftRows,loadOpenShifts,byLinePlace,finishedUnits,loadLineOutputs,outputByLine,machineState,pickShift,...Object.values(time)];
  return { calls, GET: new Function(...names,clean+"\nreturn GET;")(...values) };
}

test("Resumen filtra por planta/organización y medianoches locales exclusivas", async () => {
  const { calls, GET } = mockRoute("app/api/reporting/turno-resumen/route.ts");
  const r = await GET({ url:"https://example.invalid?from=2026-03-29&to=2026-03-29&plantId=p1" });
  assert.equal(r.status,200);
  assert.equal(r.body.filters.timezone,"Europe/Madrid");
  for (const c of [
    ["v_reporting_shift_summary_v2","eq","org_id","o1"],
    ["v_reporting_shift_summary_v2","eq","plant_id","p1"],
    ["v_reporting_shift_summary_v2","gte","shift_start","2026-03-28T23:00:00.000Z"],
    ["v_reporting_shift_summary_v2","lt","shift_start","2026-03-29T22:00:00.000Z"],
  ]) assert.ok(calls.some(x=>JSON.stringify(x)===JSON.stringify(c)));
});
test("Paros aplica calendario de Panamá y respeta el ámbito", async () => {
  const { calls, GET } = mockRoute("app/api/reporting/turno-paros/route.ts",{scope:async()=>({...plant,timezone:"America/Panama"})});
  const r = await GET({ url:"https://example.invalid?from=2026-07-15&to=2026-07-15&plantId=p1" });
  assert.equal(r.status,200);
  assert.equal(r.body.filters.timezone,"America/Panama");
  for (const c of [
    ["v_events_ui","eq","org_id","o1"],
    ["v_events_ui","eq","plant_id","p1"],
    ["v_events_ui","gte","started_at","2026-07-15T05:00:00.000Z"],
    ["v_events_ui","lt","started_at","2026-07-16T05:00:00.000Z"],
  ]) assert.ok(calls.some(x=>JSON.stringify(x)===JSON.stringify(c)));
});
test("reporte no consulta datos cuando no tiene planta autorizada", async () => {
  const { calls, GET } = mockRoute("app/api/reporting/turno-paros/route.ts",{scope:async()=>{throw new ReportPlantError("Prohibido",403)}});
  assert.equal((await GET({url:"https://example.invalid?from=2026-07-15&to=2026-07-15&plantId=p2"})).status,403);
  assert.equal(calls.length,0);
});
test("calendario conserva los límites de un turno nocturno, aunque la plantilla cambie", async () => {
  const instance = {
    id:"s1",plant_id:"p1",template_id:"t1",shift_date:"2026-03-28",
    starts_at:"2026-03-28T21:00:00Z",ends_at:"2026-03-29T04:00:00Z",schedule_timezone:"Europe/Madrid",time_basis:"plant_local"
  };
  const { GET } = mockRoute("app/api/shifts/calendar/route.ts",{data:{
    shift_instances:[instance],
    shift_templates:[{id:"t1",name:"Noche modificada",code:"N",starts_at:"23:00",ends_at:"07:00"}],
    shift_instance_lines:[{shift_instance_id:"s1"}],
  }});
  const r=await GET({url:"https://example.invalid?plant_id=p1&from=2026-03-28&to=2026-03-29"});
  assert.equal(r.status,200);
  const cal=r.body.days[0].instances[0];
  assert.equal(cal.starts_at,instance.starts_at);
  assert.equal(cal.ends_at,instance.ends_at);
  assert.equal(cal.timezone,"Europe/Madrid");
  assert.equal(r.body.days[1].date,"2026-03-29");
});
test("Live delimita turno [inicio, fin) y usa la zona local en turno activo", async () => {
  const instance = {shift_instance_id:"s1",plant_id:"p1",starts_at:"2026-03-28T21:00:00Z",ends_at:"2026-03-29T04:00:00Z",schedule_timezone:"Europe/Madrid",shift_templates:{name:"Noche"},shift_instance_lines:[]};
  const { calls, GET }=mockRoute("app/api/live-kpis/route.ts",{data:{shift_instances:[instance]}});
  const r=await GET({url:"https://example.invalid?now=2026-03-29T02%3A00%3A00Z"});
  assert.equal(r.status,200);
  assert.equal(r.body.shifts[0].timezone,"Europe/Madrid");
  assert.deepEqual(r.body.rows,[]);
  assert.ok(calls.some(x=>JSON.stringify(x)===JSON.stringify(["shift_instances","gt","ends_at","2026-03-29T02:00:00.000Z"])));
});

test("Live suma todos los turnos activos y enseña las máquinas dadas de alta", async () => {
  const shift=(id,start,line)=>({shift_instance_id:id,plant_id:"p1",starts_at:start,ends_at:"2026-03-10T14:00:00Z",schedule_timezone:"Europe/Madrid",shift_templates:{name:id},shift_instance_lines:[{line_id:line}]});
  const oee=(s,l,m,run)=>({shift_instance_id:s,line_id:l,machine_id:m,good_units:90,scrap_units:10,run_time_s:run,quality:.9,performance:.5});
  const last=(s)=>[{shift_instance_id:s,ts_start:"2026-03-10T09:55:00Z",ts_end:"2026-03-10T10:00:00Z",run_time_s:300,good_units:9,scrap_units:1}];
  const { GET }=mockRoute("app/api/live-kpis/route.ts",{data:{
    shift_instances:[shift("a","2026-03-10T06:00:00Z","l1"),shift("b","2026-03-10T08:00:00Z","l2")],
    lines:[{id:"l1",code:"L1"},{id:"l2",code:"L2"}],
    v_oee_by_shift:[oee("a","l1","m1",7200),oee("b","l2","m2",5400)],
    machines:[{id:"m1",code:"ENV",name:"ENV",line_id:"l1",production:last("a")},{id:"m2",code:"PAL",name:"PAL",line_id:"l2",is_line_output:true,production:last("b")},{id:"m3",code:"ETI",name:"ETI",line_id:"l2",production:[]}],
  }});
  const r=await GET({url:"https://example.invalid?now=2026-03-10T10%3A00%3A00Z"});
  assert.deepEqual(r.body.rows.map(x=>[x.line_code,x.availability]),[["L1",.5],["L2",.75]]);
  assert.deepEqual(r.body.shifts.map(x=>x.lines),[["L1"],["L2"]]);
  assert.deepEqual(r.body.machines.map(x=>[x.code,x.state,x.speed_u_min]),[["ENV","run",2],["ETI","stale",null],["PAL","run",2]]);
});

test("Resumen separa minutos-máquina sin marcha de paros registrados", async () => {
  const viewRow = {
    plant_id:"p1",shift_instance_id:"s1",line_code:"L1",production_machine_count:4,
    shift_start:"2026-09-01T20:00:00Z",shift_end:"2026-09-02T04:00:00Z",
    units_total:100,units_good:95,units_scrap:5,availability:.83625,performance:.89,quality:.95,oee:.707053375,
    planned_machine_sec:115200,run_machine_sec:96336,nonrun_machine_sec:18864,
    recorded_unplanned_machine_stop_sec:1800,recorded_unplanned_machine_event_count:3,
  };
  const { GET } = mockRoute("app/api/reporting/turno-resumen/route.ts",{data:{v_reporting_shift_summary_v2:[viewRow]}});
  const r=await GET({url:"https://example.invalid?from=2026-09-01&to=2026-09-01&plantId=p1"});
  assert.equal(r.status,200);
  assert.equal(r.body.rows[0].planned_machine_min,1920);
  assert.equal(r.body.rows[0].run_machine_min,1605.6);
  assert.equal(r.body.rows[0].nonrun_machine_min,314.4);
  assert.equal(r.body.rows[0].recorded_unplanned_machine_stop_min,30);
  assert.equal(r.body.summary.total_recorded_unplanned_machine_stop_min,30);
  assert.equal(r.body.summary.total_recorded_unplanned_machine_event_count,3);
  assert.equal(r.body.summary.avg_oee,viewRow.oee);
  assert.equal(summarizeMachineShiftRows([]).avg_oee,null);
  assert.equal(summarizeMachineShiftRows([]).total_recorded_unplanned_machine_stop_min,0);
});
