// Desafio dos depósitos: progresso, próximo depósito e a lista por mês para marcar o que já foi guardado.
import { api, brl, dataBR, el, toast } from "../util.js";

const data = (iso) => new Date(`${iso}T12:00:00`);
const nomeMes = (mes) => {
  const s = data(`${mes}-01`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const diaSemana = (iso) => data(iso).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");

export async function telaDesafio(raiz) {
  const abertos = new Set(); // meses abertos, mantidos ao redesenhar
  const resumo = el("div", { class: "grade" });
  const painel = el("section", { class: "painel" });
  raiz.append(resumo, painel);

  async function carregar(primeira = false) {
    const r = await api("/api/desafio");
    const meses = agrupar(r.depositos);
    if (primeira) {
      const atual = r.hoje.slice(0, 7);
      abertos.add(meses.has(atual) ? atual : (r.proximo?.data ?? r.depositos[0].data).slice(0, 7));
    }
    desenharResumo(r);
    painel.replaceChildren(
      el("h2", {}, r.nome, el("span", { class: "sub", textContent: "Controle manual: marque depois de guardar o dinheiro." })),
      el("div", { class: "orc-trilho", role: "progressbar", "aria-label": "Progresso do desafio", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(r.pct) },
        r.guardado ? el("div", { class: "meta-preenchido", style: { width: `${r.pct}%` } }) : null),
      el("div", { class: "orc-rodape", style: { marginBottom: "14px" } },
        el("span", { textContent: `${brl(r.guardado)} de ${brl(r.total)} (${r.pct.toLocaleString("pt-BR")}%)` }),
        el("span", { class: "sub", textContent: `${r.feitos} de ${r.depositos.length} depósitos` })),
      ...[...meses].map(([mes, lista]) => blocoMes(mes, lista, r.hoje)));
  }

  function desenharResumo(r) {
    const p = r.proximo;
    const cartao = (rotulo, numero, extra, classe = "") => el("div", { class: "cartao" },
      el("div", { class: "rotulo", textContent: rotulo }),
      el("div", { class: `numero ${classe}`, textContent: numero }),
      extra ? el("div", { class: "extra", textContent: extra }) : null);
    const proximo = cartao("Próximo depósito", p ? brl(p.valor) : "Concluído ✓",
      p ? `nº ${p.numero} · ${p.data === r.hoje ? "hoje" : `${diaSemana(p.data)}, ${dataBR(p.data)}`}` : "Todos os depósitos foram feitos");
    if (p) proximo.append(el("button", { class: "primario", style: { marginTop: "10px" }, textContent: "✓ Marcar como feito", onclick: (ev) => marcar(p, true, ev.currentTarget) }));
    resumo.replaceChildren(
      proximo,
      cartao("Já guardado", brl(r.guardado), `${r.feitos} depósito(s)`, "pos"),
      cartao("Falta guardar", brl(r.falta), `de ${brl(r.total)}`),
      cartao("Atrasados", String(r.atrasados), r.atrasados ? `⚠ ${brl(r.valorAtrasado)} para ficar em dia` : "✓ Em dia", r.atrasados ? "neg" : ""));
  }

  function blocoMes(mes, lista, hoje) {
    const total = lista.reduce((s, d) => s + d.valor, 0);
    const guardado = lista.reduce((s, d) => s + (d.feito_em ? d.valor : 0), 0);
    const bloco = el("details", { class: "fechamento", open: abertos.has(mes) },
      el("summary", {},
        el("b", { textContent: nomeMes(mes) }),
        el("span", { class: "sub", textContent: ` · ${lista.length} depósitos · total ${brl(total)} · guardado ${brl(guardado)} · ` }),
        guardado === total ? el("span", { class: "pos", textContent: "✓ completo" }) : el("span", { class: "sub", textContent: `falta ${brl(total - guardado)}` })),
      el("div", { class: "desafio-grade" }, lista.map((d) => casa(d, hoje))));
    bloco.addEventListener("toggle", () => (bloco.open ? abertos.add(mes) : abertos.delete(mes)));
    return bloco;
  }

  function casa(d, hoje) {
    const atrasado = !d.feito_em && d.data < hoje;
    const situacao = d.feito_em ? `✓ feito em ${dataBR(d.feito_em)}` : atrasado ? "⚠ atrasado" : d.data === hoje ? "hoje" : "a fazer";
    const caixa = el("input", { type: "checkbox", checked: Boolean(d.feito_em), onchange: () => marcar(d, caixa.checked, caixa) });
    return el("label", { class: `desafio-casa${d.feito_em ? " feito" : atrasado ? " atrasado" : d.data === hoje ? " hoje" : ""}` },
      caixa,
      el("span", {},
        el("b", { textContent: brl(d.valor) }),
        el("span", { class: "sub", textContent: `${diaSemana(d.data)}, ${dataBR(d.data).slice(0, 5)}` }),
        el("span", { class: "sub situacao", textContent: situacao })));
  }

  async function marcar(d, feito, controle) {
    controle.disabled = true;
    try {
      await api(`/api/desafio/depositos/${d.id}`, { metodo: "PUT", corpo: { feito } });
      await carregar();
      toast(`Depósito nº ${d.numero} (${brl(d.valor)}) ${feito ? "marcado como feito" : "desmarcado"}.`, { rotulo: "Desfazer", fn: () => marcar(d, !feito, {}) });
    } catch (e) {
      controle.disabled = false;
      if (controle.type === "checkbox") controle.checked = !feito;
      toast(e.message);
    }
  }

  await carregar(true);
}

function agrupar(lista) {
  const m = new Map();
  for (const d of lista) {
    const mes = d.data.slice(0, 7);
    if (!m.has(mes)) m.set(mes, []);
    m.get(mes).push(d);
  }
  return m;
}
