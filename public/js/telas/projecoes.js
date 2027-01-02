// Projeções: saldo previsto no fim do mês e nos próximos meses.
import { api, brl, dataBR, el } from "../util.js";
import { COR, barra, criarGrafico, mesCurto, opcoesBase, tabelaDados } from "../graficos.js";
import { painelSimulador } from "../simulador.js";

export async function telaProjecoes(raiz) {
  const estado = { meses: 12, ganhosVariaveis: true };
  const controles = el("section", { class: "painel" });
  const corpo = el("div", { style: { display: "grid", gap: "20px" } });
  raiz.append(painelSimulador({ ganhosVariaveis: () => estado.ganhosVariaveis }), controles, corpo);
  let graficos = [];

  async function carregar() {
    const p = await api(`/api/projecao?meses=${estado.meses}&ganhosVariaveis=${estado.ganhosVariaveis ? 1 : 0}`);
    graficos.forEach((g) => g.destroy());
    graficos = [];

    controles.replaceChildren(el("div", { style: { display: "flex", gap: "16px", alignItems: "center", flexWrap: "wrap" } },
      el("span", { class: "sub", textContent: "Horizonte" }),
      el("div", { class: "atalhos" }, [6, 12, 24].map((n) =>
        el("button", { class: estado.meses === n ? "ativo" : "", textContent: `${n} meses`, onclick: () => { estado.meses = n; carregar(); } }))),
      el("label", { class: "check" },
        el("input", { type: "checkbox", checked: estado.ganhosVariaveis, onchange: (e) => { estado.ganhosVariaveis = e.target.checked; carregar(); } }),
        `Contar entradas variáveis médias (${brl(p.premissas.ganhoVariavelMedio)}/mês)`)));

    const m = p.mes;
    const ultimo = p.futuro[p.futuro.length - 1];
    const fimMes = new Date(`${m.competencia}T12:00:00`);
    fimMes.setMonth(fimMes.getMonth() + 1, 0);

    // ── Números principais ──
    const ritmoPct = p.premissas.gastoVariavelMedio > 0 ? m.ritmoVariavel / p.premissas.gastoVariavelMedio : 0;
    corpo.replaceChildren(
      el("div", { class: "grade" },
        cartao("Saldo hoje", brl(p.saldoAtual), "contas correntes", p.saldoAtual < 0 ? "neg" : ""),
        cartao(`Previsto em ${dataBR(fimMes.toISOString())}`, brl(m.saldoFimMes), `faltam ${m.diasRestantes} dias`, m.saldoFimMes < 0 ? "neg" : "pos"),
        cartao("Gastos variáveis no mês", brl(m.gastoVariavelNoMes),
          `nesse ritmo fecha em ${brl(m.ritmoVariavel)} · média ${brl(p.premissas.gastoVariavelMedio)}`,
          ritmoPct > 1.1 ? "neg" : ""),
        cartao(`Previsto em ${mesCurto(ultimo.competencia)}`, brl(ultimo.saldoFinal),
          `${ultimo.saldoFinal >= p.saldoAtual ? "+" : ""}${brl(ultimo.saldoFinal - p.saldoAtual)} em relação a hoje`,
          ultimo.saldoFinal < 0 ? "neg" : "pos")),
      painelFimDoMes(p),
      painelSaldo(p),
      painelFluxo(p),
      el("p", { class: "sub", textContent: premissasTexto(p) }));
  }

  function painelFimDoMes(p) {
    const m = p.mes;
    const linhas = [
      ["Saldo hoje", p.saldoAtual],
      ["+ Ganhos fixos a receber", m.ganhosAReceber],
      ...(p.premissas.incluiGanhosVariaveis ? [["+ Entradas variáveis esperadas", m.ganhosVariaveisRestantes]] : []),
      ["− Gastos fixos a pagar", -m.gastosAPagar],
      ...(m.parcelas ? [["− Parcelas do cartão", -m.parcelas]] : []),
      [`− Gastos variáveis estimados (${m.diasRestantes} dias)`, -m.variaveisRestantes],
    ];
    return el("section", { class: "painel" },
      el("h2", {}, "Como fecha este mês"),
      el("div", { class: "duas-colunas" },
        el("table", {}, el("tbody", {},
          linhas.map(([rotulo, v]) => el("tr", {}, el("td", { textContent: rotulo }), el("td", { class: "valor " + (v < 0 ? "neg" : ""), textContent: brl(v === 0 ? 0 : v) }))),
          el("tr", {}, el("td", {}, el("b", { textContent: "= Saldo previsto no fim do mês" })),
            el("td", { class: "valor" }, el("b", { class: m.saldoFimMes < 0 ? "neg" : "pos", textContent: brl(m.saldoFimMes) }))))),
        el("div", {},
          el("div", { class: "sub", style: { marginBottom: "6px" }, textContent: "Fixos ainda pendentes este mês" }),
          m.pendentes.length
            ? el("table", {}, el("tbody", {}, m.pendentes.map((x) => el("tr", {},
                el("td", { textContent: x.nome }), el("td", { class: "sub", textContent: dataBR(x.vencimento) }),
                el("td", { class: "valor " + (x.tipo === "gasto" ? "neg" : "pos"), textContent: brl(x.tipo === "gasto" ? -x.valor_previsto : x.valor_previsto) })))))
            : el("div", { class: "vazio" }, "Nenhum. ", el("a", { href: "#/fixos", textContent: "Cadastre seus fixos" }), " para a projeção ficar mais precisa."))));
  }

  function painelSaldo(p) {
    const canvas = el("canvas");
    const rotulos = [...p.historico.map((h) => h.competencia), p.mes.competencia, ...p.futuro.map((f) => f.competencia)];
    const nHist = p.historico.length;
    const real = [...p.historico.map((h) => h.saldoFinal), p.saldoAtual, ...p.futuro.map(() => null)];
    const proj = [...p.historico.map(() => null), p.saldoAtual, ...p.futuro.map((f) => f.saldoFinal)];
    // O mês atual vale "hoje" na linha real e é o ponto de partida da projeção.
    proj[nHist] = p.saldoAtual;
    const temNegativo = [...real, ...proj].some((v) => v != null && v < 0);

    const opcoes = opcoesBase({ legenda: true });
    opcoes.plugins.tooltip.callbacks.title = (itens) => {
      const i = itens[0].dataIndex;
      return i === nHist ? `${mesCurto(rotulos[i])} (hoje)` : `${mesCurto(rotulos[i])} · fim do mês`;
    };
    opcoes.plugins.tooltip.filter = (item) => item.raw != null && !(item.datasetIndex === 1 && item.dataIndex === nHist);
    if (temNegativo) {
      opcoes.scales.y.grid.color = (ctx) => (ctx.tick.value === 0 ? "#bdbcb6" : COR.grade);
      opcoes.scales.y.grid.lineWidth = (ctx) => (ctx.tick.value === 0 ? 1.5 : 1);
    }

    setTimeout(() => graficos.push(criarGrafico(canvas, {
      type: "line",
      data: {
        labels: rotulos.map(mesCurto),
        datasets: [
          { label: "Saldo real", data: real, borderColor: COR.s1, backgroundColor: COR.s1, borderWidth: 2, pointRadius: 0, pointHoverRadius: 5, tension: 0.25 },
          { label: "Saldo projetado", data: proj, borderColor: COR.s1, backgroundColor: COR.s1, borderWidth: 2, borderDash: [6, 5], pointRadius: 0, pointHoverRadius: 5, tension: 0.25 },
        ],
      },
      options: opcoes,
    })));

    return el("section", { class: "painel" },
      el("h2", {}, "Saldo das contas: real e projetado"),
      el("div", { style: { height: "300px" } }, canvas),
      tabelaDados(el, ["Mês", "Saldo no fim do mês"], rotulos.map((c, i) => [
        mesCurto(c) + (i === nHist ? " (hoje)" : i > nHist ? " (projetado)" : ""),
        brl(real[i] ?? proj[i]),
      ])));
  }

  function painelFluxo(p) {
    const canvas = el("canvas");
    const f = p.futuro;
    const opcoes = opcoesBase({ empilhado: true });
    opcoes.plugins.tooltip.callbacks.footer = (itens) => {
      const x = f[itens[0].dataIndex];
      return `Resultado do mês: ${brl(x.resultado)}`;
    };
    setTimeout(() => graficos.push(criarGrafico(canvas, {
      type: "bar",
      data: {
        labels: f.map((x) => mesCurto(x.competencia)),
        datasets: [
          { label: "Entradas previstas", data: f.map((x) => x.ganhosFixos + x.ganhosVariaveis), stack: "entradas", ...barra(COR.s1) },
          { label: "Gastos fixos", data: f.map((x) => x.gastosFixos), stack: "saidas", ...barra(COR.s2) },
          { label: "Parcelas", data: f.map((x) => x.parcelas), stack: "saidas", ...barra(COR.s3) },
          { label: "Gastos variáveis (média)", data: f.map((x) => x.variaveis), stack: "saidas", ...barra(COR.s4) },
        ],
      },
      options: opcoes,
    })));
    return el("section", { class: "painel" },
      el("h2", {}, "Entradas e saídas previstas por mês"),
      el("div", { style: { height: "300px" } }, canvas),
      tabelaDados(el, ["Mês", "Entradas", "Gastos fixos", "Parcelas", "Variáveis", "Resultado", "Saldo final"],
        f.map((x) => [mesCurto(x.competencia), brl(x.ganhosFixos + x.ganhosVariaveis), brl(x.gastosFixos), brl(x.parcelas),
          brl(x.variaveis), brl(x.resultado), brl(x.saldoFinal)])));
  }

  await carregar();
}

function premissasTexto(p) {
  const pr = p.premissas;
  return [
    `Premissas: gastos variáveis = média dos últimos ${pr.mesesNaMedia || 0} mês(es) completos (${brl(pr.gastoVariavelMedio)}/mês), sem contar fixos cadastrados, parcelas e categorias fora dos totais.`,
    pr.incluiGanhosVariaveis ? `Entradas variáveis = média de ${brl(pr.ganhoVariavelMedio)}/mês.` : "Entradas variáveis não contadas (visão conservadora).",
    "Fixos e parcelas vêm do cadastro e do cartão.",
    p.faturaCartao ? `A fatura atual do cartão (${brl(p.faturaCartao)}) não entra separada: as compras já estão na média de variáveis.` : "",
  ].filter(Boolean).join(" ");
}

function cartao(rotulo, valor, extra, classe) {
  return el("div", { class: "cartao" },
    el("div", { class: "rotulo", textContent: rotulo }),
    el("div", { class: `numero ${classe}`, textContent: valor }),
    el("div", { class: "extra", textContent: extra }));
}
