// Diálogo de criar/editar fixo (gasto ou ganho recorrente), com prévia dos lançamentos que o padrão encontra.
import { api, brl, dataBR, el, opcoesCategorias, toast } from "./util.js";

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

export function abrirDialogoFixo({ fixo = {}, categorias, contas }) {
  return new Promise((resolver) => {
    const editando = Boolean(fixo.id);
    const tipo = el("select", {},
      el("option", { value: "gasto", textContent: "Gasto fixo", selected: (fixo.tipo ?? "gasto") === "gasto" }),
      el("option", { value: "ganho", textContent: "Ganho fixo", selected: fixo.tipo === "ganho" }));
    const nome = el("input", { required: true, maxLength: 80, value: fixo.nome ?? "", placeholder: "ex.: Aluguel, Netflix, Salário" });
    const valor = el("input", { type: "number", required: true, min: "0.01", step: "0.01", value: fixo.valor_previsto ?? "" });
    const frequencia = el("select", {},
      el("option", { value: "mensal", textContent: "Mensal", selected: (fixo.frequencia ?? "mensal") === "mensal" }),
      el("option", { value: "anual", textContent: "Anual", selected: fixo.frequencia === "anual" }));
    const dia = el("input", { type: "number", required: true, min: "1", max: "31", step: "1", value: fixo.dia ?? "" });
    const mes = el("select", {}, MESES.map((m, i) => el("option", { value: String(i + 1), textContent: m, selected: fixo.mes === i + 1 })));
    const campoMes = el("label", { class: "campo" }, "Mês", mes);
    const categoria = el("select", {}, opcoesCategorias(categorias, fixo.categoria_id, { incluirVazia: "— Sem categoria —" }));
    const padrao = el("input", { maxLength: 120, value: fixo.padrao_descricao ?? "", placeholder: "texto que aparece no extrato" });
    const conta = el("select", {}, el("option", { value: "", textContent: "Qualquer conta" }),
      contas.map((c) => el("option", { value: c.id, textContent: c.nome, selected: c.id === fixo.conta_id })));
    const tolerancia = el("input", { type: "number", min: "0", max: "100", step: "1", value: fixo.tolerancia_pct ?? 15 });
    const inicio = el("input", { type: "month", value: (fixo.inicio ?? new Date().toISOString()).slice(0, 7) });
    const fim = el("input", { type: "month", value: fixo.fim ? fixo.fim.slice(0, 7) : "" });
    const ativo = el("input", { type: "checkbox", checked: fixo.ativo ?? true });
    const previa = el("div", { class: "previa" });
    const erro = el("div", { class: "erro", hidden: true });

    const atualizarMes = () => (campoMes.hidden = frequencia.value !== "anual");
    frequencia.addEventListener("change", atualizarMes);
    atualizarMes();

    let timer;
    const atualizarPrevia = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (!padrao.value.trim()) {
          previa.textContent = "Sem texto de identificação, o fixo não é conciliado sozinho: você marca como pago manualmente.";
          return;
        }
        try {
          const r = await api("/api/regras/testar", { metodo: "POST", corpo: { padrao: padrao.value, modo: "contem", conta_id: conta.value || null } });
          const sinal = tipo.value === "gasto" ? (t) => t.valor < 0 : (t) => t.valor > 0;
          const ex = r.exemplos.filter(sinal);
          previa.replaceChildren(
            el("b", { textContent: `O texto aparece em ${r.total} lançamento(s)` }),
            ...ex.slice(0, 6).map((t) => el("div", {},
              el("span", { textContent: `${dataBR(t.data)} · ${t.descricao}` }),
              el("span", { class: "sub", textContent: brl(t.valor) }))));
        } catch (e) {
          previa.textContent = e.message;
        }
      }, 300);
    };
    [padrao, conta, tipo].forEach((c) => c.addEventListener("input", atualizarPrevia));

    const dialogo = el("dialog", {},
      el("form", {},
        el("h3", { textContent: editando ? "Editar fixo" : "Novo fixo" }),
        el("div", { class: "linha" }, el("label", { class: "campo" }, "Tipo", tipo), el("label", { class: "campo" }, "Nome", nome)),
        el("div", { class: "linha" }, el("label", { class: "campo" }, "Valor previsto (R$)", valor), el("label", { class: "campo" }, "Categoria", categoria)),
        el("div", { class: "linha" }, el("label", { class: "campo" }, "Frequência", frequencia), el("label", { class: "campo" }, "Dia do vencimento", dia)),
        campoMes,
        el("label", { class: "campo" }, "Texto para encontrar no extrato", padrao),
        previa,
        el("div", { class: "linha" }, el("label", { class: "campo" }, "Conta", conta), el("label", { class: "campo" }, "Tolerância de valor (%)", tolerancia)),
        el("div", { class: "linha" }, el("label", { class: "campo" }, "Começa em", inicio), el("label", { class: "campo" }, "Termina em (opcional)", fim)),
        el("label", { class: "check" }, ativo, "Ativo"),
        erro,
        el("div", { class: "rodape" },
          el("button", { type: "button", textContent: "Cancelar", onclick: () => dialogo.close() }),
          el("button", { type: "submit", class: "primario", textContent: "Salvar" }))));

    dialogo.querySelector("form").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      erro.hidden = true;
      const corpo = {
        tipo: tipo.value, nome: nome.value, valor_previsto: valor.value, frequencia: frequencia.value, dia: dia.value,
        mes: frequencia.value === "anual" ? mes.value : null, categoria_id: categoria.value || null,
        padrao_descricao: padrao.value || null, conta_id: conta.value || null, tolerancia_pct: tolerancia.value,
        inicio: inicio.value ? `${inicio.value}-01` : null, fim: fim.value ? `${fim.value}-01` : null, ativo: ativo.checked,
        observacao: fixo.observacao ?? null,
      };
      try {
        const salvo = await api(editando ? `/api/recorrentes/${fixo.id}` : "/api/recorrentes", { metodo: editando ? "PUT" : "POST", corpo });
        dialogo.returnValue = "ok";
        dialogo.close("ok");
        toast(`Fixo salvo${salvo.conciliadas ? ` · ${salvo.conciliadas} lançamento(s) conciliado(s)` : ""}.`);
        resolver(salvo);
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

/** Escolher qual lançamento pagou uma ocorrência (ou marcar como pago sem lançamento). */
export function abrirDialogoPagamento(ocorrencia) {
  return new Promise(async (resolver) => {
    const lista = el("div", { class: "previa", style: { maxHeight: "320px" }, textContent: "Carregando…" });
    let escolhida = null;
    const dialogo = el("dialog", {},
      el("form", {},
        el("h3", { textContent: `${ocorrencia.nome} — vencimento ${dataBR(ocorrencia.vencimento)}` }),
        el("p", { class: "sub", style: { margin: 0 }, textContent: `Previsto ${brl(ocorrencia.valor_previsto)}. Escolha o lançamento correspondente:` }),
        lista,
        el("div", { class: "rodape" },
          el("button", { type: "button", textContent: "Cancelar", onclick: () => dialogo.close() }),
          el("button", { type: "button", textContent: "Pago, sem lançamento", title: "Ex.: pago em dinheiro ou em outra conta", onclick: () => salvar(null) }),
          el("button", { type: "submit", class: "primario", textContent: "Vincular lançamento" }))));

    async function salvar(transacaoId) {
      try {
        await api(`/api/ocorrencias/${ocorrencia.id}/pagar`, { metodo: "POST", corpo: { transacao_id: transacaoId } });
        dialogo.returnValue = "ok";
        dialogo.close("ok");
        resolver(true);
      } catch (e) {
        toast(e.message);
      }
    }
    dialogo.querySelector("form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      if (!escolhida) return toast("Escolha um lançamento da lista.");
      salvar(escolhida);
    });
    dialogo.addEventListener("close", () => {
      dialogo.remove();
      if (dialogo.returnValue !== "ok") resolver(false);
    });
    document.body.append(dialogo);
    dialogo.showModal();

    try {
      const cands = await api(`/api/ocorrencias/${ocorrencia.id}/candidatas`);
      if (!cands.length) {
        lista.textContent = "Nenhum lançamento compatível perto do vencimento.";
        return;
      }
      lista.replaceChildren(...cands.map((t) => {
        const radio = el("input", { type: "radio", name: "cand", value: t.id, onchange: () => (escolhida = t.id) });
        return el("label", { style: { display: "flex", gap: "8px", alignItems: "center", padding: "4px 0", cursor: "pointer" } },
          radio,
          el("span", { style: { flex: "1" } },
            `${dataBR(t.data)} · ${t.descricao}`,
            t.casaPadrao ? el("b", { textContent: "  ✓ texto confere", style: { color: "var(--entrada)" } }) : null,
            t.ocupada ? el("span", { class: "sub", textContent: "  (já vinculado a outro fixo)" }) : null),
          el("span", { class: t.valor < 0 ? "neg" : "pos", textContent: brl(t.valor) }));
      }));
    } catch (e) {
      lista.textContent = e.message;
    }
  });
}
