// Visão geral: saldos, resumo do mês, gastos por categoria e alertas.
import { api, brl, dataBR, el } from "../util.js";
import { atualizarAlertas } from "../app.js";

export async function telaVisao(raiz) {
  const [r, alertas, fixos, proj] = await Promise.all([
    api("/api/resumo"), api("/api/alertas"), api("/api/fixos"), api("/api/projecao?meses=1").catch(() => null),
  ]);

  if (!r.contas.length) {
    raiz.append(el("div", { class: "painel" }, el("div", { class: "vazio", textContent: "Nenhuma conta ainda. Clique em “Sincronizar” para importar os dados da Pluggy." })));
    return;
  }

  // Saldos
  raiz.append(el("div", { class: "grade" }, r.contas.map((c) =>
    el("a", { class: "cartao", href: `#/extrato/conta=${encodeURIComponent(c.id)}`, style: { textDecoration: "none", color: "inherit" } },
      el("div", { class: "rotulo", textContent: c.tipo === "CREDIT" ? `${c.nome} · fatura atual` : c.nome }),
      el("div", { class: "numero", textContent: brl(c.saldo) }),
      el("div", { class: "extra", textContent: c.tipo === "CREDIT"
        ? (c.limite_disponivel != null ? `Limite disponível ${brl(c.limite_disponivel)}` : "")
        : `Conta ${c.numero ?? ""}` }))),
    proj ? el("a", { class: "cartao", href: "#/projecoes", style: { textDecoration: "none", color: "inherit" } },
      el("div", { class: "rotulo", textContent: "Saldo previsto no fim do mês" }),
      el("div", { class: `numero ${proj.mes.saldoFimMes < 0 ? "neg" : "pos"}`, textContent: brl(proj.mes.saldoFimMes) }),
      el("div", { class: "extra", textContent: `gastos variáveis: ${brl(proj.mes.gastoVariavelNoMes)} até agora, média ${brl(proj.premissas.gastoVariavelMedio)}/mês` })) : null));

  // Mês atual
  const mesNome = new Date().toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  const resultado = r.mes.entradas - r.mes.saidas;
  raiz.append(el("div", { class: "grade" },
    cartaoNumero(`Entradas em ${mesNome}`, brl(r.mes.entradas), "pos"),
    cartaoNumero(`Saídas em ${mesNome}`, brl(r.mes.saidas), "neg"),
    cartaoNumero("Resultado do mês", brl(resultado), resultado >= 0 ? "pos" : "neg",
      "Não conta pagamento de fatura, investimentos e transferências entre contas próprias",
      r.mes.entradas > 0 ? `taxa de poupança até agora ${((resultado / r.mes.entradas) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : null),
    cartaoFixos(fixos.resumo)));

  // Categorias + alertas
  const maior = Math.max(...r.categoriasMes.map((c) => c.total), 1);
  const painelCat = el("section", { class: "painel" },
    el("h2", {}, "Para onde foi o dinheiro este mês", el("a", { href: "#/extrato", class: "sub", textContent: "Ver extrato →" })),
    r.categoriasMes.length
      ? r.categoriasMes.map((c) => el("a", {
          class: "barra-cat", style: { textDecoration: "none", color: "inherit" },
          href: `#/extrato/categoria=${c.id ?? "sem"}&periodo=mes`,
        },
          el("span", { class: "nome", textContent: `${c.icone ?? ""} ${c.nome}`.trim() }),
          el("div", { class: "trilho" }, el("div", { style: { width: `${(c.total / maior) * 100}%`, background: c.cor } })),
          el("span", { class: "valor neg", style: { textAlign: "right" }, textContent: brl(c.total) })))
      : el("div", { class: "vazio", textContent: "Nenhum gasto neste mês ainda." }));

  const listaAlertas = el("div");
  const painelAlertas = el("section", { class: "painel" },
    el("h2", {}, "Gastos detectados",
      el("button", { textContent: "Marcar como vistos", onclick: async () => {
        renderAlertas(await api("/api/alertas/lidos", { metodo: "POST" }));
        atualizarAlertas();
      } })),
    listaAlertas);

  function renderAlertas(m) {
    listaAlertas.replaceChildren();
    if (m.ultimaSincronizacao?.erro) listaAlertas.append(el("div", { class: "erro", textContent: "Última sincronização falhou: " + m.ultimaSincronizacao.erro }));
    if (!m.alertas.length) {
      listaAlertas.append(el("div", { class: "vazio", textContent: "Nenhum gasto novo ainda. Os alertas aparecem aqui a cada sincronização." }));
      return;
    }
    for (const a of m.alertas.slice(0, 15)) {
      listaAlertas.append(el("div", { class: "alerta" + (a.lido ? "" : " novo") },
        el("div", { class: "info" }, a.titulo, el("div", { class: "sub", textContent: detalheAlerta(a) })),
        el("div", { class: a.tipo === "gasto_novo" ? "neg" : "", textContent: (a.tipo === "gasto_novo" ? "−" : "") + brl(a.valor) })));
    }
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
  if (a.tipo === "duplicado") return `Possível duplicidade · ${dataBR(d.outra_data)} e ${dataBR(d.data)}`;
  if (a.tipo === "assinatura_nova") return `Primeira cobrança · ${dataBR(d.data)}`;
  if (a.tipo === "aumento_preco") return `Antes ${brl(d.anterior)} (+${d.variacao_pct}%) · ${dataBR(d.data)}`;
  if (a.tipo === "gasto_atipico") return `O normal da categoria é ~${brl(d.normal)} · ${dataBR(d.data)}`;
  if (a.tipo === "orcamento") return `Limite ${brl(d.limite)} · ${d.pct}% usado`;
  if (a.tipo === "valor_diferente") return `Fixo · previsto ${brl(d.previsto)} (${d.variacao_pct > 0 ? "+" : ""}${d.variacao_pct}%) · ${dataBR(d.data)}`;
  return `${d.conta ?? ""} · ${dataBR(d.data)}`;
}

function cartaoFixos(r) {
  const card = el("a", { class: "cartao", href: "#/fixos", style: { textDecoration: "none", color: "inherit" } },
    el("div", { class: "rotulo", textContent: "Fixos ainda a pagar este mês" }),
    el("div", { class: `numero ${r.qtdAtrasados ? "neg" : ""}`, textContent: brl(r.gastosPendentes + r.parcelasCartao) }),
    el("div", { class: "extra", textContent: r.gastosPrevistos || r.ganhosPrevistos
      ? `${r.qtdPendentes} pendente(s)${r.qtdAtrasados ? ` · ${r.qtdAtrasados} atrasado(s)` : ""}`
      : "Cadastre seus fixos →" }));
  return card;
}
