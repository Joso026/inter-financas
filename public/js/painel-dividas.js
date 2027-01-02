// Plano para quitar dívidas (tela Plano): cadastro manual e comparação das ordens de pagamento.
import { api, brl, el, toast, trocar } from "./util.js";
import { mesCurto } from "./graficos.js";
import { lerValor } from "./simulador.js";

const CHAVE_EXTRA = "dividasExtra";
const pct = (v) => `${Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
const duracao = (m) => m < 12 ? `${m} ${m === 1 ? "mês" : "meses"}`
  : `${Math.floor(m / 12)} ano${m >= 24 ? "s" : ""}${m % 12 ? ` e ${m % 12} ${m % 12 === 1 ? "mês" : "meses"}` : ""}`;

export function painelDividas({ aoMudar = () => {} } = {}) {
  const painel = el("section", { class: "painel" });
  let extra = localStorage.getItem(CHAVE_EXTRA) ?? "0";

  async function carregar() {
    let r;
    try {
      r = await api(`/api/dividas?extra=${encodeURIComponent(extra)}`);
    } catch (e) {
      if (extra === "0") return trocar(painel, el("h2", {}, "Plano para quitar dívidas"), el("div", { class: "erro", textContent: e.message }));
      toast(e.message);
      extra = "0"; // valor guardado inválido: recomeça do zero
      localStorage.setItem(CHAVE_EXTRA, extra);
      return carregar();
    }
    const titulo = el("h2", {}, "Plano para quitar dívidas", el("button", { class: "primario", textContent: "+ Nova dívida", onclick: () => dialogo() }));
    if (!r.dividas.length) {
      return trocar(painel, titulo, el("div", { class: "vazio", textContent: "Nenhuma dívida cadastrada. Cadastre cada uma para ver qual pagar primeiro e quando você termina." }));
    }
    const s = r.resumo;
    trocar(painel, titulo,
      s.abertas
        ? el("p", { style: { marginTop: 0 } }, "Você deve ", el("b", { textContent: brl(s.total) }), ` em ${s.abertas} dívida(s), com ${brl(s.parcelas)} de parcelas por mês${s.parcelasFolha ? ` na conta e ${brl(s.parcelasFolha)} descontados do salário` : ""}.`)
        : el("p", { class: "pos", style: { marginTop: 0 }, textContent: "✓ Todas as dívidas cadastradas estão quitadas." }),
      el("div", { style: { overflowX: "auto" } }, el("table", {},
        el("thead", {}, el("tr", {}, ["Dívida", "Para quitar hoje", "Juros ao mês", "Parcela", ""].map((h, i) => el("th", { class: i > 0 && i < 4 ? "valor" : "", textContent: h })))),
        el("tbody", {}, r.dividas.map(linha)))),
      avisos(r),
      r.planos ? planos(r) : null);
  }

  function linha(d) {
    const quitada = d.saldo === 0;
    return el("tr", { style: quitada ? { opacity: ".55" } : {} },
      el("td", {}, el("b", { textContent: d.nome }), " ",
        quitada ? el("span", { class: "status ok", textContent: "✓ Quitada" })
          : d.atrasada ? el("span", { class: "status atrasado", textContent: "! Atrasada" }) : null,
        !quitada && d.naoCobreJuros ? el("div", { class: "sub neg", textContent: d.parcela > 0 ? "A parcela não cobre os juros: a dívida cresce." : "Sem parcela e com juros: a dívida cresce." }) : null,
        d.desconto_folha ? el("div", { class: "sub", textContent: "descontada do salário: já sai antes de cair na conta" }) : null,
        d.fixo_nome ? el("div", { class: "sub", textContent: `parcela no fixo “${d.fixo_nome}”` }) : null,
        d.observacao ? el("div", { class: "sub", textContent: d.observacao }) : null),
      el("td", { class: "valor", textContent: brl(d.saldo) }),
      el("td", { class: "valor", textContent: d.juros_mes == null ? "não sei" : pct(d.juros_mes) }),
      el("td", { class: "valor", textContent: d.parcela ? brl(d.parcela) : "–" }),
      el("td", { class: "acoes" },
        el("button", { class: "discreto", textContent: "✎", title: "Editar ou atualizar o valor", "aria-label": `Editar ${d.nome}`, onclick: () => dialogo(d) }),
        el("button", { class: "discreto perigo", textContent: "✕", title: "Excluir", "aria-label": `Excluir ${d.nome}`, onclick: async () => {
          if (!confirm(`Excluir “${d.nome}” do plano? Se você quitou, prefira editar e pôr o valor em zero.`)) return;
          try { await api(`/api/dividas/${d.id}`, { metodo: "DELETE" }); } catch (e) { return toast(e.message); }
          mudou();
        } })));
  }

  function avisos({ dividas, resumo: s }) {
    const lista = [
      dividas.some((d) => d.saldo > 0 && d.naoCobreJuros) ? "Comece renegociando as dívidas em que a parcela não cobre os juros: com a taxa atual, boa parte do que você paga vira juros." : null,
      dividas.some((d) => d.saldo > 0 && d.atrasada) ? "Há dívida atrasada: o plano não soma multa de atraso. Peça ao credor o valor atualizado." : null,
      s.semJuros ? `${s.semJuros} dívida(s) sem os juros informados entram como 0%, então o prazo real pode ser maior.` : null,
      s.semFixo ? `${s.semFixo} parcela(s) sem fixo ligado. Se elas não estiverem em Fixos, o limite por dia fica alto demais.` : null,
    ].filter(Boolean);
    return lista.length ? el("ul", { class: "sub", style: { paddingLeft: "18px" } }, lista.map((t) => el("li", { textContent: t }))) : null;
  }

  function planos({ planos: p }) {
    const campo = el("input", { type: "text", inputMode: "decimal", value: Number(extra).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) });
    const opcoes = [
      ["Como está hoje", "cada dívida só com a própria parcela", p.comoEsta],
      ["Maior juro primeiro", "costuma pagar menos juros", p.juros],
      ["Menor dívida primeiro", "a primeira termina mais cedo", p.saldo],
    ];
    const melhor = p.juros.meses != null && p.saldo.meses != null && p.juros.totalJuros !== p.saldo.totalJuros
      ? `Pagar ${p.juros.totalJuros < p.saldo.totalJuros ? "o maior juro" : "a menor dívida"} primeiro economiza ${brl(Math.abs(p.saldo.totalJuros - p.juros.totalJuros))} em juros.` : null;
    const ordem = p.juros.meses != null ? p.juros.quitacoes : [];
    return el("div", { style: { marginTop: "18px" } },
      el("h3", { textContent: "Quando você termina" }),
      el("form", { class: "form-linha", onsubmit: (ev) => {
        ev.preventDefault();
        const v = lerValor(campo.value.trim() || "0");
        if (!(Number(v) >= 0)) return toast("Informe um valor em reais, zero ou maior.");
        extra = v;
        localStorage.setItem(CHAVE_EXTRA, v);
        carregar();
      } },
        el("label", { class: "campo" }, "Quanto a mais por mês (R$)", campo),
        el("button", { type: "submit", textContent: "Recalcular" })),
      el("div", { style: { overflowX: "auto" } }, el("table", {},
        el("thead", {}, el("tr", {}, ["Plano", "Termina em", "Juros no total"].map((h, i) => el("th", { class: i ? "valor" : "", textContent: h })))),
        el("tbody", {}, opcoes.map(([nome, dica, x]) => el("tr", {},
          el("td", {}, el("b", { textContent: nome }), el("div", { class: "sub", textContent: dica })),
          el("td", { class: `valor ${x.meses == null ? "neg" : ""}` }, x.meses == null ? "não termina" : mesCurto(x.termina),
            x.meses == null ? null : el("div", { class: "sub", textContent: duracao(x.meses) })),
          el("td", { class: "valor", textContent: x.meses == null ? "–" : brl(x.totalJuros) })))))),
      melhor ? el("p", { textContent: melhor }) : null,
      ordem.length > 1 ? el("p", { class: "sub", textContent: `Pelo maior juro: ${ordem.map((q) => `${q.nome} (${mesCurto(q.competencia)})`).join(" → ")}.` }) : null,
      el("p", { class: "sub", textContent: "Nas duas ordens, a parcela da dívida quitada passa a reforçar a próxima. O cálculo começa no mês que vem e supõe juros iguais até o fim. É uma estimativa: confirme os valores com o credor." }));
  }

  function mudou() {
    carregar();
    aoMudar();
  }

  async function dialogo(d = {}) {
    let fixos;
    try { fixos = await api("/api/recorrentes"); } catch (e) { return toast(e.message); }
    const num = (v) => (v == null ? "" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 4, useGrouping: false }));
    const nome = el("input", { required: true, maxLength: 80, value: d.nome ?? "", placeholder: "ex.: Cartão, empréstimo" });
    const saldo = el("input", { required: true, type: "text", inputMode: "decimal", value: num(d.saldo), placeholder: "0,00" });
    const juros = el("input", { type: "text", inputMode: "decimal", value: num(d.juros_mes), placeholder: "vazio = não sei" });
    const parcela = el("input", { type: "text", inputMode: "decimal", value: d.parcela ? num(d.parcela) : "", placeholder: "0,00" });
    const fixo = el("select", {}, el("option", { value: "", textContent: "Nenhum" }),
      fixos.filter((f) => f.tipo === "gasto" && (f.ativo || f.id === d.recorrente_id)).map((f) => el("option", { value: String(f.id), textContent: `${f.nome} · ${brl(f.valor_previsto)}`, selected: f.id === d.recorrente_id })));
    const atrasada = el("input", { type: "checkbox", checked: d.atrasada ?? false });
    const folha = el("input", { type: "checkbox", checked: d.desconto_folha ?? false });
    const semFixo = () => { fixo.disabled = folha.checked; if (folha.checked) fixo.value = ""; };
    folha.addEventListener("change", semFixo);
    semFixo();
    const obs = el("input", { maxLength: 300, value: d.observacao ?? "", placeholder: "opcional; não anote senhas" });
    const erro = el("div", { class: "erro", hidden: true });
    const dlg = el("dialog", {}, el("form", { onsubmit: async (ev) => {
      ev.preventDefault();
      const v = (c) => (c.value.trim() ? lerValor(c.value) : null);
      try {
        await api(d.id ? `/api/dividas/${d.id}` : "/api/dividas", { metodo: d.id ? "PUT" : "POST", corpo: {
          nome: nome.value, saldo: v(saldo), juros_mes: juros.value.trim() ? juros.value.replace("%", "").trim() : null, parcela: v(parcela),
          recorrente_id: fixo.value || null, atrasada: atrasada.checked, desconto_folha: folha.checked, observacao: obs.value } });
        dlg.close();
        mudou();
      } catch (e) {
        erro.textContent = e.message;
        erro.hidden = false;
      }
    } },
      el("h3", { textContent: d.id ? "Editar dívida" : "Nova dívida" }),
      el("label", { class: "campo" }, "Nome", nome),
      el("div", { class: "linha" }, el("label", { class: "campo" }, "Valor para quitar hoje (R$)", saldo), el("label", { class: "campo" }, "Juros ao mês (%)", juros)),
      el("div", { class: "linha" }, el("label", { class: "campo" }, "Parcela por mês (R$)", parcela), el("label", { class: "campo" }, "Fixo que já paga essa parcela", fixo)),
      el("label", { class: "check" }, folha, "Descontada do salário (consignado)"),
      el("label", { class: "check" }, atrasada, "Está atrasada"),
      el("label", { class: "campo" }, "Observação", obs),
      erro,
      el("div", { class: "rodape" },
        el("button", { type: "button", textContent: "Cancelar", onclick: () => dlg.close() }),
        el("button", { type: "submit", class: "primario", textContent: "Salvar" }))));
    dlg.addEventListener("close", () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
  }

  return { painel, carregar };
}
