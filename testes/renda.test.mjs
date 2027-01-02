import test from "node:test";
import assert from "node:assert/strict";
import { mesAtual, nivelarRenda } from "../dist/calculo-renda.js";

const m = (i, entradas, saidas = 3000) => ({ competencia: `2026-0${i}-01`, entradas, saidas });

test("renda segura é a média dos 3 meses mais fracos", () => {
  const r = nivelarRenda([m(1, 3000), m(2, 6000), m(3, 2000), m(4, 5000), m(5, 4000)]);
  assert.deepEqual([r.segura, r.rendaMedia, r.gastoMedio, r.passaDaSegura], [3000, 4000, 3000, 0]);
  assert.deepEqual(r.linhas.map((l) => l.diferenca), [0, 3000, -1000, 2000, 1000]);
  assert.deepEqual(r.linhas.map((l) => l.fraco), [true, false, true, false, true]);
  assert.equal(r.colchao, 0);
});

test("mês fraco no começo exige um valor inicial, e gasto acima da renda segura aparece", () => {
  const r = nivelarRenda([m(1, 1000, 3500), m(2, 2000, 3500), m(3, 3000, 3500), m(4, 6000, 3500)]);
  assert.deepEqual([r.segura, r.colchao, r.passaDaSegura], [2000, 1000, 1500]);
});

test("histórico curto não gera sugestão", () => {
  assert.equal(nivelarRenda([m(1, 1), m(2, 2), m(3, 3)]), null);
});

test("renda segura arredonda para baixo; empates escolhem só 3 meses", () => {
  const r = nivelarRenda([m(1, 100), m(2, 100), m(3, 100.02), m(4, 100.02)]);
  assert.equal(r.segura, 100);
  assert.equal(r.linhas.filter((l) => l.fraco).length, 3);
});

test("mês atual: separar só o que passa da renda segura", () => {
  assert.deepEqual(mesAtual(2000, 2500.5), { entrou: 2500.5, separar: 500.5, faltaParaSegura: 0 });
  assert.deepEqual(mesAtual(2000, 0), { entrou: 0, separar: 0, faltaParaSegura: 2000 });
});
