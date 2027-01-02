// Análises: evolução mensal (entradas × saídas, resultado) e gastos por categoria comparados com a média.
import { api, brl, el, iso } from "../util.js";
import { COR, barra, criarGrafico, mesCurto, opcoesBase, tabelaDados } from "../graficos.js";

const nomeMes = (comp) => new Date(`${comp.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
const maiuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const deslocar = (comp, n) => {
  const d = new Date(`${comp.slice(0, 10)}T12:00:00`);
  d.setMonth(d.getMonth() + n, 1);
  return d.toISOString().slice(0, 7);
};

export async function telaAnalises(raiz) {
  const contas = await api("/api/contas");
  const variosPapeis = contas.some((c) => c.papel !== "dia_a_dia");
  let conta = ""; // vazio = contas do dia a dia
  const graficos = [];
  const painelEvolucao = el("section", { class: "painel" });
  const painelResultado = el("section", { class: "painel" });
  const painelCategorias = el("section", { class: "painel" });
  if (contas.length > 1) {
    const sel = el("select", { onchange: () => { conta = sel.value; carregarEvolucao(); carregarCategorias(); } },
      el("option", { value: "", textContent: "Contas do dia a dia" }),
      contas.map((c) => el("option", { value: c.id, textContent: c.nome })));
    raiz.append(el("section", { class: "painel" }, el("label", { class: "check" }, "Analisar", sel)));
  }
  raiz.append(painelCategorias, el("div", { class: "duas-colunas" }, painelEvolucao, painelResultado));

  // ── Evolução (período escolhido: 6, 12 ou 24 meses) ──
  let mesesEvolucao = Number(localStorage.getItem("analisesMeses")) || 12;
  async function carregarEvolucao() {
    graficos.splice(0).forEach((g) => g.destroy());
    const ev = await api(`/api/analises/evolucao?meses=${mesesEvolucao}&conta=${encodeURIComponent(conta)}`);
    const rotulos = ev.map((m) => mesCurto(m.competencia) + (m.parcial ? "*" : ""));
    const cEvo = el("canvas");
    const cRes = el("canvas");
    const completos = ev.filter((m) => !m.parcial);
    const mediaPoupanca = completos.length
      ? completos.reduce((s, m) => s + m.resultado, 0) / Math.max(1, completos.reduce((s, m) => s + m.entradas, 0)) * 100
      : null;
    const seletor = el("div", { class: "atalhos" }, [6, 12, 24].map((n) =>
      el("button", { type: "button", class: mesesEvolucao === n ? "ativo" : "", textContent: `${n} meses`, onclick: () => {
        mesesEvolucao = n;
        localStorage.setItem("analisesMeses", String(n));
        carregarEvolucao();
      } })));

    painelEvolucao.replaceChildren(
      el("h2", {}, "Entradas e saídas por mês", seletor),
      el("div", { style: { height: "280px" } }, cEvo),
      el("p", { class: "sub", textContent: "* mês em andamento. Não inclui investimentos e transferências entre contas próprias." }),
      tabelaDados(el, ["Mês", "Entradas", "Saídas", "Resultado", "Poupança"], ev.map((m, i) => [
        rotulos[i], brl(m.entradas), brl(m.saidas), brl(m.resultado), m.taxaPoupanca == null ? "—" : `${m.taxaPoupanca.toLocaleString("pt-BR")}%`,
      ])));
    painelResultado.replaceChildren(
      el("h2", {}, "Quanto sobrou (ou faltou) por mês",
        mediaPoupanca == null ? "" : el("span", { class: "sub", textContent: `Taxa de poupança média: ${mediaPoupanca.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` })),
      el("div", { style: { height: "280px" } }, cRes),
      el("p", { class: "sub", textContent: "Taxa de poupança = resultado ÷ entradas do mês." }));

    graficos.push(criarGrafico(cEvo, {
      type: "bar",
      data: {
        labels: rotulos,
        datasets: [
          { label: "Entradas", data: ev.map((m) => m.entradas), ...barra(COR.s1) },
          { label: "Saídas", data: ev.map((m) => m.saidas), ...barra(COR.s2) },
        ],
      },
      options: opcoesBase(),
    }));

    const optRes = opcoesBase({ legenda: false });
    optRes.plugins.tooltip.callbacks.label = (ctx) => {
      const m = ev[ctx.dataIndex];
      return [` Resultado: ${brl(m.resultado)}`, m.taxaPoupanca == null ? "" : ` Poupança: ${m.taxaPoupanca.toLocaleString("pt-BR")}%`].filter(Boolean);
    };
    optRes.scales.y.grid.color = (ctx) => (ctx.tick.value === 0 ? "#bdbcb6" : COR.grade);
    graficos.push(criarGrafico(cRes, {
      type: "bar",
      data: {
        labels: rotulos,
        datasets: [{
          label: "Resultado",
          data: ev.map((m) => m.resultado),
          ...barra(COR.s1),
          backgroundColor: ev.map((m) => (m.resultado >= 0 ? COR.s1 : COR.negativo)),
        }],
      },
      options: optRes,
    }));
  }

  // ── Categorias ──
  let competencia = iso(new Date()).slice(0, 7);
  let mostrar = "todas"; // todas | acima | abaixo
  async function carregarCategorias() {
    const r = await api(`/api/analises/categorias?competencia=${competencia}&conta=${encodeURIComponent(conta)}`);
    const MOSTRAR = [["todas", "Todas"], ["acima", "Acima da média"], ["abaixo", "Abaixo da média"]];
    const visiveis = r.categorias.filter((c) => mostrar === "todas"
      || (mostrar === "acima" ? c.variacaoMedia == null || c.variacaoMedia > 0 : c.variacaoMedia != null && c.variacaoMedia < 0));
    const maior = Math.max(1, ...r.categorias.map((c) => Math.max(c.atual, c.media3)));
    const variacaoTotal = r.totais.media3 > 0 ? ((r.totais.atual - r.totais.media3) / r.totais.media3) * 100 : null;

    painelCategorias.replaceChildren(
      el("h2", {},
        el("span", { style: { display: "flex", gap: "10px", alignItems: "center" } },
          el("button", { textContent: "◀", onclick: () => { competencia = deslocar(r.competencia, -1); carregarCategorias(); } }),
          el("span", { textContent: `Gastos por categoria · ${maiuscula(nomeMes(r.competencia))}${r.parcial ? " (em andamento)" : ""}` }),
          el("button", { textContent: "▶", onclick: () => { competencia = deslocar(r.competencia, 1); carregarCategorias(); } })),
        el("span", { class: "sub", textContent:
          `Total ${brl(r.totais.atual)} · mês anterior ${brl(r.totais.anterior)} · média 3 meses ${brl(r.totais.media3)}` +
          (variacaoTotal == null ? "" : ` (${variacaoTotal > 0 ? "▲" : "▼"} ${Math.abs(variacaoTotal).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%)`) })),
      el("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap", marginBottom: "10px" } },
        el("div", { class: "legenda-meter", style: { margin: 0 } },
          el("span", {}, el("i", { class: "amostra-barra" }), "este mês"),
          el("span", {}, el("i", { class: "amostra-marca" }), "média dos 3 meses anteriores")),
        el("div", { class: "atalhos" }, MOSTRAR.map(([k, rotulo]) =>
          el("button", { type: "button", class: mostrar === k ? "ativo" : "", textContent: rotulo, onclick: () => { mostrar = k; carregarCategorias(); } })))),
      visiveis.length
        ? el("div", { class: "meter-lista" }, visiveis.map((c) => linhaCategoria(c, maior, r)))
        : el("div", { class: "vazio", textContent: r.categorias.length ? "Nenhuma categoria com esse filtro." : "Sem gastos nesse período." }));
  }

  function linhaCategoria(c, maior, r) {
    const fim = new Date(`${r.competencia}T12:00:00`);
    fim.setMonth(fim.getMonth() + 1, 0);
    const de = r.competencia.slice(0, 10);
    const ate = `${fim.getFullYear()}-${String(fim.getMonth() + 1).padStart(2, "0")}-${String(fim.getDate()).padStart(2, "0")}`;
    const href = `#/extrato/categoria=${c.id ?? "sem"}&periodo=personalizado&de=${de}&ate=${ate}&tipo=saida${conta ? `&conta=${encodeURIComponent(conta)}` : variosPapeis ? "&conta=dia_a_dia" : ""}`;
    const v = c.variacaoMedia;
    return el("a", { class: "meter-linha", href, title: `${c.qtd} lançamento(s) neste mês` },
      el("span", { class: "nome" }, el("span", { class: "ponto", style: { background: c.cor } }), ` ${c.icone ?? ""} ${c.nome}`),
      el("span", { class: "trilho" },
        el("span", { class: "preenchido", style: { width: `${(c.atual / maior) * 100}%`, background: c.cor } }),
        c.media3 > 0 ? el("span", { class: "marca", style: { left: `${(c.media3 / maior) * 100}%` } }) : null),
      el("span", { class: "valor", textContent: brl(c.atual) }),
      el("span", { class: "sub valor", textContent: `ant. ${brl(c.anterior)}` }),
      el("span", { class: "sub valor", textContent: `méd. ${brl(c.media3)}` }),
      el("span", { class: "sub valor", textContent: v == null ? "novo" : `${v > 0 ? "▲" : v < 0 ? "▼" : "="} ${Math.abs(v).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%` }));
  }

  await Promise.all([carregarEvolucao(), carregarCategorias()]);
}
