// Reserva em meses: por quanto tempo o dinheiro guardado paga o essencial.
import { api, brl, dataBR, el, toast, trocar } from "./util.js";

const nMeses = (n) => `${n.toLocaleString("pt-BR")} ${n > 0 && n < 2 ? "mês" : "meses"}`;

export function painelReserva() {
  const painel = el("section", { class: "painel" });
  let aberto = false;

  async function carregar() {
    const r = await api("/api/reserva");
    const extrato = (c) => `#/extrato/categoria=${c.id ?? "sem"}&conta=dia_a_dia&tipo=saida&periodo=personalizado&de=${r.de}&ate=${r.ate}`;
    const marco = r.proximoMarco;
    const pouco = r.mesesUsados > 0 && r.mesesUsados < 3;
    trocar(painel,
      el("h2", {}, "Sua reserva em meses"),
      r.meses == null
        ? el("p", { class: "sub", textContent: "Ainda não há gastos essenciais em meses completos para fazer a conta. Confira as categorias marcadas abaixo." })
        : [
            el("div", { class: `numero-grande ${r.meses >= 1 ? "pos" : ""}`, textContent: nMeses(r.meses) }),
            el("p", { class: "sub", textContent: `${brl(r.guardado)} guardados pagam ${nMeses(r.meses)} do essencial, que custa ${brl(r.essencialMes)} por mês.` }),
            marco ? el("p", {}, `Faltam ${brl(marco.falta)} para chegar a ${nMeses(marco.meses)}.`) : null,
          ],
      r.contas.length
        ? el("p", { class: "sub" }, `Conta guardada: ${r.contas.map((c) => `${c.nome} (${brl(c.saldo)})`).join(", ")}. `, el("a", { href: "#/contas", textContent: "Mudar" }))
        : el("p", { class: "sub" }, "Nenhuma conta está marcada como “Dinheiro guardado”. ", el("a", { href: "#/contas", textContent: "Marcar em Contas" })),
      r.semClassificar > 0 ? el("p", { class: "sub", textContent: `${brl(r.semClassificar)} por mês estão em Transferências ou sem categoria e ficaram de fora. Se houver algo essencial ali, como aluguel por Pix, mude a categoria.` }) : null,
      el("details", { open: aberto, ontoggle: (ev) => { aberto = ev.target.open; } },
        el("summary", { textContent: "O que é essencial para você" }),
        el("p", { class: "sub", textContent: `Média ${pouco ? `de ${r.mesesUsados} mês(es), porque o histórico ainda é curto,` : "dos meses completos"} de ${dataBR(r.de)} a ${dataBR(r.ate)}. Toque no valor para ver os lançamentos.` }),
        el("table", {}, el("tbody", {}, r.categorias.map((c) => el("tr", {},
          el("td", {}, c.id == null ? c.nome : el("label", { class: "check" },
            el("input", { type: "checkbox", checked: c.essencial, onchange: async (ev) => {
              try {
                await api(`/api/categorias/${c.id}/essencial`, { metodo: "PUT", corpo: { essencial: ev.target.checked } });
                await carregar();
              } catch (e) { toast(e.message); ev.target.checked = c.essencial; }
            } }), `${c.icone ?? ""} ${c.nome}`.trim())),
          el("td", { class: "valor" }, c.porMes > 0 ? el("a", { href: extrato(c), style: { color: "inherit" }, textContent: `${brl(c.porMes)}/mês` }) : "–")))))));
  }
  return { painel, carregar };
}
