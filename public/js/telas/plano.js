// Plano: diagnóstico com plano de ação, orçamentos por categoria, metas e fechamentos mensais.
import { api, brl, dataBR, el, iso, opcoesCategorias, toast, trocar } from "../util.js";
import { painelDividas } from "../painel-dividas.js";
import { painelReserva } from "../painel-reserva.js";
import { painelRenda } from "../painel-renda.js";

const NIVEL = {
  critico: { icone: "!", rotulo: "Crítico" },
  atencao: { icone: "▲", rotulo: "Atenção" },
  dica: { icone: "i", rotulo: "Dica" },
  ok: { icone: "✓", rotulo: "Tudo certo" },
};
const SITUACAO_ORC = {
  ok: { classe: "bom", rotulo: "No limite", icone: "✓" },
  ritmo: { classe: "atencao", rotulo: "Ritmo acima", icone: "▲" },
  atencao: { classe: "atencao", rotulo: "Perto do limite", icone: "▲" },
  estourado: { classe: "critico", rotulo: "Estourado", icone: "!" },
};
const maiuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const nomeMes = (comp) => maiuscula(new Date(`${comp.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" }));

export async function telaPlano(raiz) {
  const categorias = await api("/api/categorias");
  const pDiag = el("section", { class: "painel" });
  const pOrc = el("section", { class: "painel" });
  const pMetas = el("section", { class: "painel" });
  const pFech = el("section", { class: "painel" });
  const dividas = painelDividas({ aoMudar: () => carregarDiagnostico() });
  const reserva = painelReserva();
  const renda = painelRenda();
  raiz.append(pDiag, dividas.painel, renda.painel, reserva.painel, el("div", { class: "duas-colunas" }, pOrc, pMetas), pFech);

  // ── Diagnóstico ──
  async function carregarDiagnostico() {
    trocar(pDiag, el("h2", {}, "Diagnóstico e plano de ação"), el("div", { class: "vazio", textContent: "Analisando…" }));
    const itens = await api("/api/plano/diagnostico");
    trocar(pDiag,
      el("h2", {}, "Diagnóstico e plano de ação",
        el("span", { class: "sub", textContent: "Regras simples de organização do orçamento; não é recomendação de investimento." })),
      itens.length
        ? el("div", { class: "diag-lista" }, itens.map((i) => el("div", { class: `diag ${i.nivel}` },
            el("span", { class: "diag-icone", textContent: NIVEL[i.nivel].icone, title: NIVEL[i.nivel].rotulo }),
            el("div", { class: "diag-corpo" },
              el("div", { class: "diag-nivel", textContent: NIVEL[i.nivel].rotulo }),
              el("b", { textContent: i.titulo }),
              el("div", { class: "sub", textContent: i.texto })),
            i.acao ? el("a", { class: "botao", href: i.acao.href, textContent: i.acao.rotulo }) : null)))
        : el("div", { class: "vazio", textContent: "Nada a apontar por enquanto." }));
  }

  // ── Orçamentos ──
  async function carregarOrcamentos() {
    const r = await api("/api/orcamentos");
    const semOrc = categorias.filter((c) => c.tipo !== "ganho" && !c.ignorar_em_totais && !r.orcamentos.some((o) => o.categoria_id === c.id));
    const selNova = el("select", {}, opcoesCategorias(semOrc, "", { incluirVazia: "Categoria…" }));
    const valNova = el("input", { type: "number", min: "1", step: "10", placeholder: "limite R$", style: { width: "110px" } });

    trocar(pOrc,
      el("h2", {}, `Orçamentos de ${nomeMes(r.competencia).toLowerCase()}`),
      r.orcamentos.length
        ? el("div", { class: "orc-lista" }, r.orcamentos.map(linhaOrcamento))
        : el("div", { class: "vazio", textContent: "Nenhum orçamento ainda. Comece pelas sugestões abaixo." }),
      r.sugestoes.length ? el("div", { style: { marginTop: "14px" } },
        el("div", { class: "sub", style: { marginBottom: "6px" }, textContent: "Sugestões (pela média dos últimos 3 meses):" }),
        el("div", { class: "atalhos" }, r.sugestoes.map((s) => el("button", {
          textContent: `${s.icone ?? ""} ${s.nome} · ${brl(s.sugerido)}`,
          title: `Média: ${brl(s.media3)}/mês`,
          onclick: async () => { await salvarOrc(s.id, s.sugerido); },
        })))) : null,
      el("div", { class: "filtros", style: { marginTop: "14px" } },
        el("label", { class: "campo" }, "Novo orçamento", selNova),
        el("label", { class: "campo" }, "Limite mensal", valNova),
        el("button", { class: "primario", textContent: "Adicionar", onclick: () => {
          if (!selNova.value || !valNova.value) return toast("Escolha a categoria e o limite.");
          salvarOrc(Number(selNova.value), Number(valNova.value));
        } })));
  }

  async function salvarOrc(categoriaId, valor, ativo = true) {
    try {
      await api(`/api/orcamentos/${categoriaId}`, { metodo: "PUT", corpo: { valor, ativo } });
      await Promise.all([carregarOrcamentos(), carregarDiagnostico()]);
    } catch (e) {
      toast(e.message);
    }
  }

  function linhaOrcamento(o) {
    const s = SITUACAO_ORC[o.situacao];
    const largura = Math.min(100, (o.gasto / o.valor) * 100);
    const marcaRitmo = o.projecao > o.gasto ? Math.min(100, (o.projecao / o.valor) * 100) : null;
    return el("div", { class: "orc-linha", style: o.ativo ? {} : { opacity: ".5" } },
      el("div", { class: "orc-topo" },
        el("a", { href: `#/extrato/categoria=${o.categoria_id}&periodo=mes`, style: { color: "inherit", textDecoration: "none" } },
          el("span", { class: "ponto", style: { background: o.cor } }), ` ${o.icone ?? ""} ${o.nome}`),
        el("span", { class: `status ${s.classe === "bom" ? "ok" : s.classe === "atencao" ? "aguarda" : "atrasado"}` }, `${s.icone} ${s.rotulo}`)),
      el("div", { class: "orc-trilho" },
        el("div", { class: `orc-preenchido ${s.classe}`, style: { width: `${largura}%` } }),
        marcaRitmo ? el("div", { class: "orc-ritmo", style: { left: `${marcaRitmo}%` }, title: `Projeção do mês: ${brl(o.projecao)}` }) : null),
      el("div", { class: "orc-rodape" },
        el("span", { textContent: `${brl(o.gasto)} de ${brl(o.valor)} (${o.pct}%)` }),
        el("span", { class: "sub", textContent: o.restante >= 0 ? `restam ${brl(o.restante)} · ritmo ${brl(o.projecao)}` : `passou ${brl(-o.restante)}` }),
        el("span", {},
          el("button", { class: "discreto", textContent: "✎", title: "Mudar limite", onclick: () => {
            const v = prompt(`Novo limite mensal para ${o.nome} (R$):`, String(o.valor));
            if (v && Number(v.replace(",", ".")) > 0) salvarOrc(o.categoria_id, Number(v.replace(",", ".")), o.ativo);
          } }),
          el("button", { class: "discreto perigo", textContent: "✕", title: "Remover orçamento", onclick: async () => {
            if (!confirm(`Remover o orçamento de ${o.nome}?`)) return;
            await api(`/api/orcamentos/${o.categoria_id}`, { metodo: "DELETE" });
            Promise.all([carregarOrcamentos(), carregarDiagnostico()]);
          } }))));
  }

  // ── Metas ──
  async function carregarMetas() {
    const r = await api("/api/metas");
    const temReserva = r.metas.some((m) => m.tipo === "reserva");
    trocar(pMetas,
      el("h2", {}, "Metas", el("button", { class: "primario", textContent: "+ Nova meta", onclick: () => dialogoMeta() })),
      !temReserva && r.reservaSugerida > 0 ? el("div", { class: "diag dica", style: { marginBottom: "12px" } },
        el("span", { class: "diag-icone", textContent: "i" }),
        el("div", { class: "diag-corpo" },
          el("b", { textContent: "Reserva de emergência" }),
          el("div", { class: "sub", textContent: `Referência: 6 meses de gastos. Pelos seus últimos 3 meses (${brl(r.gastoMensalMedio)}/mês), seriam ${brl(r.reservaSugerida)}.` })),
        el("button", { textContent: "Criar meta", onclick: () => dialogoMeta({ nome: "Reserva de emergência", tipo: "reserva", valor_alvo: r.reservaSugerida }) })) : null,
      r.metas.length ? el("div", { class: "metas-lista" }, r.metas.map(cartaoMeta))
        : el("div", { class: "vazio", textContent: "Nenhuma meta ainda." }));
  }

  function cartaoMeta(m) {
    const historico = el("div", { hidden: true, class: "previa", style: { marginTop: "8px" } });
    return el("div", { class: "meta-cartao", style: m.ativo ? {} : { opacity: ".5" } },
      el("div", { class: "orc-topo" },
        el("b", { textContent: m.nome }),
        m.tipo === "reserva" ? el("span", { class: "chip", style: { cursor: "default" }, textContent: "reserva" }) : null),
      el("div", { class: "orc-trilho" }, el("div", { class: "meta-preenchido", style: { width: `${m.pct}%` } })),
      el("div", { class: "orc-rodape" },
        el("span", { textContent: `${brl(m.atual)} de ${brl(m.valor_alvo)} (${m.pct}%)` }),
        el("span", { class: "sub", textContent: m.falta <= 0 ? "Meta atingida ✓"
          : m.prazo ? `${m.prazoVencido ? "prazo vencido · " : ""}até ${dataBR(m.prazo)}: ${brl(m.porMes ?? m.falta)}/mês` : `faltam ${brl(m.falta)}` })),
      el("div", { style: { display: "flex", gap: "6px", marginTop: "8px", flexWrap: "wrap" } },
        el("button", { textContent: "+ Aporte", onclick: () => dialogoAporte(m, 1) }),
        el("button", { textContent: "− Retirada", onclick: () => dialogoAporte(m, -1) }),
        el("button", { class: "discreto", textContent: "Histórico", onclick: async () => {
          historico.hidden = !historico.hidden;
          if (historico.hidden) return;
          const ap = await api(`/api/metas/${m.id}/aportes`);
          trocar(historico, ...(ap.length ? ap.map((a) => el("div", {},
            el("span", { textContent: `${dataBR(a.data)}${a.observacao ? " · " + a.observacao : ""}` }),
            el("span", {},
              el("span", { class: a.valor < 0 ? "neg" : "pos", textContent: brl(a.valor) }),
              el("button", { class: "discreto perigo", textContent: "✕", title: "Apagar", onclick: async () => {
                await api(`/api/aportes/${a.id}`, { metodo: "DELETE" });
                carregarMetas();
              } })))) : [el("span", { textContent: "Nenhum aporte." })]));
        } }),
        el("button", { class: "discreto", textContent: "✎", title: "Editar", onclick: () => dialogoMeta(m) }),
        el("button", { class: "discreto perigo", textContent: "✕", title: "Excluir", onclick: async () => {
          if (!confirm(`Excluir a meta “${m.nome}” e o histórico de aportes?`)) return;
          await api(`/api/metas/${m.id}`, { metodo: "DELETE" });
          carregarMetas();
          carregarDiagnostico();
        } })),
      historico);
  }

  function dialogoMeta(m = {}) {
    const editando = Boolean(m.id);
    const nome = el("input", { required: true, maxLength: 80, value: m.nome ?? "" });
    const alvo = el("input", { type: "number", required: true, min: "1", step: "0.01", value: m.valor_alvo ?? "" });
    const prazo = el("input", { type: "date", value: m.prazo ?? "" });
    const inicial = el("input", { type: "number", min: "0", step: "0.01", placeholder: "0,00" });
    const tipo = el("select", {},
      el("option", { value: "outra", textContent: "Meta comum", selected: m.tipo !== "reserva" }),
      el("option", { value: "reserva", textContent: "Reserva de emergência", selected: m.tipo === "reserva" }));
    const ativo = el("input", { type: "checkbox", checked: m.ativo ?? true });
    const erro = el("div", { class: "erro", hidden: true });
    const d = el("dialog", {}, el("form", {},
      el("h3", { textContent: editando ? "Editar meta" : "Nova meta" }),
      el("label", { class: "campo" }, "Nome", nome),
      el("div", { class: "linha" }, el("label", { class: "campo" }, "Valor da meta (R$)", alvo), el("label", { class: "campo" }, "Prazo (opcional)", prazo)),
      el("div", { class: "linha" }, el("label", { class: "campo" }, "Tipo", tipo),
        editando ? el("label", { class: "check", style: { marginTop: "18px" } }, ativo, "Ativa") : el("label", { class: "campo" }, "Já tenho guardado (R$)", inicial)),
      erro,
      el("div", { class: "rodape" },
        el("button", { type: "button", textContent: "Cancelar", onclick: () => d.close() }),
        el("button", { type: "submit", class: "primario", textContent: "Salvar" }))));
    d.querySelector("form").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      try {
        const corpo = { nome: nome.value, valor_alvo: alvo.value, prazo: prazo.value || null, tipo: tipo.value, ativo: ativo.checked, valor_inicial: inicial.value || null };
        await api(editando ? `/api/metas/${m.id}` : "/api/metas", { metodo: editando ? "PUT" : "POST", corpo });
        d.close();
        carregarMetas();
        carregarDiagnostico();
      } catch (e) {
        erro.textContent = e.message;
        erro.hidden = false;
      }
    });
    d.addEventListener("close", () => d.remove());
    document.body.append(d);
    d.showModal();
  }

  function dialogoAporte(m, sinal) {
    const valor = el("input", { type: "number", required: true, min: "0.01", step: "0.01" });
    const data = el("input", { type: "date", value: iso(new Date()) });
    const obs = el("input", { maxLength: 200, placeholder: "opcional" });
    const d = el("dialog", {}, el("form", {},
      el("h3", { textContent: `${sinal > 0 ? "Aporte em" : "Retirada de"} ${m.nome}` }),
      el("div", { class: "linha" }, el("label", { class: "campo" }, "Valor (R$)", valor), el("label", { class: "campo" }, "Data", data)),
      el("label", { class: "campo" }, "Observação", obs),
      el("p", { class: "sub", style: { margin: 0 }, textContent: "Registro manual: o painel só lê o banco, não move dinheiro." }),
      el("div", { class: "rodape" },
        el("button", { type: "button", textContent: "Cancelar", onclick: () => d.close() }),
        el("button", { type: "submit", class: "primario", textContent: "Registrar" }))));
    d.querySelector("form").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      try {
        await api(`/api/metas/${m.id}/aportes`, { metodo: "POST", corpo: { valor: sinal * Number(valor.value), data: data.value, observacao: obs.value } });
        d.close();
        carregarMetas();
        carregarDiagnostico();
      } catch (e) {
        toast(e.message);
      }
    });
    d.addEventListener("close", () => d.remove());
    document.body.append(d);
    d.showModal();
  }

  // ── Fechamentos ──
  async function carregarFechamentos() {
    const lista = await api("/api/fechamentos");
    const anterior = new Date();
    anterior.setMonth(anterior.getMonth() - 1, 1);
    const compAnterior = iso(anterior).slice(0, 7);
    const temAnterior = lista.some((f) => f.competencia.slice(0, 7) === compAnterior);
    trocar(pFech,
      el("h2", {}, "Fechamentos mensais",
        el("button", { textContent: temAnterior ? `Refazer ${nomeMes(compAnterior + "-01").toLowerCase()}` : `Fechar ${nomeMes(compAnterior + "-01").toLowerCase()}`, onclick: async () => {
          await api("/api/fechamentos", { metodo: "POST", corpo: { competencia: compAnterior } });
          toast("Fechamento gerado.");
          carregarFechamentos();
        } })),
      el("p", { class: "sub", style: { marginTop: 0 }, textContent: "O mês anterior é fechado sozinho na primeira sincronização de cada mês." }),
      lista.length ? el("div", {}, lista.map(blocoFechamento)) : el("div", { class: "vazio", textContent: "Nenhum fechamento ainda." }));
  }

  function blocoFechamento(f) {
    const d = f.dados;
    const maior = Math.max(1, ...d.categorias.map((c) => Math.max(c.total, c.media3)));
    return el("details", { class: "fechamento" },
      el("summary", {},
        el("b", { textContent: nomeMes(f.competencia) }),
        el("span", { class: "sub", textContent: ` · entradas ${brl(d.entradas)} · saídas ${brl(d.saidas)} · ` }),
        el("span", { class: d.resultado >= 0 ? "pos" : "neg", textContent: `resultado ${brl(d.resultado)}` }),
        d.taxaPoupanca != null ? el("span", { class: "sub", textContent: ` · poupança ${d.taxaPoupanca.toLocaleString("pt-BR")}%` }) : null),
      el("div", { class: "duas-colunas", style: { marginTop: "12px" } },
        el("div", {},
          d.destaques.length ? el("ul", { style: { margin: "0 0 12px", paddingLeft: "18px" } }, d.destaques.map((t) => el("li", { textContent: t }))) : null,
          el("div", { class: "sub", textContent: `Saldo das contas no fim do mês: ${brl(d.saldoFinal)}` }),
          el("div", { class: "sub", textContent: `Fixos: ${d.fixos.pagos} pago(s) (${brl(d.fixos.totalPago)}), ${d.fixos.pendentes} pendente(s), ${d.fixos.ignorados} ignorado(s)` }),
          d.orcamentos.length ? el("div", { class: "sub", textContent: "Orçamentos: " + d.orcamentos.map((o) => `${o.nome} ${o.pct}%`).join(" · ") }) : null,
          d.metas.length ? el("div", { class: "sub", textContent: `Metas: ${d.metas.map((m) => `${m.nome} ${m.pct}%`).join(" · ")} · aportes no mês ${brl(d.aportesMetas)}` }) : null,
          el("div", { class: "sub", style: { marginTop: "6px" }, textContent: `Gerado em ${new Date(f.gerado_em).toLocaleString("pt-BR")}` })),
        el("div", { class: "meter-lista" }, d.categorias.map((c) => el("div", { class: "meter-linha", style: { gridTemplateColumns: "minmax(110px,1fr) 1.5fr 100px" } },
          el("span", { class: "nome" }, el("span", { class: "ponto", style: { background: c.cor } }), ` ${c.nome}`),
          el("span", { class: "trilho" },
            el("span", { class: "preenchido", style: { width: `${(c.total / maior) * 100}%`, background: c.cor } }),
            c.media3 > 0 ? el("span", { class: "marca", style: { left: `${(c.media3 / maior) * 100}%` }, title: `média ${brl(c.media3)}` }) : null),
          el("span", { class: "valor", textContent: brl(c.total) }))))));
  }

  await Promise.all([carregarDiagnostico(), dividas.carregar(), renda.carregar(), reserva.carregar(), carregarOrcamentos(), carregarMetas(), carregarFechamentos()]);
}
