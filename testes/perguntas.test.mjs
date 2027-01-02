import test from "node:test";
import assert from "node:assert/strict";
import { PERGUNTAS, responder } from "../dist/calculo-perguntas.js";

const t = (data, descricao, valor, categoria_id = 1, categoria = "Mercado") => ({ data, descricao, valor, categoria_id, categoria, icone: null });
const base = { hoje: "2027-01-10", conta: "dia_a_dia" };
const limpo = (s) => s.replace(/\u00a0/g, " ");

test("todas as perguntas respondem, com e sem lançamentos", () => {
  for (const id of Object.keys(PERGUNTAS)) for (const l of [[], [t("2027-01-05", "Mercado X", -10), t("2026-12-05", "Mercado X", -10), t("2027-01-06", "Pix", 5, null, null)]]) {
    const r = responder(id, { ...base, mes: "2027-01-01", lancamentos: l, categoria: PERGUNTAS[id].categoria === "nao" ? undefined : "1" });
    assert.ok(r.frase.length > 10, id);
    assert.doesNotMatch(JSON.stringify(r), /NaN|undefined|Infinity/, id);
  }
});

test("mês em andamento compara só os mesmos dias do mês anterior", () => {
  const lancamentos = [t("2027-01-05", "A", -300), t("2026-12-08", "A", -100), t("2026-12-20", "A", -900), t("2027-01-07", "B", -50, 2, "Lazer")];
  const r = responder("gastei-mais", { ...base, mes: "2027-01-01", lancamentos });
  assert.match(limpo(r.frase), /gastou R\$ 350,00 .*R\$ 250,00 a mais/);
  assert.deepEqual(r.secoes[0].linhas.map((l) => [l.rotulo, l.valor]), [["Mercado", 200], ["Lazer", 50]]);
  const d = responder("gastei-mais", { ...base, mes: "2026-12-01", lancamentos }); // mês fechado: inteiro
  assert.equal(d.total, 1000);
});

test("lugares novos e os que não apareceram", () => {
  const r = responder("mudou", { ...base, mes: "2027-01-01", lancamentos: [t("2027-01-05", "Loja Nova 12", -80), t("2027-01-06", "Padaria", -5), t("2026-11-06", "Padaria", -5), t("2026-12-06", "Academia", -99)] });
  assert.deepEqual(r.secoes.map((s) => s.linhas.map((l) => l.rotulo)), [["Loja Nova 12"], ["Academia"]]);
});

test("link por texto some quando a busca pegaria lançamentos de outro lugar", () => {
  const r = responder("lugares", { ...base, mes: "2027-01-01", lancamentos: [t("2027-01-05", "Mercado", -80), t("2027-01-06", "Mercado Central", -5)] });
  const [a, b] = r.secoes[0].linhas;
  assert.equal(a.filtro, undefined);
  assert.match(b.filtro, /q=Mercado\+Central/);
});

test("dia da semana usa a média por dia, não o total", () => {
  // 1º a 10/01/2027: sexta, sábado e domingo aparecem 2 vezes; segunda, 1
  const r = responder("semana", { ...base, mes: "2027-01-01", lancamentos: [t("2027-01-01", "A", -60), t("2027-01-08", "A", -60), t("2027-01-04", "B", -90)] });
  assert.match(r.frase, /é segunda/);
});

test("pequenos: até 30 reais, inclusive", () => {
  const r = responder("pequenos", { ...base, mes: "2027-01-01", lancamentos: [t("2027-01-05", "A", -30), t("2027-01-05", "B", -30.01), t("2027-01-06", "A", -10)] });
  assert.equal(r.total, 40);
});

test("categoria filtra e respeita 'sem categoria'", () => {
  const lancamentos = [t("2027-01-05", "A", -30), t("2027-01-05", "B", -7, null, null)];
  assert.equal(responder("categoria", { ...base, mes: "2027-01-01", lancamentos, categoria: "sem" }).total, 7);
  assert.equal(responder("categoria", { ...base, mes: "2027-01-01", lancamentos, categoria: "1" }).total, 30);
});
