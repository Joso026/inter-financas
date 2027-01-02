import test from "node:test";
import assert from "node:assert/strict";
import { calcularLimite, contasAVencer, dividirParcelas, simularCompra } from "../dist/calculo-limite.js";
import { hojeISO } from "../dist/datas.js";

const c = (tipo, vencimento, valor, nome = tipo) => ({ id: 1, nome, tipo, vencimento, valor });
const base = { hoje: "2027-01-22", saldo: 1000, compromissos: [], parcelas: 0, fatura: 0, faltaDesafio: 0 };
const fecha = (l) => assert.equal(Math.round(l.linhas.reduce((s, x) => s + x.valor, 0) * 100), Math.round(l.livre * 100));

test("sem compromissos: saldo dividido pelos dias, contando hoje", () => {
  const l = calcularLimite(base);
  assert.equal(l.dias, 10);
  assert.equal(l.porDia, 100);
  assert.equal(l.ate, "2027-01-31");
  fecha(l);
});

test("desconta contas, atrasadas, parcelas, fatura e Desafio", () => {
  const l = calcularLimite({ ...base, compromissos: [c("gasto", "2027-01-20", 100), c("gasto", "2027-01-25", 200)], parcelas: 50, fatura: 100, faltaDesafio: 150 });
  assert.equal(l.livre, 400);
  assert.equal(l.porDia, 40);
  fecha(l);
});

test("não libera hoje o dinheiro que só entra depois", () => {
  const l = calcularLimite({ ...base, saldo: 80, compromissos: [c("ganho", "2027-01-30", 5000, "Salário")] });
  assert.equal(l.recebimento.nome, "Salário");
  assert.equal(l.ate, "2027-01-29");
  assert.equal(l.porDia, 10);
  fecha(l);
});

test("conta que vence antes do recebimento gera falta, mesmo com o mês fechando positivo", () => {
  const l = calcularLimite({ ...base, saldo: 100, compromissos: [c("gasto", "2027-01-24", 300), c("ganho", "2027-01-28", 5000)] });
  assert.equal(l.porDia, 0);
  assert.equal(l.falta, 200);
  fecha(l);
});

test("ganho atrasado não conta; ganho de hoje conta; conta do mês seguinte não entra", () => {
  assert.equal(calcularLimite({ ...base, compromissos: [c("ganho", "2027-01-20", 999)] }).livre, 1000);
  assert.equal(calcularLimite({ ...base, compromissos: [c("ganho", "2027-01-22", 500)] }).livre, 1500);
  assert.equal(calcularLimite({ ...base, compromissos: [c("gasto", "2027-02-01", 999)] }).livre, 1000);
});

test("último dia do mês: um dia só, e o limite arredonda para baixo", () => {
  assert.equal(calcularLimite({ ...base, hoje: "2027-01-31" }).dias, 1);
  assert.equal(calcularLimite({ ...base, hoje: "2027-01-29", saldo: 100 }).porDia, 33.33);
});

test("contas a vencer: atrasadas primeiro, saldo corrente e janela de 7 dias", () => {
  const l = contasAVencer("2027-01-29", 500, [
    c("gasto", "2027-02-02", 100, "B"), c("gasto", "2027-01-27", 50, "A"), c("ganho", "2027-02-02", 300, "G"),
    c("ganho", "2027-01-20", 999, "ganho atrasado"), c("gasto", "2027-02-06", 1, "fora"),
  ]);
  assert.deepEqual(l.map((x) => [x.nome, x.saldoDepois]), [["A", 450], ["G", 750], ["B", 650]]);
  assert.equal(l[0].atrasada, true);
});

test("parcelas somam exatamente o total", () => {
  for (const [v, n] of [[100, 3], [0.05, 2], [1999.99, 12], [1, 24]]) {
    const p = dividirParcelas(v, n);
    assert.equal(p.length, n);
    assert.equal(Math.round(p.reduce((s, x) => s + x, 0) * 100), Math.round(v * 100));
  }
});

test("simulação: acumula as parcelas e acha o primeiro mês negativo", () => {
  const meses = ["2027-01-01", "2027-02-01", "2027-03-01"].map((competencia, i) => ({ competencia, saldo: [500, 300, 400][i] }));
  const s = simularCompra(meses, { valor: 800, parcelas: 4, inicio: "2027-01-01" });
  assert.deepEqual(s.linhas.map((l) => l.com), [300, -100, -200]);
  assert.equal(s.negativoSem, null);
  assert.equal(s.negativoCom, "2027-02-01");
  assert.equal(s.foraDoPeriodo, 200);
});

test("hoje é o dia de São Paulo mesmo com o servidor em UTC", () => {
  assert.equal(hojeISO(new Date("2027-02-01T01:00:00Z")), "2027-01-31"); // 22h do dia 31
  assert.equal(hojeISO(new Date("2027-02-01T03:00:00Z")), "2027-02-01"); // meia-noite
});
