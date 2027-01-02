// Visão geral: saldos, resumo do mês, gastos por categoria e alertas.
import { api, brl, dataBR, el, trocar } from "../util.js";
import { atualizarAlertas } from "../app.js";
import { painelLimite, painelVencer, painelSemana } from "../painel-limite.js";

const maiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const nomeMes = (comp) => new Date(`${comp.slice(0, 7)}-15T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
const mesHoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const deslocarMes = (mes, n) => {
  const d = new Date(`${mes}-15T12:00:00`);
  d.setMonth(d.getMonth() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const irPara = (mes) => (location.hash = mes === mesHoje() ? "#/visao" : `#/visao/mes=${mes}`);

export async function telaVisao(raiz, params = new URLSearchParams()) {
  // Mês escolhido (fica no endereço: #/visao/mes=AAAA-MM). Saldos e alertas são sempre os de hoje.
  const hoje = mesHoje();
  const pedido = params.get("mes");
  const mes = pedido && /^\d{4}-\d{2}$/.test(pedido) ? pedido : hoje;
  const atual = mes === hoje;
  const passado = mes < hoje;
  const mesesAFrente = passado ? 0 : (Number(mes.slice(0, 4)) - Number(hoje.slice(0, 4))) * 12 + Number(mes.slice(5)) - Number(hoje.slice(5));

  const [r, alertas, fixos, proj, fechamentos, lim] = await Promise.all([
    api(`/api/resumo?competencia=${mes}`), api("/api/alertas"), api(`/api/fixos?competencia=${mes}`),
    passado ? null : api(`/api/projecao?meses=${Math.min(24, Math.max(1, mesesAFrente))}`).catch(() => null),
    passado ? api("/api/fechamentos").catch(() => []) : [],
    atual ? api("/api/limite").catch(() => null) : null,
  ]);

  if (!r.contas.length) {
    raiz.append(el("div", { class: "painel" }, el("div", { class: "vazio", textContent: "Nenhuma conta ainda. Clique em “Sincronizar” para importar os dados da Pluggy." })));
    return;
  }

  // ── Seletor de mês ──
  const nome = maiuscula(nomeMes(mes));
  const temFechamento = fechamentos.some((f) => f.competencia.slice(0, 7) === mes);
  raiz.append(el("section", { class: "painel", style: { padding: "12px 16px" } },
    el("div", { style: { display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" } },
      el("button", { textContent: "◀", title: "Mês anterior", onclick: () => irPara(deslocarMes(mes, -1)) }),
      el("b", { style: { fontSize: "17px", minWidth: "170px", textAlign: "center" }, textContent: nome }),
      el("button", { textContent: "▶", title: "Próximo mês", disabled: mesesAFrente >= 24, onclick: () => irPara(deslocarMes(mes, 1)) }),
      atual ? el("span", { class: "sub", textContent: "mês atual" }) : el("button", { class: "discreto", textContent: "Voltar para o mês atual", onclick: () => irPara(hoje) }),
      el("span", { style: { flex: "1" } }),
      temFechamento ? el("a", { class: "botao", href: "#/plano", textContent: "Ver fechamento do mês" }) : null,
      !atual ? el("span", { class: "sub", textContent: passado ? "Saldos da conta e alertas são de hoje." : "Mês futuro: valores previstos pela projeção." }) : null)));

  // ── Quanto posso gastar e o que vence (só faz sentido no mês atual) ──
  if (lim) raiz.append(el("div", { class: "duas-colunas" }, painelLimite(lim), painelVencer(lim)), painelSemana(lim.semana));

  // ── Saldos (sempre de hoje) + saldo do mês escolhido ──
  let cartaoSaldoMes = null;
  if (passado && r.saldoFimMes != null) {
    cartaoSaldoMes = el("a", { class: "cartao", href: "#/projecoes", style: { textDecoration: "none", color: "inherit" } },
      el("div", { class: "rotulo", textContent: `Saldo no fim de ${nomeMes(mes)}` }),
      el("div", { class: `numero ${r.saldoFimMes < 0 ? "neg" : ""}`, textContent: brl(r.saldoFimMes) }),
      el("div", { class: "extra", textContent: "real, reconstruído pelo extrato" }));
  } else if (atual && proj) {
    cartaoSaldoMes = el("a", { class: "cartao", href: "#/projecoes", style: { textDecoration: "none", color: "inherit" } },
      el("div", { class: "rotulo", textContent: "Saldo previsto no fim do mês" }),
      el("div", { class: `numero ${proj.mes.saldoFimMes < 0 ? "neg" : "pos"}`, textContent: brl(proj.mes.saldoFimMes) }),
      el("div", { class: "extra", textContent: `gastos variáveis: ${brl(proj.mes.gastoVariavelNoMes)} até agora, média ${brl(proj.premissas.gastoVariavelMedio)}/mês` }));
  } else if (proj) {
    const f = proj.futuro.find((x) => x.competencia.slice(0, 7) === mes);
    if (f) cartaoSaldoMes = el("a", { class: "cartao", href: "#/projecoes", style: { textDecoration: "none", color: "inherit" } },
      el("div", { class: "rotulo", textContent: `Saldo previsto no fim de ${nomeMes(mes)}` }),
      el("div", { class: `numero ${f.saldoFinal < 0 ? "neg" : "pos"}`, textContent: brl(f.saldoFinal) }),
      el("div", { class: "extra", textContent: `previsto: entradas ${brl(f.ganhosFixos + f.ganhosVariaveis)}, saídas ${brl(f.gastosFixos + f.parcelas + f.variaveis)}` }));
  }
  const cartaoConta = (c) =>
    el("a", { class: "cartao", href: `#/extrato/conta=${encodeURIComponent(c.id)}`, style: { textDecoration: "none", color: "inherit" } },
      el("div", { class: "rotulo", textContent: (c.tipo === "CREDIT" ? `${c.nome} · fatura atual` : c.nome) + (atual ? "" : " · hoje") }),
      el("div", { class: "numero", textContent: brl(c.saldo) }),
      el("div", { class: "extra", textContent: c.tipo === "CREDIT"
        ? (c.limite_disponivel != null ? `Limite disponível ${brl(c.limite_disponivel)}` : "")
        : c.origem === "arquivo" ? `extrato importado até ${dataBR(c.extrato_ate)}` : `Conta ${c.numero ?? ""}` }));
  const grupos = [["dia_a_dia", "Para gastar"], ["reserva", "Guardado"], ["acompanhar", "Acompanhadas"]]
    .map(([papel, titulo]) => [titulo, r.contas.filter((c) => c.papel === papel)]).filter(([, l]) => l.length);
  if (grupos.length === 1) raiz.append(el("div", { class: "grade" }, r.contas.map(cartaoConta), cartaoSaldoMes));
  else grupos.forEach(([titulo, lista], i) => {
    const total = lista.filter((c) => c.tipo === "BANK").reduce((s, c) => s + c.saldo, 0);
    raiz.append(el("div", { class: "grupo-contas" },
      el("h2", {}, `${titulo} · ${brl(total)}`, i === 0 ? el("a", { class: "sub", href: "#/contas", textContent: "Gerenciar contas →" }) : null),
      el("div", { class: "grade" }, lista.map(cartaoConta), i === 0 ? cartaoSaldoMes : null)));
  });

  // ── Números do mês escolhido (mês futuro: previstos pela projeção) ──
  const nomeMin = nomeMes(mes);
  const previsto = r.futuro ? proj?.futuro.find((x) => x.competencia.slice(0, 7) === mes) : null;
  const entradas = previsto ? previsto.ganhosFixos + previsto.ganhosVariaveis : r.mes.entradas;
  const saidas = previsto ? previsto.gastosFixos + previsto.parcelas + previsto.variaveis : r.mes.saidas;
  const resultado = entradas - saidas;
  const taxa = entradas > 0 ? ((resultado / entradas) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : null;
  const prev = previsto ? " previstas" : "";
  raiz.append(el("div", { class: "grade" },
    cartaoNumero(`Entradas${prev} em ${nomeMin}`, brl(entradas), "pos", null,
      previsto ? `fixas ${brl(previsto.ganhosFixos)} + variáveis (média) ${brl(previsto.ganhosVariaveis)}` : null),
    cartaoNumero(`Saídas${prev} em ${nomeMin}`, brl(saidas), "neg", null,
      previsto ? `fixas ${brl(previsto.gastosFixos)} · parcelas ${brl(previsto.parcelas)} · variáveis ${brl(previsto.variaveis)}` : null),
    cartaoNumero(previsto ? "Resultado previsto" : "Resultado do mês", brl(resultado), resultado >= 0 ? "pos" : "neg",
      `Não conta investimentos e transferências entre contas próprias${r.contas.some((c) => c.tipo === "CREDIT") ? " nem pagamento de fatura" : ""}`,
      taxa == null ? null : atual ? `taxa de poupança até agora ${taxa}%` : `taxa de poupança${previsto ? " prevista" : ""} ${taxa}%`),
    cartaoFixos(fixos.resumo, { atual, passado, mes })));

  // ── Categorias do mês escolhido + alertas (de hoje) ──
  const fimDoMes = new Date(Number(mes.slice(0, 4)), Number(mes.slice(5)), 0).getDate();
  const soDiaADia = r.contas.some((c) => c.papel !== "dia_a_dia") ? "&conta=dia_a_dia" : "";
  const periodoMes = `periodo=personalizado&de=${mes}-01&ate=${mes}-${String(fimDoMes).padStart(2, "0")}${soDiaADia}`;
  const maior = Math.max(...r.categoriasMes.map((c) => c.total), 1);
  const painelCat = el("section", { class: "painel" },
    el("h2", {}, atual ? "Para onde foi o dinheiro este mês" : `Para onde foi o dinheiro em ${nomeMin}`,
      el("a", { href: `#/extrato/${periodoMes}`, class: "sub", textContent: "Ver extrato →" })),
    r.categoriasMes.length
      ? r.categoriasMes.map((c) => el("a", {
          class: "barra-cat", style: { textDecoration: "none", color: "inherit" },
          href: `#/extrato/categoria=${c.id ?? "sem"}&${periodoMes}&tipo=saida`,
        },
          el("span", { class: "nome", textContent: `${c.icone ?? ""} ${c.nome}`.trim() }),
          el("div", { class: "trilho" }, el("div", { style: { width: `${(c.total / maior) * 100}%`, background: c.cor } })),
          el("span", { class: "valor neg", style: { textAlign: "right" }, textContent: brl(c.total) })))
      : el("div", { class: "vazio", textContent: r.futuro ? "Mês futuro: ainda não há lançamentos." : "Nenhum gasto neste mês." }));

  const listaAlertas = el("div");
  const painelAlertas = el("section", { class: "painel" },
    el("h2", {}, atual ? "Gastos detectados" : "Gastos detectados (hoje)",
      el("button", { textContent: "Marcar como vistos", onclick: async () => {
        renderAlertas(await api("/api/alertas/lidos", { metodo: "POST" }));
        atualizarAlertas();
      } })),
    listaAlertas);

  // Filtro dos alertas (fica lembrado neste navegador).
  const FILTROS_ALERTA = [
    ["todos", "Todos", () => true],
    ["nao_vistos", "Não vistos", (a) => !a.lido],
    ["gastos", "Gastos novos", (a) => a.tipo === "gasto_novo"],
    ["fixos", "Fixos", (a) => a.tipo === "fixo_atrasado" || a.tipo === "fixo_a_vencer" || a.tipo === "valor_diferente"],
    ["avisos", "Avisos", (a) => ["duplicado", "assinatura_nova", "aumento_preco", "gasto_atipico", "orcamento", "conta_nova", "assinatura_cancelada"].includes(a.tipo)],
  ];
  let filtroAlerta = localStorage.getItem("filtroAlertas") ?? "todos";
  let ultimo = alertas;
  const chipsAlerta = el("div", { class: "atalhos", style: { marginBottom: "6px" } });

  function renderAlertas(m) {
    ultimo = m;
    trocar(chipsAlerta, ...FILTROS_ALERTA.map(([k, rotulo, f]) => {
      const n = m.alertas.filter(f).length;
      return el("button", { type: "button", class: filtroAlerta === k ? "ativo" : "", textContent: `${rotulo} (${n})`, onclick: () => {
        filtroAlerta = k;
        localStorage.setItem("filtroAlertas", k);
        renderAlertas(ultimo);
      } });
    }));
    trocar(listaAlertas, chipsAlerta);
    if (m.ultimaSincronizacao?.erro) listaAlertas.append(el("div", { class: "erro", textContent: "Última sincronização falhou: " + m.ultimaSincronizacao.erro }));
    if (m.ultimaSincronizacao?.avisos) listaAlertas.append(el("div", { class: "erro", textContent: "Um banco não atualizou: " + m.ultimaSincronizacao.avisos }));
    const filtro = (FILTROS_ALERTA.find(([k]) => k === filtroAlerta) ?? FILTROS_ALERTA[0])[2];
    const lista = m.alertas.filter(filtro);
    if (!lista.length) {
      listaAlertas.append(el("div", { class: "vazio", textContent: m.alertas.length
        ? "Nenhum alerta com esse filtro."
        : "Nenhum gasto novo ainda. Os alertas aparecem aqui a cada sincronização." }));
      return;
    }
    for (const a of lista.slice(0, 20)) {
      listaAlertas.append(el("div", { class: "alerta" + (a.lido ? "" : " novo") },
        el("div", { class: "info" }, a.titulo, el("div", { class: "sub", textContent: detalheAlerta(a) })),
        el("div", { class: a.tipo === "gasto_novo" ? "neg" : "", textContent: (a.tipo === "gasto_novo" ? "−" : "") + brl(a.valor) })));
    }
    if (lista.length > 20) listaAlertas.append(el("div", { class: "sub", style: { paddingTop: "8px" }, textContent: `Mostrando 20 de ${lista.length}.` }));
  }
  renderAlertas(alertas);

  raiz.append(el("div", { class: "duas-colunas" }, painelCat, painelAlertas));
}

function cartaoNumero(rotulo, valor, classe, dica, extra = null) {
  return el("div", { class: "cartao", title: dica },
    el("div", { class: "rotulo", textContent: rotulo }),
    el("div", { class: `numero ${classe}`, textContent: valor }),
    extra ? el("div", { class: "extra", textContent: extra }) : null);
}

function detalheAlerta(a) {
  const d = a.detalhes ?? {};
  if (a.tipo === "fixo_atrasado") return `Fixo · vencimento ${dataBR(d.vencimento)}`;
  if (a.tipo === "fixo_a_vencer") return `Fixo · vence em ${dataBR(d.vencimento)}`;
  if (a.tipo === "conta_nova") return d.papel === "reserva" ? "Entrou como dinheiro guardado · mude em Contas" : "Entrou só para acompanhar · mude em Contas";
  if (a.tipo === "duplicado") return `Possível duplicidade · ${dataBR(d.outra_data)} e ${dataBR(d.data)}`;
  if (a.tipo === "assinatura_nova") return `Primeira cobrança · ${dataBR(d.data)}`;
  if (a.tipo === "assinatura_cancelada") return `Você marcou para cancelar em ${dataBR(d.decidido_em)} · cobrada em ${dataBR(d.data)}`;
  if (a.tipo === "aumento_preco") return `Antes ${brl(d.anterior)} (+${d.variacao_pct}%) · ${dataBR(d.data)}`;
  if (a.tipo === "gasto_atipico") return `O normal da categoria é ~${brl(d.normal)} · ${dataBR(d.data)}`;
  if (a.tipo === "orcamento") return `Limite ${brl(d.limite)} · ${d.pct}% usado`;
  if (a.tipo === "valor_diferente") return `Fixo · previsto ${brl(d.previsto)} (${d.variacao_pct > 0 ? "+" : ""}${d.variacao_pct}%) · ${dataBR(d.data)}`;
  return `${d.conta ?? ""} · ${dataBR(d.data)}`;
}

function cartaoFixos(r, { atual, passado, mes }) {
  const nome = nomeMes(mes);
  const semFixos = !r.gastosPrevistos && !r.ganhosPrevistos;
  const rotulo = passado ? `Gastos fixos pagos em ${nome}` : atual ? "Fixos ainda a pagar este mês" : `Gastos fixos previstos para ${nome}`;
  const valor = passado ? r.gastosPagos : atual ? r.gastosPendentes + r.parcelasCartao : r.gastosPrevistos + r.parcelasCartao;
  const extra = semFixos ? "Cadastre seus fixos →"
    : passado ? [
        r.gastosPrevistos ? `gastos pagos ${brl(r.gastosPagos)} de ${brl(r.gastosPrevistos)}` : null,
        r.ganhosPrevistos ? `recebidos ${brl(r.ganhosRecebidos)} de ${brl(r.ganhosPrevistos)}` : null,
        r.qtdPendentes ? `${r.qtdPendentes} sem pagamento` : null,
      ].filter(Boolean).join(" · ")
    : `${r.qtdPendentes} pendente(s)${r.qtdAtrasados ? ` · ${r.qtdAtrasados} atrasado(s)` : ""}`;
  return el("a", { class: "cartao", href: atual ? "#/fixos" : `#/fixos/mes=${mes}`, style: { textDecoration: "none", color: "inherit" } },
    el("div", { class: "rotulo", textContent: rotulo }),
    el("div", { class: `numero ${r.qtdAtrasados && !passado ? "neg" : ""}`, textContent: brl(valor) }),
    el("div", { class: "extra", textContent: extra }));
}
