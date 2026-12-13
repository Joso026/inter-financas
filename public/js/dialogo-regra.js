// Diálogo de criar/editar regra, com prévia ao vivo das transações capturadas.
import { api, brl, dataBR, el, opcoesCategorias, toast } from "./util.js";

/**
 * @param {object} opts
 * @param {object} [opts.regra]        regra existente (edição) ou valores iniciais
 * @param {Array}  opts.categorias
 * @param {Array}  opts.contas
 * @returns {Promise<object|null>}     regra salva, ou null se cancelou
 */
export function abrirDialogoRegra({ regra = {}, categorias, contas }) {
  return new Promise((resolver) => {
    const editando = Boolean(regra.id);
    const padrao = el("input", { name: "padrao", required: true, value: regra.padrao ?? "", placeholder: "ex.: uber, ifood, netflix" });
    const modo = el("select", { name: "modo" },
      el("option", { value: "contem", textContent: "Descrição contém", selected: regra.modo === "contem" }),
      el("option", { value: "comeca", textContent: "Descrição começa com", selected: regra.modo === "comeca" }),
      el("option", { value: "regex", textContent: "Expressão regular", selected: regra.modo === "regex" }));
    const categoria = el("select", { name: "categoria_id", required: true }, opcoesCategorias(categorias, regra.categoria_id, { incluirVazia: "Escolha…" }));
    const conta = el("select", { name: "conta_id" },
      el("option", { value: "", textContent: "Todas as contas" }),
      contas.map((c) => el("option", { value: c.id, textContent: c.nome, selected: c.id === regra.conta_id })));
    const min = el("input", { name: "valor_min", type: "number", step: "0.01", min: "0", value: regra.valor_min ?? "", placeholder: "—" });
    const max = el("input", { name: "valor_max", type: "number", step: "0.01", min: "0", value: regra.valor_max ?? "", placeholder: "—" });
    const prioridade = el("input", { name: "prioridade", type: "number", step: "1", value: regra.prioridade ?? 100 });
    const aplicar = el("input", { type: "checkbox", checked: true });
    const previa = el("div", { class: "previa", textContent: "Digite um padrão para ver o que a regra captura." });
    const erro = el("div", { class: "erro", hidden: true });

    const dados = () => ({
      padrao: padrao.value, modo: modo.value, categoria_id: categoria.value || null, conta_id: conta.value || null,
      valor_min: min.value || null, valor_max: max.value || null, prioridade: prioridade.value || 100,
      ativo: regra.ativo ?? true, aplicar: aplicar.checked,
    });

    let timer;
    const atualizarPrevia = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (!padrao.value.trim()) return (previa.textContent = "Digite um padrão para ver o que a regra captura.");
        try {
          const r = await api("/api/regras/testar", { metodo: "POST", corpo: { ...dados(), categoria_id: 0 } });
          previa.replaceChildren(
            el("b", { textContent: `Captura ${r.total} transação(ões)` + (r.manuais ? ` (${r.manuais} com categoria manual não serão alteradas)` : "") }),
            ...r.exemplos.map((t) => el("div", {},
              el("span", { textContent: `${dataBR(t.data)} · ${t.descricao}` }),
              el("span", { textContent: `${brl(t.valor)} · ${t.categoria_nome ?? "sem categoria"}`, class: "sub" }))));
        } catch (e) {
          previa.textContent = e.message;
        }
      }, 300);
    };
    [padrao, modo, conta, min, max].forEach((c) => c.addEventListener("input", atualizarPrevia));

    const dialogo = el("dialog", {},
      el("form", { method: "dialog" },
        el("h3", { textContent: editando ? "Editar regra" : "Nova regra de categorização" }),
        el("div", { class: "linha" }, el("label", { class: "campo" }, "Condição", modo), el("label", { class: "campo" }, "Texto", padrao)),
        el("label", { class: "campo" }, "Categoria", categoria),
        el("div", { class: "linha" },
          el("label", { class: "campo" }, "Conta", conta),
          el("label", { class: "campo" }, "Prioridade (menor vence)", prioridade)),
        el("div", { class: "linha" },
          el("label", { class: "campo" }, "Valor mínimo (R$)", min),
          el("label", { class: "campo" }, "Valor máximo (R$)", max)),
        previa,
        el("label", { class: "check" }, aplicar, "Aplicar também às transações já existentes"),
        erro,
        el("div", { class: "rodape" },
          el("button", { type: "button", textContent: "Cancelar", onclick: () => dialogo.close("cancelar") }),
          el("button", { type: "submit", class: "primario", textContent: "Salvar regra" }))));

    dialogo.querySelector("form").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      erro.hidden = true;
      try {
        const salva = await api(editando ? `/api/regras/${regra.id}` : "/api/regras", { metodo: editando ? "PUT" : "POST", corpo: dados() });
        dialogo.close("ok");
        toast(`Regra salva${salva.recategorizadas ? ` · ${salva.recategorizadas} transação(ões) recategorizada(s)` : ""}.`);
        resolver(salva);
      } catch (e) {
        erro.textContent = e.message;
        erro.hidden = false;
      }
    });
    dialogo.addEventListener("close", () => {
      dialogo.remove();
      if (dialogo.returnValue !== "ok") resolver(null);
    });

    document.body.append(dialogo);
    dialogo.showModal();
    atualizarPrevia();
  });
}
