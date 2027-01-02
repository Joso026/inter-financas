import test from "node:test";
import assert from "node:assert/strict";
import { ordenar, parcelaNaoCobreJuros, simularQuitacao, resumirDividas } from "../dist/calculo-dividas.js";

const d = (id, saldo, juros_mes, parcela) => ({ id, nome: `D${id}`, saldo, juros_mes, parcela });

test("sem juros: saldo dividido pela parcela", () => {
  const p = simularQuitacao([d(1, 1000, 0, 300)], 0, "juros");
  assert.deepEqual([p.meses, p.totalJuros], [4, 0]);
});

test("juros conferidos à mão: 1.000 a 10% com parcela de 600", () => {
  // mês 1: 1100 − 600 = 500; mês 2: 550 − 550 = 0. Juros 100 + 50.
  const p = simularQuitacao([d(1, 1000, 10, 600)], 0, "juros");
  assert.deepEqual([p.meses, p.totalJuros], [2, 150]);
});

test("parcela que não cobre os juros: avisa e não termina", () => {
  const x = d(1, 1000, 10, 100);
  assert.equal(parcelaNaoCobreJuros(x), true);
  assert.equal(simularQuitacao([x], 0, "juros").meses, null);
  assert.equal(parcelaNaoCobreJuros(d(1, 1000, 10, 100.01)), false);
  assert.ok(simularQuitacao([x], 50, "juros").meses > 0);
});

test("parcela da quitada reforça a próxima; 'como está' não repassa", () => {
  const l = [d(1, 100, 0, 100), d(2, 1000, 0, 100)];
  assert.equal(simularQuitacao(l, 0, "saldo").meses, 6);      // 1000 − 100, depois 200 por mês
  assert.equal(simularQuitacao(l, 0, "saldo", { repassar: false }).meses, 10);
});

test("maior juro primeiro paga menos juros; menor saldo quita a primeira antes", () => {
  const l = [d(1, 500, 1, 50), d(2, 2000, 12, 300)];
  const j = simularQuitacao(l, 200, "juros"), s = simularQuitacao(l, 200, "saldo");
  assert.ok(j.totalJuros < s.totalJuros);
  assert.ok(Math.min(...s.quitacoes.map((q) => q.mes)) <= Math.min(...j.quitacoes.map((q) => q.mes)));
  assert.deepEqual(ordenar(l, "juros").map((x) => x.id), [2, 1]);
  assert.deepEqual(ordenar(l, "saldo").map((x) => x.id), [1, 2]);
});

test("dívida quitada fica fora e juros desconhecidos contam como zero", () => {
  assert.equal(simularQuitacao([d(1, 0, 5, 10)], 0, "juros").meses, 0);
  assert.equal(simularQuitacao([d(1, 200, null, 100)], 0, "juros").meses, 2);
});

test("parcela descontada do salário fica separada e não pede fixo", () => {
  const r = resumirDividas([
    { id: 1, nome: "A", saldo: 5600, juros_mes: 7.8, parcela: 1690, desconto_folha: false, fixo_nome: "Fixo A" },
    { id: 2, nome: "B", saldo: 8000, juros_mes: null, parcela: 400.1, desconto_folha: true, fixo_nome: null },
    { id: 3, nome: "C", saldo: 100, juros_mes: 0, parcela: 50, desconto_folha: false, fixo_nome: null },
    { id: 4, nome: "Quitada", saldo: 0, juros_mes: 1, parcela: 99, desconto_folha: true, fixo_nome: null },
  ]);
  assert.deepEqual(r, { abertas: 3, total: 13700, parcelas: 1740, parcelasFolha: 400.1, semJuros: 1, semFixo: 1 });
});
