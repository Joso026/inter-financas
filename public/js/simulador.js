// Simulador "posso comprar?": mostra o efeito de uma compra no limite por dia e no saldo dos próximos meses. Não grava nada.
import { api, brl, el, iso } from "./util.js";
import { mesCurto } from "./graficos.js";

export function painelSimulador({ ganhosVariaveis }) {
  const mesAtual = iso(new Date()).slice(0, 7);
  const valor = el("input", { type: "text", inputMode: "decimal", placeholder: "Ex.: 1.200,00", required: true });
  const parcelas = el("input", { type: "number", min: 1, max: 24, value: 1, required: true });
  const inicio = el("input", { type: "month", value: mesAtual, min: mesAtual, required: true });
  const botao = el("button", { class: "primario", type: "submit", textContent: "Simular" });
  const saida = el("div", { "aria-live": "polite" });

  const form = el("form", { class: "form-linha", onsubmit: async (ev) => {
    ev.preventDefault();
    botao.disabled = true;
    try {
      const q = new URLSearchParams({
        valor: lerValor(valor.value), parcelas: parcelas.value, inicio: inicio.value, ganhosVariaveis: ganhosVariaveis() ? "1" : "0",
      });
      saida.replaceChildren(...resultado(await api(`/api/simular?${q}`), mesAtual));
    } catch (e) {
      saida.replaceChildren(el("div", { class: "erro", textContent: e.message }));
    } finally {
      botao.disabled = false;
    }
  } },
    el("label", { class: "campo" }, "Valor total (R$)", valor),
    el("label", { class: "campo" }, "Parcelas", parcelas),
    el("label", { class: "campo" }, "Primeira parcela", inicio),
    botao);

  return el("section", { class: "painel" },
    el("h2", {}, "Posso comprar?"),
    el("p", { class: "sub", style: { marginTop: 0 }, textContent: "Veja o efeito de uma compra antes de fazer. Nada é gravado." }),
    form, saida);
}

/** "1.200,50", "1200,50", "1200.50" e "1.200" (milhar) viram número. */
export function lerValor(t) {
  const s = t.replace(/[R$\s]/g, "");
  if (s.includes(",")) return s.replace(/\./g, "").replace(",", ".");
  return /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s;
}

function veredito(s) {
  if (s.negativoCom && !s.negativoSem) return ["atrasado", "✕ Não cabe", `O saldo ficaria negativo em ${mesCurto(s.negativoCom)}.`];
  if (s.negativoSem) return ["atrasado", "✕ Não cabe", `Mesmo sem a compra, o saldo previsto já fica negativo em ${mesCurto(s.negativoSem)}.`];
  if (s.limiteDepois.falta > 0) return ["atrasado", "✕ Não cabe agora", `Faltariam ${brl(s.limiteDepois.falta)} para as contas já previstas deste mês.`];
  const queda = s.limiteAntes.porDia > 0 ? 1 - s.limiteDepois.porDia / s.limiteAntes.porDia : 0;
  if (queda > 0.5) return ["aguarda", "! Cabe, mas aperta", "O limite por dia cai mais da metade até o período mais apertado deste mês."];
  return ["ok", "✓ Cabe", "O saldo previsto continua positivo em todos os meses simulados."];
}

const limiteTxt = (l) => (l.falta > 0 ? `faltam ${brl(l.falta)}` : brl(l.porDia));

function resultado(s, mesAtual) {
  const [classe, rotulo, texto] = veredito(s);
  const agora = s.inicio.slice(0, 7) === mesAtual;
  return [
    el("p", {}, el("span", { class: `status ${classe}`, textContent: rotulo }), " ", texto),
    el("p", { class: "sub", textContent: [
      s.parcelas > 1 ? `${s.parcelas} parcelas de ${brl(s.parcela)}.` : "",
      agora ? `Limite por dia sem a compra: ${limiteTxt(s.limiteAntes)}. Com a compra: ${limiteTxt(s.limiteDepois)}.`
        : `O limite por dia deste mês não muda (${limiteTxt(s.limiteAntes)}).`,
      s.foraDoPeriodo > 0 ? `${brl(s.foraDoPeriodo)} em parcelas ficam depois do último mês mostrado.` : "",
    ].filter(Boolean).join(" ") }),
    el("div", { style: { overflowX: "auto" } }, el("table", {},
      el("thead", {}, el("tr", {}, ["Fim de", "Parcela", "Saldo sem a compra", "Saldo com a compra"].map((h, i) => el("th", { class: i ? "valor" : "", textContent: h })))),
      el("tbody", {}, s.linhas.map((l) => el("tr", {},
        el("td", { textContent: mesCurto(l.competencia) }),
        el("td", { class: "valor", textContent: l.parcela ? brl(l.parcela) : "–" }),
        el("td", { class: `valor ${l.sem < 0 ? "neg" : ""}`, textContent: brl(l.sem) }),
        el("td", { class: `valor ${l.com < 0 ? "neg" : ""}`, textContent: brl(l.com) })))))),
  ];
}
