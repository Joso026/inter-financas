// Extrato com filtros, troca de categoria por clique e exportação CSV.
import { api, brl, chipCategoria, dataBR, el, iso, opcoesCategorias, sugerirPadrao, toast, trocar } from "../util.js";
import { abrirDialogoRegra } from "../dialogo-regra.js";

const PAGINA = 100;

const PERIODOS = [
  ["mes", "Este mês"],
  ["mes_passado", "Mês passado"],
  ["30", "30 dias"],
  ["90", "90 dias"],
  ["365", "12 meses"],
  ["tudo", "Tudo"],
];

function intervalo(periodo) {
  const hoje = new Date();
  if (periodo === "mes") return { de: iso(new Date(hoje.getFullYear(), hoje.getMonth(), 1)), ate: "" };
  if (periodo === "mes_passado") {
    return { de: iso(new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1)), ate: iso(new Date(hoje.getFullYear(), hoje.getMonth(), 0)) };
  }
  if (periodo === "tudo") return { de: "", ate: "" };
  const d = new Date(hoje);
  d.setDate(d.getDate() - Number(periodo));
  return { de: iso(d), ate: "" };
}

export async function telaExtrato(raiz, params) {
  const [categorias, contas] = await Promise.all([api("/api/categorias"), api("/api/contas")]);
  // Os filtros ficam no endereço (#/extrato/...): voltar, recarregar ou salvar o link mantém a busca.
  const periodoInicial = params.get("periodo") ?? (params.get("categoria") || params.get("conta") ? "90" : "mes");
  const p = (k) => params.get(k) ?? "";
  const f = {
    q: p("q"), conta: p("conta"), categoria: p("categoria"), tipo: p("tipo"), classe: p("classe"), min: p("min"), max: p("max"),
    periodo: periodoInicial,
    ...(periodoInicial === "personalizado" ? { de: p("de"), ate: p("ate") } : intervalo(periodoInicial)),
  };
  let offset = 0;

  // ── Controles ──
  const busca = el("input", { type: "search", placeholder: "Buscar na descrição…", value: f.q });
  const selConta = el("select", {}, el("option", { value: "", textContent: "Todas as contas" }),
    contas.some((c) => c.papel !== "dia_a_dia") || f.conta === "dia_a_dia"
      ? el("option", { value: "dia_a_dia", textContent: "Contas do dia a dia", selected: f.conta === "dia_a_dia" }) : null,
    contas.map((c) => el("option", { value: c.id, textContent: c.nome, selected: c.id === f.conta })));
  const selCat = el("select", {}, el("option", { value: "", textContent: "Todas as categorias" }),
    el("option", { value: "sem", textContent: "— Sem categoria —", selected: f.categoria === "sem" }),
    opcoesCategorias(categorias, f.categoria));
  const selTipo = el("select", {},
    el("option", { value: "", textContent: "Entradas e saídas" }),
    el("option", { value: "saida", textContent: "Só saídas", selected: f.tipo === "saida" }),
    el("option", { value: "entrada", textContent: "Só entradas", selected: f.tipo === "entrada" }));
  const selClasse = el("select", {},
    [["", "Todos os lançamentos"], ["fixos", "Só fixos"], ["nao_fixos", "Sem os fixos"], ["totais", "Só o que entra nos totais"], ["parcelados", "Parcelados"], ["manual", "Categoria alterada à mão"]]
      .map(([v, t]) => el("option", { value: v, textContent: t, selected: f.classe === v })));
  const btnLimpar = el("button", { type: "button", class: "discreto", textContent: "Limpar filtros", onclick: () => {
    const alvo = "#/extrato/periodo=mes";
    if (location.hash === alvo) window.dispatchEvent(new HashChangeEvent("hashchange"));
    else location.hash = alvo;
  } });
  const inDe = el("input", { type: "date", value: f.de });
  const inAte = el("input", { type: "date", value: f.ate });
  const inMin = el("input", { type: "number", min: "0", step: "0.01", placeholder: "mín.", value: f.min });
  const inMax = el("input", { type: "number", min: "0", step: "0.01", placeholder: "máx.", value: f.max });
  const atalhos = el("div", { class: "atalhos" });
  const btnCsv = el("a", { class: "botao", textContent: "⬇ Exportar CSV", title: "Exporta o extrato com os filtros atuais" });

  const totais = el("div", { class: "totais" });
  const tbody = el("tbody");
  const maisBox = el("div", { style: { textAlign: "center", marginTop: "12px" } });

  function renderAtalhos() {
    trocar(atalhos, ...PERIODOS.map(([k, rotulo]) =>
      el("button", { type: "button", class: f.periodo === k ? "ativo" : "", textContent: rotulo, onclick: () => {
        Object.assign(f, { periodo: k, ...intervalo(k) });
        inDe.value = f.de;
        inAte.value = f.ate;
        renderAtalhos();
        recarregar();
      } })));
  }

  function query(extra = {}) {
    const p = new URLSearchParams();
    for (const k of ["q", "conta", "categoria", "tipo", "classe", "min", "max", "de", "ate"]) if (f[k]) p.set(k, f[k]);
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    return p.toString();
  }

  let timerBusca;
  busca.addEventListener("input", () => { clearTimeout(timerBusca); timerBusca = setTimeout(() => { f.q = busca.value.trim(); recarregar(); }, 300); });
  selConta.addEventListener("change", () => { f.conta = selConta.value; recarregar(); });
  selCat.addEventListener("change", () => { f.categoria = selCat.value; recarregar(); });
  selTipo.addEventListener("change", () => { f.tipo = selTipo.value; recarregar(); });
  selClasse.addEventListener("change", () => { f.classe = selClasse.value; recarregar(); });
  for (const [input, campo] of [[inDe, "de"], [inAte, "ate"]]) {
    input.addEventListener("change", () => { f[campo] = input.value; f.periodo = "personalizado"; renderAtalhos(); recarregar(); });
  }
  for (const [input, campo] of [[inMin, "min"], [inMax, "max"]]) {
    input.addEventListener("change", () => { f[campo] = input.value; recarregar(); });
  }

  // ── Linhas ──
  function linha(t) {
    const tr = el("tr");
    const celulaCat = el("td");
    const pintarChip = () => trocar(celulaCat, chipCategoria(t, editar));

    function editar() {
      const sel = el("select", {},
        el("option", { value: "", textContent: "↺ Automática" }),
        opcoesCategorias(categorias, t.categoria_manual ? t.categoria_id : ""));
      if (t.categoria_manual) sel.value = String(t.categoria_id);
      const cancelar = () => pintarChip();
      sel.addEventListener("blur", cancelar);
      sel.addEventListener("keydown", (e) => e.key === "Escape" && cancelar());
      sel.addEventListener("change", async () => {
        sel.removeEventListener("blur", cancelar);
        try {
          const novo = await api(`/api/transacoes/${encodeURIComponent(t.id)}`, {
            metodo: "PATCH", corpo: { categoria_id: sel.value ? Number(sel.value) : null },
          });
          Object.assign(t, novo);
          pintarChip();
          if (sel.value) {
            const padrao = sugerirPadrao(t.descricao);
            toast(`Categoria alterada para ${t.categoria_nome}.`, {
              rotulo: "Criar regra",
              fn: async () => {
                const regra = await abrirDialogoRegra({ regra: { padrao, modo: "contem", categoria_id: t.categoria_id }, categorias, contas });
                if (regra?.recategorizadas) recarregar();
              },
            });
          }
        } catch (e) {
          toast(e.message);
          pintarChip();
        }
      });
      trocar(celulaCat, sel);
      sel.focus();
    }

    pintarChip();
    const parcela = t.parcelas_total ? ` · parcela ${t.parcela_atual}/${t.parcelas_total}` : "";
    tr.append(
      el("td", { textContent: dataBR(t.data), style: { whiteSpace: "nowrap" } }),
      el("td", {}, t.descricao, el("div", { class: "sub", textContent: `${t.conta_nome}${parcela}` })),
      celulaCat,
      el("td", { class: "valor " + (t.valor < 0 ? "neg" : "pos"), textContent: brl(t.valor) }));
    return tr;
  }

  async function carregar() {
    const r = await api(`/api/transacoes?${query({ limite: PAGINA, offset })}`);
    if (offset === 0) {
      tbody.replaceChildren();
      trocar(totais,
        el("span", {}, "Saídas ", el("b", { class: "neg", textContent: brl(r.saidas) })),
        el("span", {}, "Entradas ", el("b", { class: "pos", textContent: brl(r.entradas) })),
        el("span", {}, "Resultado ", el("b", { class: r.entradas - r.saidas >= 0 ? "pos" : "neg", textContent: brl(r.entradas - r.saidas) })),
        el("span", {}, "Lançamentos ", el("b", { textContent: String(r.total) })));
    }
    if (!r.total) tbody.append(el("tr", {}, el("td", { colSpan: 4, class: "vazio", textContent: "Nenhum lançamento com esses filtros." })));
    r.itens.forEach((t) => tbody.append(linha(t)));
    offset += r.itens.length;
    trocar(maisBox, offset < r.total
      ? el("button", { textContent: `Carregar mais (${r.total - offset} restantes)`, onclick: carregar })
      : "");
    btnCsv.href = `/api/transacoes.csv?${query()}`;
  }

  function recarregar() {
    offset = 0;
    // Atualiza o endereço sem recarregar a tela (replaceState não dispara hashchange).
    history.replaceState(null, "", `#/extrato/${query({ periodo: f.periodo })}`);
    carregar().catch((e) => toast(e.message));
  }

  renderAtalhos();
  raiz.append(
    el("section", { class: "painel" },
      el("div", { class: "filtros" },
        el("label", { class: "campo busca" }, "Busca", busca),
        el("label", { class: "campo" }, "Conta", selConta),
        el("label", { class: "campo" }, "Categoria", selCat),
        el("label", { class: "campo" }, "Tipo", selTipo),
        el("label", { class: "campo" }, "Lançamentos", selClasse),
        el("label", { class: "campo" }, "De", inDe),
        el("label", { class: "campo" }, "Até", inAte),
        el("label", { class: "campo" }, "Valor (R$)", el("div", { style: { display: "flex", gap: "6px" } }, inMin, inMax))),
      el("div", { style: { display: "flex", justifyContent: "space-between", gap: "12px", marginTop: "12px", flexWrap: "wrap", alignItems: "center" } },
        atalhos, el("div", { style: { display: "flex", gap: "8px" } }, btnLimpar, btnCsv))),
    el("section", { class: "painel" },
      totais,
      el("table", { style: { marginTop: "10px" } },
        el("thead", {}, el("tr", {},
          el("th", { textContent: "Data" }), el("th", { textContent: "Descrição" }),
          el("th", { textContent: "Categoria" }), el("th", { class: "valor", textContent: "Valor" }))),
        tbody),
      maisBox));
  await carregar();
}
