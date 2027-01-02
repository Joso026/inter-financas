// Fixos: mês com status de cada gasto/ganho fixo, sugestões, cadastro e parcelas futuras.
import { api, brl, dataBR, el, iso, toast, trocar } from "../util.js";
import { telaAssinaturas } from "./assinaturas.js";
import { abrirDialogoFixo, abrirDialogoPagamento } from "../dialogo-fixo.js";

const SITUACAO = {
  pago: { rotulo: "Pago", classe: "ok", icone: "✓" },
  a_vencer: { rotulo: "A vencer", classe: "aguarda", icone: "⏳" },
  atrasado: { rotulo: "Atrasado", classe: "atrasado", icone: "!" },
  ignorado: { rotulo: "Ignorado", classe: "ignorado", icone: "–" },
};
const nomeMes = (comp) => new Date(`${comp}T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
const deslocar = (comp, n) => {
  const d = new Date(`${comp}T12:00:00`);
  d.setMonth(d.getMonth() + n, 1);
  return d.toISOString().slice(0, 7);
};

export async function telaFixos(raiz, params) {
  const aba = params.get("aba") === "assinaturas" ? "assinaturas" : "mes";
  raiz.append(el("nav", { class: "abas", "aria-label": "Seções de Fixos" },
    [["mes", "Fixos do mês", "#/fixos"], ["assinaturas", "Assinaturas", "#/fixos/aba=assinaturas"]].map(([k, rotulo, href]) =>
      el("a", { href, class: k === aba ? "ativa" : "", "aria-current": k === aba ? "page" : null, textContent: rotulo }))));
  if (aba === "assinaturas") return telaAssinaturas(raiz);
  const [categorias, contas] = await Promise.all([api("/api/categorias"), api("/api/contas")]);
  let competencia = params.get("mes") ?? iso(new Date()).slice(0, 7);

  const topo = el("section", { class: "painel" });
  const cartoes = el("div", { class: "grade" });
  const painelMes = el("section", { class: "painel" });
  const painelSugestoes = el("section", { class: "painel" });
  const painelCadastro = el("section", { class: "painel" });
  const painelParcelas = el("section", { class: "painel" });
  raiz.append(topo, cartoes, painelMes, painelSugestoes, el("div", { class: "duas-colunas" }, painelCadastro, painelParcelas));

  const novoFixo = async (fixo = {}) => {
    if (await abrirDialogoFixo({ fixo, categorias, contas })) tudo();
  };

  // ── Mês ──
  async function carregarMes() {
    const m = await api(`/api/fixos?competencia=${competencia}`);
    const r = m.resumo;
    trocar(topo, el("div", { style: { display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" } },
      el("button", { textContent: "◀", title: "Mês anterior", onclick: () => { competencia = deslocar(m.competencia, -1); carregarMes(); } }),
      el("h2", { style: { margin: 0, fontSize: "18px", textTransform: "capitalize", minWidth: "170px", textAlign: "center" }, textContent: nomeMes(m.competencia) }),
      el("button", { textContent: "▶", title: "Próximo mês", onclick: () => { competencia = deslocar(m.competencia, 1); carregarMes(); } }),
      el("span", { style: { flex: "1" } }),
      el("button", { textContent: "Conciliar agora", title: "Procura no extrato os pagamentos dos fixos pendentes", onclick: async () => {
        const x = await api("/api/fixos/conciliar", { metodo: "POST" });
        toast(`${x.conciliadas} lançamento(s) conciliado(s).`);
        tudo();
      } }),
      el("button", { class: "primario", textContent: "+ Novo fixo", onclick: () => novoFixo() })));

    const sobra = r.ganhosPrevistos - r.gastosPrevistos - r.parcelasCartao;
    trocar(cartoes,
      cartao("Ganhos fixos", brl(r.ganhosRecebidos), `de ${brl(r.ganhosPrevistos)} previstos`, "pos"),
      cartao("Gastos fixos", brl(r.gastosPagos), `de ${brl(r.gastosPrevistos)} previstos`, "neg"),
      cartao("Ainda a pagar", brl(r.gastosPendentes + r.parcelasCartao),
        `${r.qtdPendentes} fixo(s) pendente(s)${r.parcelasCartao ? ` + ${brl(r.parcelasCartao)} em parcelas` : ""}${r.qtdAtrasados ? ` · ${r.qtdAtrasados} atrasado(s)` : ""}`,
        r.qtdAtrasados ? "neg" : ""),
      cartao("Sobra prevista", brl(sobra), "ganhos fixos − gastos fixos − parcelas", sobra >= 0 ? "pos" : "neg"));

    if (!m.ocorrencias.length) {
      trocar(painelMes, el("h2", {}, "Fixos do mês"),
        el("div", { class: "vazio", textContent: "Nenhum fixo neste mês. Cadastre os seus ou use as sugestões abaixo." }));
      return;
    }
    renderMes(m);
  }

  // Filtros do mês: situação e tipo (ficam lembrados neste navegador).
  const filtro = { situacao: localStorage.getItem("fixosSituacao") ?? "todas", tipo: localStorage.getItem("fixosTipo") ?? "todos" };
  const SITUACOES = [["todas", "Todas"], ["abertos", "Em aberto"], ["atrasado", "Atrasados"], ["a_vencer", "A vencer"], ["pago", "Pagos"], ["ignorado", "Ignorados"]];
  const TIPOS = [["todos", "Ganhos e gastos"], ["ganho", "Só ganhos"], ["gasto", "Só gastos"]];
  let ultimoMes = null;

  function renderMes(m) {
    ultimoMes = m;
    const passa = (o) =>
      (filtro.tipo === "todos" || o.tipo === filtro.tipo) &&
      (filtro.situacao === "todas" || (filtro.situacao === "abertos" ? o.status === "pendente" : o.situacao === filtro.situacao));
    const chips = (lista, chave, contar) => el("div", { class: "atalhos" }, lista.map(([k, rotulo]) =>
      el("button", { type: "button", class: filtro[chave] === k ? "ativo" : "", textContent: contar ? `${rotulo} (${contar(k)})` : rotulo, onclick: () => {
        filtro[chave] = k;
        localStorage.setItem(chave === "situacao" ? "fixosSituacao" : "fixosTipo", k);
        renderMes(ultimoMes);
      } })));
    const contarSituacao = (k) => m.ocorrencias.filter((o) =>
      (filtro.tipo === "todos" || o.tipo === filtro.tipo) &&
      (k === "todas" || (k === "abertos" ? o.status === "pendente" : o.situacao === k))).length;

    const grupo = (tipo, titulo) => {
      const itens = m.ocorrencias.filter((o) => o.tipo === tipo && passa(o));
      if (!itens.length) return [];
      return [
        el("tr", {}, el("th", { colSpan: 6, textContent: titulo, style: { paddingTop: "18px", color: "var(--texto)" } })),
        ...itens.map(linhaOcorrencia),
      ];
    };
    const linhas = [...grupo("ganho", "Ganhos"), ...grupo("gasto", "Gastos")];
    trocar(painelMes,
      el("h2", {}, "Fixos do mês"),
      el("div", { style: { display: "flex", gap: "10px", flexWrap: "wrap", marginBottom: "6px" } },
        chips(SITUACOES, "situacao", contarSituacao), chips(TIPOS, "tipo")),
      linhas.length
        ? el("table", {},
            el("thead", {}, el("tr", {}, ["Situação", "Fixo", "Vencimento", "Lançamento", "Valor", ""].map((h, i) =>
              el("th", { textContent: h, class: i === 4 ? "valor" : "" })))),
            el("tbody", {}, ...linhas))
        : el("div", { class: "vazio", textContent: "Nenhum fixo com esses filtros neste mês." }));
  }

  function linhaOcorrencia(o) {
    const s = SITUACAO[o.situacao];
    const variacao = o.valor_real != null ? (o.valor_real - o.valor_previsto) / o.valor_previsto : 0;
    const acoes = el("td", { class: "acoes" });
    if (o.status === "pendente") {
      acoes.append(
        el("button", { class: "discreto", textContent: o.tipo === "gasto" ? "Marcar pago" : "Marcar recebido", onclick: async () => {
          if (await abrirDialogoPagamento(o)) tudo();
        } }),
        el("button", { class: "discreto", textContent: "Ignorar", title: "Não haverá este mês", onclick: async () => {
          await api(`/api/ocorrencias/${o.id}/ignorar`, { metodo: "POST" });
          tudo();
        } }));
    } else {
      acoes.append(el("button", { class: "discreto", textContent: "Desfazer", title: "Volta para pendente e tenta conciliar de novo", onclick: async () => {
        await api(`/api/ocorrencias/${o.id}/reabrir`, { metodo: "POST" });
        tudo();
      } }));
    }
    return el("tr", {},
      el("td", {}, el("span", { class: `status ${s.classe}` }, `${s.icone} ${s.rotulo}`)),
      el("td", {}, el("b", { textContent: o.nome }),
        o.categoria_nome ? el("div", { class: "sub", textContent: `${o.categoria_icone ?? ""} ${o.categoria_nome}` }) : null),
      el("td", { textContent: dataBR(o.vencimento) }),
      el("td", { class: "sub" }, o.transacao_descricao
        ? `${dataBR(o.transacao_data)} · ${o.transacao_descricao}`
        : o.status === "pago" ? "pago sem lançamento vinculado" : o.padrao_descricao ? "" : "sem texto de identificação"),
      el("td", { class: "valor" },
        el("div", { textContent: brl(o.valor_real ?? o.valor_previsto), class: o.status === "pago" ? (o.tipo === "gasto" ? "neg" : "pos") : "sub" }),
        o.valor_real != null && Math.abs(variacao) > 0.005
          ? el("div", { class: "sub", textContent: `previsto ${brl(o.valor_previsto)} (${variacao > 0 ? "+" : ""}${Math.round(variacao * 100)}%)` })
          : null),
      acoes);
  }

  // ── Sugestões ──
  async function carregarSugestoes() {
    const lista = await api("/api/sugestoes-fixos");
    painelSugestoes.hidden = !lista.length;
    if (!lista.length) return;
    trocar(painelSugestoes,
      el("h2", {}, `Sugestões de fixos (${lista.length})`),
      el("p", { class: "sub", style: { marginTop: 0 }, textContent: "Lançamentos que se repetem todo mês com valor parecido. Cadastre os que são mesmo fixos." }),
      el("table", {}, el("tbody", {}, lista.map((s) => el("tr", { title: s.exemplos.map((e) => `${dataBR(e.data)} ${e.descricao} ${brl(e.valor)}`).join("\n") },
        el("td", {}, el("b", { textContent: s.nome }), el("div", { class: "sub", textContent: s.exemplos[0]?.descricao })),
        el("td", { class: "sub", textContent: `${s.tipo === "gasto" ? "Gasto" : "Ganho"} · todo dia ~${s.dia} · em ${s.meses} meses` }),
        el("td", { class: "sub", textContent: s.categoria_nome ?? "" }),
        el("td", { class: "valor " + (s.tipo === "gasto" ? "neg" : "pos"), textContent: brl(s.valor) }),
        el("td", { class: "acoes" },
          el("button", { class: "discreto", textContent: "Cadastrar", onclick: () => novoFixo({
            tipo: s.tipo, nome: s.nome, valor_previsto: s.valor, dia: s.dia, categoria_id: s.categoria_id, padrao_descricao: s.chave.split("|")[1],
          }) }),
          el("button", { class: "discreto", textContent: "Não é fixo", onclick: async () => {
            await api("/api/sugestoes-fixos/ignorar", { metodo: "POST", corpo: { chave: s.chave } });
            carregarSugestoes();
          } })))))));
  }

  // ── Cadastro ──
  async function carregarCadastro() {
    const lista = await api("/api/recorrentes");
    trocar(painelCadastro,
      el("h2", {}, "Cadastro de fixos", el("button", { textContent: "+ Novo fixo", onclick: () => novoFixo() })),
      lista.length
        ? el("table", {}, el("tbody", {}, lista.map((f) => el("tr", { style: f.ativo ? {} : { opacity: ".5" } },
            el("td", {}, el("b", { textContent: f.nome }),
              el("div", { class: "sub", textContent: [
                f.frequencia === "anual" ? `anual, dia ${f.dia}/${String(f.mes).padStart(2, "0")}` : `todo dia ${f.dia}`,
                f.padrao_descricao ? `“${f.padrao_descricao}”` : "conciliação manual",
                f.ativo ? null : "inativo",
              ].filter(Boolean).join(" · ") })),
            el("td", { class: "valor " + (f.tipo === "gasto" ? "neg" : "pos"), textContent: brl(f.valor_previsto) }),
            el("td", { class: "acoes" },
              el("button", { class: "discreto", textContent: "✎", title: "Editar", onclick: () => novoFixo(f) }),
              el("button", { class: "discreto perigo", textContent: "✕", title: "Excluir", onclick: async () => {
                if (!confirm(`Excluir “${f.nome}”? O histórico de pagamentos dele também será apagado (os lançamentos do extrato continuam).`)) return;
                await api(`/api/recorrentes/${f.id}`, { metodo: "DELETE" });
                tudo();
              } }))))))
        : el("div", { class: "vazio", textContent: "Nenhum fixo cadastrado ainda." }));
  }

  // ── Parcelas ──
  async function carregarParcelas() {
    const p = await api("/api/parcelas");
    trocar(painelParcelas, el("h2", {}, "Parcelas futuras do cartão"));
    if (!p.compras.length) {
      painelParcelas.append(el("div", { class: "vazio", textContent: "Nenhuma compra parcelada em aberto. (Se você tem cartão do Inter, confira se ele está incluído no compartilhamento do Meu Pluggy.)" }));
      return;
    }
    painelParcelas.append(
      el("div", { class: "atalhos", style: { marginBottom: "10px" } }, p.porMes.slice(0, 12).map((m) =>
        el("span", { class: "chip", style: { cursor: "default" } }, `${nomeMes(m.competencia).replace(" de ", "/")}: ${brl(m.total)}`))),
      el("table", {}, el("tbody", {}, p.compras.map((c) => el("tr", {},
        el("td", {}, c.descricao, el("div", { class: "sub", textContent: `${c.conta_nome} · parcela ${c.parcela_atual}/${c.parcelas_total} · faltam ${c.restantes}` })),
        el("td", { class: "valor neg" }, brl(c.valor_parcela), el("div", { class: "sub", textContent: `restam ${brl(c.total_restante)}` })))))));
  }

  function tudo() {
    return Promise.all([carregarMes(), carregarSugestoes(), carregarCadastro(), carregarParcelas()]).catch((e) => toast(e.message));
  }
  await tudo();
}

function cartao(rotulo, valor, extra, classe) {
  return el("div", { class: "cartao" },
    el("div", { class: "rotulo", textContent: rotulo }),
    el("div", { class: `numero ${classe}`, textContent: valor }),
    el("div", { class: "extra", textContent: extra }));
}
