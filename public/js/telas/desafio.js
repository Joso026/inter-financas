// Desafio dos depósitos: valores sem data marcada, meta mensal e análise do que já foi guardado e do que falta.
import { api, brl, dataBR, el, toast } from "../util.js";

const FAIXA = 35; // quantos depósitos em cada bloco da lista
const FILTROS = { todos: "Todos", fazer: "A fazer", feitos: "Feitos" };
const MESES_SUGESTAO = 12;

const nomeMes = (iso) => {
  const s = new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const quando = (c) => !c.mes ? "daqui a mais de 50 anos" : c.meses === 0 ? "ainda este mês" : `em ${nomeMes(c.mes).toLowerCase()}`;

export async function telaDesafio(raiz) {
  let filtro = localStorage.getItem("desafio.filtro");
  if (!FILTROS[filtro]) filtro = "todos";
  const abertos = new Set(); // blocos abertos, mantidos ao redesenhar
  const cartoes = el("div", { class: "grade" });
  const pAnalise = el("section", { class: "painel" });
  const pLista = el("section", { class: "painel" });
  raiz.append(cartoes, pAnalise, pLista);

  async function carregar(primeira = false) {
    const r = await api("/api/desafio");
    if (primeira) abertos.add(Math.floor(((r.proximo?.numero ?? 1) - 1) / FAIXA));
    desenharCartoes(r);
    desenharAnalise(r);
    desenharLista(r);
  }

  function desenharCartoes(r) {
    const p = r.proximo;
    const m = r.meta;
    const cartao = (rotulo, numero, extra, classe = "") => el("div", { class: "cartao" },
      el("div", { class: "rotulo", textContent: rotulo }),
      el("div", { class: `numero ${classe}`, textContent: numero }),
      el("div", { class: "extra", textContent: extra }));
    const proximo = cartao("Menor valor em aberto", p ? brl(p.valor) : "Concluído ✓", p ? "ou escolha qualquer outro na lista" : "Todos os depósitos foram feitos");
    if (p) proximo.append(el("button", { class: "primario", style: { marginTop: "10px" }, textContent: "✓ Marcar como feito", onclick: (ev) => marcar(p, true, ev.currentTarget) }));
    cartoes.replaceChildren(
      proximo,
      cartao("Já guardado", brl(r.guardado), `${r.feitos} de ${r.depositos.length} depósitos`, "pos"),
      cartao("Falta guardar", brl(r.falta), `${r.depositos.length - r.feitos} depósitos · total ${brl(r.total)}`),
      cartao(`Guardado em ${nomeMes(m.mes).toLowerCase()}`, brl(m.guardadoNoMes),
        !m.valor ? "sem meta mensal" : m.faltaNoMes > 0 ? `meta ${brl(m.valor)} · faltam ${brl(m.faltaNoMes)}` : `✓ meta de ${brl(m.valor)} batida`,
        m.valor && m.faltaNoMes === 0 ? "pos" : ""));
  }

  function desenharAnalise(r) {
    const m = r.meta;
    const campo = el("input", { type: "number", min: "1", step: "0.01", value: m.valor ?? "", placeholder: "R$ por mês", style: { width: "130px" } });
    const sugestao = Math.ceil(r.falta / MESES_SUGESTAO / 10) * 10;
    const salvar = async (valor) => {
      try {
        await api("/api/desafio/meta", { metodo: "PUT", corpo: { valor } });
        await carregar();
        toast(valor ? `Meta mensal: ${brl(valor)}.` : "Meta mensal removida.");
      } catch (e) {
        toast(e.message);
      }
    };
    const pctMes = m.valor ? Math.min(100, Math.round((m.guardadoNoMes / m.valor) * 100)) : 0;

    const frases = [];
    if (r.falta === 0) frases.push("Desafio concluído. Parabéns!");
    else {
      if (m.conclusao) frases.push(`Guardando a meta de ${brl(m.valor)} por mês, você termina ${quando(m.conclusao)}.`);
      if (r.ritmo.media != null) {
        frases.push(r.ritmo.conclusao
          ? `Seu ritmo até aqui é de ${brl(r.ritmo.media)} por mês (média de ${r.ritmo.meses} ${r.ritmo.meses === 1 ? "mês completo" : "meses completos"}). Assim, termina ${quando(r.ritmo.conclusao)}.`
          : "Nenhum depósito nos meses completos até aqui.");
        if (m.valor && r.ritmo.media < m.valor) frases.push(`O ritmo está ${brl(m.valor - r.ritmo.media)} por mês abaixo da meta.`);
      } else frases.push("O seu ritmo aparece aqui depois do primeiro mês completo de depósitos.");
    }

    pAnalise.replaceChildren(
      el("h2", {}, "Meta mensal e análise"),
      el("form", { class: "filtros", onsubmit: (ev) => { ev.preventDefault(); salvar(campo.value ? Number(campo.value) : null); } },
        el("label", { class: "campo" }, "Quero guardar por mês", campo),
        el("button", { type: "submit", class: "primario", textContent: "Salvar meta" }),
        m.valor ? el("button", { type: "button", textContent: "Tirar meta", onclick: () => salvar(null) }) : null,
        !m.valor && r.falta > 0 ? el("button", { type: "button", textContent: `Terminar em ${MESES_SUGESTAO} meses: ${brl(sugestao)}/mês`, onclick: () => salvar(sugestao) }) : null),
      m.valor ? el("div", { style: { marginTop: "16px" } },
        el("div", { class: "orc-topo" }, el("b", { textContent: `Meta de ${nomeMes(m.mes).toLowerCase()}` }),
          el("span", { class: `status ${m.faltaNoMes > 0 ? "aguarda" : "ok"}`, textContent: m.faltaNoMes > 0 ? `faltam ${brl(m.faltaNoMes)}` : "✓ Meta batida" })),
        barra(pctMes, "Meta do mês"),
        el("div", { class: "orc-rodape" }, el("span", { textContent: `${brl(m.guardadoNoMes)} de ${brl(m.valor)} (${pctMes}%)` }),
          el("span", { class: "sub", textContent: `${m.depositosNoMes} depósito(s) no mês` }))) : null,
      el("div", { style: { marginTop: "16px" } },
        el("div", { class: "orc-topo" }, el("b", { textContent: "Desafio inteiro" })),
        barra(r.pct, "Progresso do desafio"),
        el("div", { class: "orc-rodape" }, el("span", { textContent: `${brl(r.guardado)} depositados (${r.pct.toLocaleString("pt-BR")}%)` }),
          el("span", { textContent: `faltam ${brl(r.falta)}` }))),
      el("ul", { style: { margin: "16px 0 0", paddingLeft: "18px", display: "grid", gap: "4px" } }, frases.map((t) => el("li", { textContent: t }))),
      r.feitos ? historico(r) : null);
  }

  /** Tabela do guardado por mês, comparado com a meta atual. */
  function historico(r) {
    const meta = r.meta.valor;
    return el("table", { style: { marginTop: "16px" } },
      el("thead", {}, el("tr", {}, el("th", { textContent: "Mês" }), el("th", { class: "valor", textContent: "Depósitos" }), el("th", { class: "valor", textContent: "Guardado" }),
        meta ? el("th", { class: "valor", textContent: "Em relação à meta" }) : null)),
      el("tbody", {}, [...r.historico].reverse().map((h) => el("tr", {},
        el("td", { textContent: nomeMes(h.mes) + (h.mes === r.meta.mes ? " (até agora)" : "") }),
        el("td", { class: "valor", textContent: String(h.qtd) }),
        el("td", { class: "valor", textContent: brl(h.total) }),
        meta ? el("td", { class: `valor ${h.total >= meta ? "pos" : ""}`, textContent: h.total >= meta ? `✓ ${brl(h.total - meta)} acima` : `${h.mes === r.meta.mes ? "faltam" : "faltaram"} ${brl(meta - h.total)}` }) : null))));
  }

  function desenharLista(r) {
    const blocos = [];
    for (let i = 0; i < r.depositos.length; i += FAIXA) blocos.push(r.depositos.slice(i, i + FAIXA));
    const passa = (d) => filtro === "todos" || (filtro === "feitos") === Boolean(d.feito_em);
    const qtd = { todos: r.depositos.length, fazer: r.depositos.length - r.feitos, feitos: r.feitos };
    const visiveis = blocos.map((lista, i) => blocoFaixa(i, lista, lista.filter(passa))).filter(Boolean);
    pLista.replaceChildren(
      el("h2", {}, r.nome, el("span", { class: "sub", textContent: "Sem data e em qualquer ordem. Marque depois de guardar o dinheiro." })),
      el("div", { class: "atalhos", style: { marginBottom: "12px" } }, Object.entries(FILTROS).map(([id, nome]) => el("button", {
        class: filtro === id ? "ativo" : "", "aria-pressed": String(filtro === id), textContent: `${nome} (${qtd[id]})`,
        onclick: () => { filtro = id; localStorage.setItem("desafio.filtro", id); desenharLista(r); },
      }))),
      ...(visiveis.length ? visiveis : [el("div", { class: "vazio", textContent: filtro === "feitos" ? "Nenhum depósito feito ainda." : "Nenhum depósito em aberto." })]));
  }

  function blocoFaixa(i, lista, mostrar) {
    if (!mostrar.length) return null;
    const total = lista.reduce((s, d) => s + d.valor, 0);
    const feitos = lista.filter((d) => d.feito_em);
    const guardado = feitos.reduce((s, d) => s + d.valor, 0);
    const bloco = el("details", { class: "fechamento", open: abertos.has(i) },
      el("summary", {},
        el("b", { textContent: `${brl(lista[0].valor)} a ${brl(lista.at(-1).valor)}` }),
        el("span", { class: "sub", textContent: ` · ${feitos.length} de ${lista.length} feitos · guardado ${brl(guardado)} · ` }),
        guardado === total ? el("span", { class: "pos", textContent: "✓ completo" }) : el("span", { class: "sub", textContent: `falta ${brl(total - guardado)}` })),
      el("div", { class: "desafio-grade" }, mostrar.map(casa)));
    bloco.addEventListener("toggle", () => (bloco.open ? abertos.add(i) : abertos.delete(i)));
    return bloco;
  }

  function casa(d) {
    const caixa = el("input", { type: "checkbox", checked: Boolean(d.feito_em), onchange: () => marcar(d, caixa.checked, caixa) });
    return el("label", { class: `desafio-casa${d.feito_em ? " feito" : ""}`, title: d.feito_em ? `Marcado em ${dataBR(d.feito_em)}` : "" }, caixa,
      el("span", {},
        el("b", { textContent: brl(d.valor) }),
        el("span", { class: "sub situacao", textContent: d.feito_em ? "✓ feito" : "a fazer" })));
  }

  async function marcar(d, feito, controle) {
    controle.disabled = true;
    try {
      await api(`/api/desafio/depositos/${d.id}`, { metodo: "PUT", corpo: { feito } });
      await carregar();
      // Desfazer só ao marcar: desmarcar e remarcar trocaria o dia do depósito para hoje.
      toast(`Depósito de ${brl(d.valor)} ${feito ? "marcado como feito" : "desmarcado"}.`, feito ? { rotulo: "Desfazer", fn: () => marcar(d, false, {}) } : undefined);
    } catch (e) {
      controle.disabled = false;
      if (controle.type === "checkbox") controle.checked = !feito;
      toast(e.message);
    }
  }

  await carregar(true);
}

function barra(pct, rotulo) {
  return el("div", { class: "orc-trilho", role: "progressbar", "aria-label": rotulo, "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(pct) },
    pct > 0 ? el("div", { class: "meta-preenchido", style: { width: `${pct}%` } }) : null);
}
