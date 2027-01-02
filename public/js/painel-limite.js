// Painéis da Visão geral: quanto dá para gastar por dia e contas a vencer.
import { brl, dataBR, el } from "./util.js";

const diaMes = (s) => dataBR(s).slice(0, 5);
const dias = (n) => `${n} dia${n === 1 ? "" : "s"}`;

export function painelLimite({ limite: l, gastosSemCadastro }) {
  const quando = l.recebimento
    ? `até ${diaMes(l.ate)}, véspera de “${l.recebimento.nome}”`
    : `até o fim do mês (${diaMes(l.ate)})`;
  const explicacao = l.falta > 0
    ? `As contas já previstas passam do dinheiro disponível ${quando}.`
    : l.livre > 0
      ? `${brl(l.livre)} livres para ${dias(l.dias)}, contando hoje, ${quando}.`
      : `O dinheiro disponível já está todo comprometido ${quando}.`;
  return el("section", { class: "painel" },
    el("h2", {}, l.falta > 0 ? "Faltam para fechar as contas" : "Você pode gastar por dia"),
    el("div", { class: `numero-grande ${l.falta > 0 ? "neg" : l.porDia > 0 ? "pos" : ""}`, textContent: brl(l.falta > 0 ? l.falta : l.porDia) }),
    el("p", { class: "sub", textContent: explicacao }),
    gastosSemCadastro ? el("p", { class: "sub" }, `${gastosSemCadastro} gasto(s) que parecem fixos não estão cadastrados, então o valor real pode ser menor. `,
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
