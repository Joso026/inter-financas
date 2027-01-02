import test from "node:test";
import assert from "node:assert/strict";
import { inicioComum, orcamentoDaSemana, reservaEmMeses, resumirAssinatura, semanaDoMes } from "../dist/calculo-guardar.js";

test("reserva em meses arredonda para baixo e mostra o próximo marco", () => {
  assert.deepEqual(reservaEmMeses(1990, 1000), { meses: 1.9, proximoMarco: { meses: 3, valor: 3000, falta: 1010 } });
  assert.deepEqual(reservaEmMeses(0, 1000), { meses: 0, proximoMarco: { meses: 1, valor: 1000, falta: 1000 } });
  assert.equal(reservaEmMeses(6000, 1000).proximoMarco, null);
  assert.equal(reservaEmMeses(500, 0).meses, null);
  assert.equal(reservaEmMeses(-50, 1000).meses, 0);
});

test("semana vai de segunda a domingo e não sai do mês", () => {
  const s = semanaDoMes("2027-01-13"); // quarta
  assert.deepEqual([s.de, s.ate, s.dias, s.diasRestantes, s.diasDepois], ["2027-01-11", "2027-01-17", 7, 5, 14]);
  const i = semanaDoMes("2027-01-02"); // sábado; o mês começou na sexta
  assert.deepEqual([i.de, i.ate, i.dias, i.diasRestantes, i.diasDepois], ["2027-01-01", "2027-01-03", 3, 2, 28]);
  const f = semanaDoMes("2027-01-31"); // domingo, último dia
  assert.deepEqual([f.de, f.ate, f.diasRestantes, f.diasDepois], ["2027-01-25", "2027-01-31", 1, 0]);
  assert.equal(semanaDoMes("2027-02-28").diasDepois, 0);
});

test("orçamento da semana: tira os fixos, e a semana que estoura diminui as próximas", () => {
  const s = semanaDoMes("2027-01-13"); // 7 dias nesta semana + 14 depois
  const o = { categoria_id: 1, nome: "Mercado", valor: 1000, fixos: 200, antes: 170, naSemana: 100 };
  const r = orcamentoDaSemana(o, s); // restava 630 → 210 por semana
  assert.deepEqual([r.limite, r.resta, r.proximas], [210, 110, 265]);
  const e = orcamentoDaSemana({ ...o, naSemana: 350 }, s);
  assert.deepEqual([e.resta, e.proximas], [-140, 140]);
  const z = orcamentoDaSemana({ ...o, antes: 900 }, s);
  assert.deepEqual([z.limite, z.resta, z.proximas], [0, -100, 0]);
  assert.equal(orcamentoDaSemana(o, semanaDoMes("2027-01-31")).proximas, null);
});

const c = (data, valor) => ({ data, valor, descricao: "x" });
test("assinatura mensal com aumento", () => {
  const r = resumirAssinatura([c("2026-10-05", 39.9), c("2026-11-05", 44.9), c("2026-12-05", 44.9)], "2027-01-02");
  assert.deepEqual([r.ritmo, r.mensal, r.anual, r.aumento], ["mensal", 44.9, 538.8, { de: 39.9, para: 44.9, data: "2026-11-05" }]);
});

test("assinatura anual, única, parada e com duas cobranças por mês", () => {
  const a = resumirAssinatura([c("2026-01-10", 100), c("2027-01-01", 120)], "2027-01-02");
  assert.deepEqual([a.ritmo, a.mensal, a.anual], ["anual", 10, 120]);
  assert.deepEqual((({ ritmo, mensal }) => [ritmo, mensal])(resumirAssinatura([c("2026-12-20", 30)], "2027-01-02")), ["uma_vez", 0]);
  assert.equal(resumirAssinatura([c("2026-09-05", 30), c("2026-10-05", 30)], "2027-01-02").ritmo, "parou");
  const d = resumirAssinatura([c("2026-11-03", 10), c("2026-11-20", 25), c("2026-12-03", 10), c("2026-12-20", 25)], "2027-01-02");
  assert.deepEqual([d.ritmo, d.mensal, d.aumento], ["mensal", 35, null]);
});

test("início comum das descrições", () => {
  assert.equal(inicioComum(["Netflix.com 123", "NETFLIX.COM 456"]), "Netflix.com");
  assert.equal(inicioComum(["abc", "xyz"]), "");
});
