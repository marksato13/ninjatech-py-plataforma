import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const source = readFileSync(new URL("../src/components/tracking/estimate-math.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
});
const math = {};
compileFunction(outputText, ["exports"])(math);

test("Los costos internos requieren acceso a proyectos y cotizaciones", () => {
  for (const role of ["super_admin", "admin"]) {
    assert.equal(math.estimateAccess(role, "write", "write"), "edit");
    assert.equal(math.estimateAccess(role, "read", "write"), "view");
    assert.equal(math.estimateAccess(role, "write", "read"), "view");
    assert.equal(math.estimateAccess(role, "write", "none"), null);
    assert.equal(math.estimateAccess(role, undefined, "write"), null);
  }
  for (const role of ["client", "partner", undefined]) assert.equal(math.estimateAccess(role, "write", "write"), null);
  assert.equal(math.estimateAccess("collaborator", "write"), "hours");
  assert.equal(math.estimateAccess("collaborator", "read"), null);
});

test("El riesgo se aplica al concepto y se redondea a céntimos", () => {
  const line = { hours: "2.5", unit_cost: "12.71", risk_percent: "10" };
  assert.equal(math.lineCost(line), 3495);
  assert.equal(math.lineCost({ hours: "0.50", unit_cost: "2.01", risk_percent: "0" }), 101);
  for (const risk_percent of ["", "-5", "100.01", "1.002"]) {
    assert.equal(math.lineCost({ ...line, risk_percent }), null);
  }
  assert.equal(math.lineCost({ ...line, unit_cost: "" }), null);
});

test("El último hito absorbe el redondeo y todos deben tener importe positivo", () => {
  const split = (amount, ...values) => math.splitPlan(amount, values.map(percent => ({ percent })));
  assert.deepEqual(split("100.01", "50", "30", "20"), [50.01, 30, 20]);
  assert.deepEqual(split("300.00", "33.33", "66.67"), [99.99, 200.01]);
  assert.deepEqual(split("0.01", "100"), [0.01]);
  assert.equal(split("0.01", "50", "50"), null);
  assert.equal(split("100", "50", "49.99"), null);
  assert.equal(split("100", "100", "0"), null);
  assert.equal(split("1.007", "100"), null);
});
