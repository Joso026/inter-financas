// Painéis da Visão geral: quanto dá para gastar por dia e contas a vencer.
import { brl, dataBR, el } from "./util.js";

const diaMes = (s) => dataBR(s).slice(0, 5);
const dias = (n) => `${n} dia${n === 1 ? "" : "s"}`;

export function painelLimite({ limite: l, gastosSemCadastro }) {
  const quando = l.recebimento
    ? `até ${diaMes(l.ate)}, véspera de “${l.recebimento.nome}”`
    : `até o fim do mês (${diaMes(l.ate)})`;
  const explicacao = l.falta > 0
    ? `Faltam ${brl(l.falta)} para pagar o que já está previsto ${quando}.`
    : l.livre > 0
      ? `${brl(l.livre)} livres para ${dias(l.dias)}, contando hoje, ${quando}.`
      : `O dinheiro disponível já está todo comprometido ${quando}.`;
  return el("section", { class: "painel" },
    el("h2", {}, "Você pode gastar por dia"),
    el("div", { class: `numero-grande ${l.falta > 0 ? "neg" : l.porDia > 0 ? "pos" : ""}`, textContent: brl(l.porDia) }),
    el("p", { class: "sub", textContent: explicacao }),
    gastosSemCadastro ? el("p", { class: "sub" }, `${gastosSemCadastro} gasto(s) que parecem fixos não estão cadastrados, então ${l.falta > 0 ? "a falta pode ser maior" : "o valor real pode ser menor"}. `,
      el("a", { href: "#/fixos", textContent: "Ver sugestões" })) : null,
    el("details", {},
      el("summary", { textContent: "Como chegamos nesse valor" }),
      el("table", {}, el("tbody", {},
        l.linhas.map((x) => el("tr", {}, el("td", { textContent: x.rotulo }), el("td", { class: `valor ${x.valor < 0 ? "neg" : ""}`, textContent: brl(x.valor) }))),
        el("tr", {}, el("td", {}, el("b", { textContent: "= Livre" })), el("td", { class: "valor" }, el("b", { textContent: brl(l.livre) }))),
        l.falta > 0 ? null : el("tr", {}, el("td", { textContent: `÷ ${dias(l.dias)}` }), el("td", { class: "valor" }, el("b", { textContent: `${brl(l.porDia)} por dia` }))))),
      el("p", { class: "sub", textContent: "Entradas variáveis não contam, porque podem não vir. Se você recebe mais de uma vez no mês, vale o período mais apertado." })));
}

export function painelVencer({ proximas }) {
  const contas = proximas.filter((c) => c.tipo === "gasto");
  const quando = (c) => c.atrasada ? `venceu ${diaMes(c.vencimento)}` : c.dias === 0 ? "hoje" : c.dias === 1 ? "amanhã" : `${diaMes(c.vencimento)}, em ${dias(c.dias)}`;
  return el("section", { class: "painel" },
    el("h2", {}, "Contas dos próximos 7 dias", el("a", { class: "sub", href: "#/fixos", textContent: "Ver fixos →" })),
    !contas.length
      ? el("div", { class: "vazio", textContent: "Nenhuma conta fixa vence nos próximos 7 dias." })
      : el("table", {},
          el("thead", {}, el("tr", {}, el("th", { textContent: "Conta" }), el("th", { class: "valor", textContent: "Valor" }), el("th", { class: "valor", textContent: "Saldo depois" }))),
          el("tbody", {}, proximas.map((c) => el("tr", {},
            el("td", {}, el("b", { textContent: c.nome }), el("div", { class: `sub ${c.atrasada ? "neg" : ""}`, textContent: quando(c) })),
            el("td", { class: `valor ${c.tipo === "gasto" ? "neg" : "pos"}`, textContent: (c.tipo === "gasto" ? "−" : "+") + brl(c.valor) }),
            el("td", { class: `valor ${c.saldoDepois < 0 ? "neg" : ""}`, textContent: brl(c.saldoDepois) }))))));
}

/** Orçamento da semana. O limite por dia continua mandando: aqui ele só é mostrado até domingo. */
export function painelSemana(s) {
  const linha = (o) => {
    const passou = o.resta < 0;
    const pct = o.limite > 0 ? Math.min(100, (o.gasto / o.limite) * 100) : o.gasto > 0 ? 100 : 0;
    return el("div", { class: "orc-linha" },
      el("div", { class: "orc-topo" },
        el("a", { href: `#/extrato/categoria=${o.categoria_id}&classe=nao_fixos&conta=dia_a_dia&tipo=saida&periodo=personalizado&de=${s.de}&ate=${s.ate}`, style: { color: "inherit" }, textContent: `${o.icone ?? ""} ${o.nome}`.trim() }),
        el("span", { class: `status ${passou ? "atrasado" : "ok"}`, textContent: passou ? `! Passou ${brl(-o.resta)}` : `✓ Restam ${brl(o.resta)}` })),
      el("div", { class: "orc-trilho" }, el("div", { class: `orc-preenchido ${passou ? "critico" : "bom"}`, style: { width: `${pct}%` } })),
      el("div", { class: "orc-rodape" },
        el("span", { textContent: `${brl(o.gasto)} de ${brl(o.limite)} nesta semana` }),
        passou && o.proximas != null ? el("span", { class: "sub", textContent: `as próximas semanas ficam com ${brl(o.proximas)}` }) : null));
  };
  return el("section", { class: "painel" },
    el("h2", {}, "Esta semana", el("span", { class: "sub", textContent: `${diaMes(s.de)} a ${diaMes(s.ate)}` })),
    el("p", { style: { marginTop: 0 } }, "Você pode gastar ", el("b", { textContent: brl(s.livre) }), ` de hoje até ${diaMes(s.ate)}, seguindo o limite por dia.`),
    s.orcamentos.length
      ? [s.orcamentosPassam ? el("p", { class: "sub", textContent: `Os orçamentos ainda permitem ${brl(s.restaOrcamentos)} nesta semana, mais do que você tem livre. Vale o valor menor.` }) : null,
         el("div", { class: "orc-lista" }, s.orcamentos.map(linha)),
         el("p", { class: "sub", textContent: "Os fixos de cada categoria saem do orçamento antes de dividir o mês em semanas. Assinaturas ficam de fora, porque são cobradas uma vez por mês." })]
      : el("p", { class: "sub" }, "Para dividir por categoria, ", el("a", { href: "#/plano", textContent: "crie orçamentos no Plano" }), "."));
}
