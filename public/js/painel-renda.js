// Salário nivelado: quanto considerar como renda do mês, mesmo quando o ganho varia.
import { api, brl, el, trocar } from "./util.js";

const mesCurto = (c) => new Date(`${c}T12:00:00`).toLocaleDateString("pt-BR", { month: "short", year: "2-digit" }).replace(". de ", "/").replace(" de ", "/");
const fimMes = (c) => { const [a, m] = c.split("-").map(Number); return `${c.slice(0, 8)}${new Date(a, m, 0).getDate()}`; };

export function painelRenda() {
  const painel = el("section", { class: "painel" });

  async function carregar() {
    const r = await api("/api/renda");
    const n = r.nivel;
    const titulo = el("h2", {}, "Salário nivelado");
    if (!n) {
      return trocar(painel, titulo, el("p", { class: "sub", textContent: `Para sugerir uma renda segura, preciso de pelo menos ${r.minimo} meses completos de extrato. Até agora há ${r.mesesCompletos}.` }));
    }
    const a = r.atual;
    trocar(painel, titulo,
      el("div", { class: "numero-grande", textContent: brl(n.segura) }),
      el("p", { class: "sub", textContent: `É a renda segura por mês: a média dos seus 3 meses mais fracos. Sua média geral é ${brl(n.rendaMedia)}.` }),
      el("p", {}, el("b", { textContent: "Neste mês: " }), a.separar > 0
        ? `entraram ${brl(a.entrou)}. Passou ${brl(a.separar)} da renda segura: com as contas do mês cobertas, separe esse valor para os meses fracos.`
        : `entraram ${brl(a.entrou)}. Faltam ${brl(a.faltaParaSegura)} para chegar à renda segura; só separe o que passar dela.`),
      n.passaDaSegura > 0
        ? el("p", { class: "neg", textContent: `Nos últimos 3 meses você gastou em média ${brl(n.gastoMedio)} por mês, ${brl(n.passaDaSegura)} acima da renda segura. Nos meses fracos vai faltar dinheiro enquanto essa diferença não cair.` })
        : el("p", { class: "sub", textContent: `Seu gasto médio dos últimos 3 meses (${brl(n.gastoMedio)}) cabe na renda segura.` }),
      n.colchao > 0 ? el("p", { class: "sub", textContent: `Para nenhum mês do histórico faltar, você precisaria começar com ${brl(n.colchao)} separados.` }) : null,
      r.temDivida ? el("p", { class: "sub", textContent: "Você tem dívida em aberto. Antes de separar tudo, compare no plano de dívidas quanto os juros diminuem se parte desse valor for para elas." }) : null,
      el("details", {},
        el("summary", { textContent: "Ver mês a mês" }),
        el("div", { style: { overflowX: "auto" } }, el("table", {},
          el("thead", {}, el("tr", {}, el("th", { textContent: "Mês" }), el("th", { class: "valor", textContent: "Entrou" }), el("th", { class: "valor", textContent: "Separar ou usar" }))),
          el("tbody", {}, [...n.linhas].reverse().map((l) => el("tr", {},
            el("td", {}, mesCurto(l.competencia), l.fraco ? el("div", { class: "sub", textContent: "mês fraco" }) : null),
            el("td", { class: "valor" }, el("a", { style: { color: "inherit" }, href: `#/extrato/conta=dia_a_dia&tipo=entrada&periodo=personalizado&de=${l.competencia}&ate=${fimMes(l.competencia)}`, textContent: brl(l.entradas) })),
            el("td", { class: "valor", textContent: l.diferenca > 0 ? `separar ${brl(l.diferenca)}` : l.diferenca < 0 ? `usar ${brl(-l.diferenca)}` : "–" })))))),
        el("p", { class: "sub", textContent: "Estornos, Pix devolvidos, empréstimo recebido e transferência entre suas contas não contam como renda. Se um empréstimo entrou por Pix, mude a categoria dele para “Empréstimos”. Por isso o extrato do mês pode somar mais do que o valor daqui." })));
  }
  return { painel, carregar };
}
