// Categorias (CRUD), regras de categorização e mapeamento das categorias Pluggy.
import { api, el, opcoesCategorias, toast } from "../util.js";
import { abrirDialogoRegra } from "../dialogo-regra.js";

const TIPOS = { gasto: "Gasto", ganho: "Ganho", ambos: "Ambos" };
const MODOS = { contem: "contém", comeca: "começa com", regex: "regex" };

export async function telaCategorias(raiz) {
  let [categorias, regras, pluggy, contas] = await Promise.all([
    api("/api/categorias"), api("/api/regras"), api("/api/categorias-pluggy"), api("/api/contas"),
  ]);

  const painelCats = el("section", { class: "painel" });
  const painelRegras = el("section", { class: "painel" });
  const painelPluggy = el("section", { class: "painel" });

  async function recarregar() {
    [categorias, regras, pluggy] = await Promise.all([api("/api/categorias"), api("/api/regras"), api("/api/categorias-pluggy")]);
    render();
  }

  // Busca: filtra regras, categorias e categorias da Pluggy ao mesmo tempo (sem acento, sem maiúsculas).
  const normalizar = (t) => (t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  let termo = "";
  const busca = el("input", { type: "search", placeholder: "Buscar categoria, regra ou categoria da Pluggy…", style: { width: "100%" } });
  busca.addEventListener("input", () => { termo = normalizar(busca.value.trim()); render(); });
  const casa = (...textos) => !termo || textos.some((t) => normalizar(t).includes(termo));

  function render() {
    const regrasV = regras.filter((r) => casa(r.padrao, r.categoria_nome, r.conta_nome));
    const categoriasV = categorias.filter((c) => casa(c.nome));
    const pluggyV = pluggy.filter((p) => casa(p.nome, categorias.find((c) => c.id === p.categoria_id)?.nome));
    // ── Regras ──
    painelRegras.replaceChildren(
      el("h2", {}, "Regras de categorização",
        el("div", { style: { display: "flex", gap: "8px" } },
          el("button", { textContent: "Reaplicar todas", title: "Recalcula a categoria de todas as transações não editadas à mão", onclick: async () => {
            const r = await api("/api/recategorizar", { metodo: "POST" });
            toast(`${r.recategorizadas} transação(ões) recategorizada(s).`);
            recarregar();
          } }),
          el("button", { class: "primario", textContent: "+ Nova regra", onclick: async () => {
            if (await abrirDialogoRegra({ categorias, contas })) recarregar();
          } }))),
      el("p", { class: "sub", style: { marginTop: 0 }, textContent:
        "As regras têm prioridade sobre a categoria enviada pela Pluggy. Transações que você categorizou manualmente nunca são alteradas." }),
      regrasV.length
        ? el("table", {},
            el("thead", {}, el("tr", {}, ["Condição", "Categoria", "Filtros", "Prior.", "Ativa", ""].map((h) => el("th", { textContent: h })))),
            el("tbody", {}, regrasV.map((r) => el("tr", {},
              el("td", {}, el("span", { class: "sub", textContent: MODOS[r.modo] + " " }), el("b", { textContent: r.padrao })),
              el("td", {}, el("span", { class: "chip" }, el("span", { class: "ponto", style: { background: r.categoria_cor } }), `${r.categoria_icone ?? ""} ${r.categoria_nome}`)),
              el("td", { class: "sub", textContent: [
                r.conta_nome,
                r.valor_min != null ? `≥ R$ ${r.valor_min}` : null,
                r.valor_max != null ? `≤ R$ ${r.valor_max}` : null,
              ].filter(Boolean).join(" · ") || "—" }),
              el("td", { textContent: r.prioridade }),
              el("td", {}, el("input", { type: "checkbox", checked: r.ativo, onchange: async (ev) => {
                await api(`/api/regras/${r.id}`, { metodo: "PUT", corpo: { ...r, ativo: ev.target.checked } });
                recarregar();
              } })),
              el("td", { class: "acoes" },
                el("button", { class: "discreto", textContent: "Aplicar", title: "Aplicar às transações existentes", onclick: async () => {
                  const x = await api(`/api/regras/${r.id}/aplicar`, { metodo: "POST" });
                  toast(`${x.recategorizadas} transação(ões) recategorizada(s).`);
                  recarregar();
                } }),
                el("button", { class: "discreto", textContent: "✎", title: "Editar", onclick: async () => {
                  if (await abrirDialogoRegra({ regra: r, categorias, contas })) recarregar();
                } }),
                el("button", { class: "discreto perigo", textContent: "✕", title: "Excluir", onclick: async () => {
                  if (!confirm(`Excluir a regra “${r.padrao}”? As transações já categorizadas não mudam.`)) return;
                  await api(`/api/regras/${r.id}`, { metodo: "DELETE" });
                  recarregar();
                } }))))))
        : el("div", { class: "vazio", textContent: termo ? "Nenhuma regra com esse texto." : "Nenhuma regra ainda. Dica: no Extrato, ao trocar a categoria de uma transação, aparece o atalho “Criar regra”." }));

    // ── Categorias ──
    painelCats.replaceChildren(
      el("h2", {}, "Categorias", el("button", { class: "primario", textContent: "+ Nova categoria", onclick: () => dialogoCategoria() })),
      el("table", {},
        el("thead", {}, el("tr", {}, ["Categoria", "Tipo", "Lançamentos", ""].map((h) => el("th", { textContent: h })))),
        el("tbody", {}, categoriasV.map((c) => el("tr", {},
          el("td", {},
            el("span", { class: "ponto", style: { background: c.cor, marginRight: "8px" } }),
            `${c.icone ?? ""} ${c.nome}`,
            c.ignorar_em_totais ? el("div", { class: "sub", textContent: "fora dos totais" }) : null),
          el("td", { class: "sub", textContent: TIPOS[c.tipo] }),
          el("td", {}, el("a", { href: `#/extrato/categoria=${c.id}&periodo=tudo`, textContent: c.qtd })),
          el("td", { class: "acoes" },
            el("button", { class: "discreto", textContent: "✎", title: "Editar", onclick: () => dialogoCategoria(c) }),
            el("button", { class: "discreto perigo", textContent: "✕", title: "Excluir", onclick: async () => {
              if (!confirm(`Excluir “${c.nome}”? As ${c.qtd} transação(ões) voltam para a categoria automática e as regras dela são removidas.`)) return;
              const r = await api(`/api/categorias/${c.id}`, { metodo: "DELETE" });
              toast(`Categoria excluída. ${r.recategorizadas} transação(ões) recategorizada(s).`);
              recarregar();
            } })))))));

    // ── Mapeamento Pluggy ──
    painelPluggy.replaceChildren(
      el("h2", {}, "Categorias da Pluggy"),
      el("p", { class: "sub", style: { marginTop: 0 }, textContent:
        "A Pluggy envia uma categoria (em inglês) para cada transação. Aqui você escolhe para qual categoria sua cada uma vai." }),
      pluggyV.length
        ? el("table", {},
            el("thead", {}, el("tr", {}, ["Categoria Pluggy", "Lançamentos", "Vai para"].map((h) => el("th", { textContent: h })))),
            el("tbody", {}, pluggyV.map((p) => {
              const sel = el("select", {}, opcoesCategorias(categorias, p.categoria_id, { incluirVazia: "— Sem categoria —" }));
              sel.addEventListener("change", async () => {
                const r = await api("/api/categorias-pluggy/mapear", { metodo: "POST", corpo: { categoria_pluggy: p.nome, categoria_id: sel.value ? Number(sel.value) : null } });
                toast(`Mapeamento salvo. ${r.recategorizadas} transação(ões) recategorizada(s).`);
                recarregar();
              });
              return el("tr", {},
                el("td", { textContent: p.nome, style: !p.categoria_id ? { color: "var(--saida)" } : {} }),
                el("td", { textContent: p.qtd }),
                el("td", {}, sel));
            })))
        : el("div", { class: "vazio", textContent: termo ? "Nada encontrado." : "Aparece depois da primeira sincronização." }));
  }

  function dialogoCategoria(c = null) {
    const nome = el("input", { required: true, maxLength: 60, value: c?.nome ?? "" });
    const icone = el("input", { maxLength: 8, value: c?.icone ?? "", placeholder: "emoji (opcional)" });
    const cor = el("input", { type: "color", value: c?.cor ?? "#8a8a8a" });
    const tipo = el("select", {}, Object.entries(TIPOS).map(([v, t]) => el("option", { value: v, textContent: t, selected: (c?.tipo ?? "gasto") === v })));
    const ignorar = el("input", { type: "checkbox", checked: c?.ignorar_em_totais ?? false });
    const erro = el("div", { class: "erro", hidden: true });
    const d = el("dialog", {},
      el("form", {},
        el("h3", { textContent: c ? "Editar categoria" : "Nova categoria" }),
        el("label", { class: "campo" }, "Nome", nome),
        el("div", { class: "linha" }, el("label", { class: "campo" }, "Ícone", icone), el("label", { class: "campo" }, "Tipo", tipo)),
        el("label", { class: "campo" }, "Cor", cor),
        el("label", { class: "check" }, ignorar, "Não contar nos totais de entradas/saídas (ex.: pagamento de fatura, transferência entre contas próprias)"),
        erro,
        el("div", { class: "rodape" },
          el("button", { type: "button", textContent: "Cancelar", onclick: () => d.close() }),
          el("button", { type: "submit", class: "primario", textContent: "Salvar" }))));
    d.querySelector("form").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      try {
        const corpo = { nome: nome.value, icone: icone.value, cor: cor.value, tipo: tipo.value, ignorar_em_totais: ignorar.checked };
        await api(c ? `/api/categorias/${c.id}` : "/api/categorias", { metodo: c ? "PUT" : "POST", corpo });
        d.close();
        recarregar();
      } catch (e) {
        erro.textContent = e.message;
        erro.hidden = false;
      }
    });
    d.addEventListener("close", () => d.remove());
    document.body.append(d);
    d.showModal();
  }

  render();
  raiz.append(el("section", { class: "painel", style: { padding: "12px 16px" } }, busca),
    painelRegras, el("div", { class: "duas-colunas" }, painelCats, painelPluggy));
}
