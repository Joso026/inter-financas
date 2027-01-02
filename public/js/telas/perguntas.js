// Perguntas prontas, respondidas com os lançamentos do painel. Sem IA: nenhum dado sai daqui.
import { api, brl, el, opcoesCategorias, trocar } from "../util.js";

const nomeMes = (m) => { const s = new Date(`${m}-01T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" }); return s.charAt(0).toUpperCase() + s.slice(1); };
function ultimosMeses(n) {
  const h = new Date();
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(h.getFullYear(), h.getMonth() - i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
}

export async function telaPerguntas(raiz, params) {
  const [perguntas, categorias, contas] = await Promise.all([api("/api/perguntas"), api("/api/categorias"), api("/api/contas")]);
  let escolhida = perguntas.find((p) => p.id === params.get("p")) ?? null;
  let pedido = 0;

  const mes = el("select", {}, ultimosMeses(13).map((m) => el("option", { value: m, textContent: nomeMes(m), selected: m === params.get("mes") })));
  const conta = el("select", {}, el("option", { value: "", textContent: "Contas do dia a dia" }),
    contas.map((c) => el("option", { value: c.id, textContent: c.nome, selected: c.id === params.get("conta") })));
  const cat = el("select", {}, el("option", { value: "", textContent: "Todas" }),
    opcoesCategorias(categorias.filter((c) => c.tipo !== "ganho"), params.get("categoria")),
    el("option", { value: "sem", textContent: "Sem categoria", selected: params.get("categoria") === "sem" }));
  const campoCat = el("label", { class: "campo" }, "Categoria", cat);
  const lista = el("div", { class: "perguntas" });
  const resposta = el("section", { class: "painel", "aria-live": "polite" });

  raiz.append(el("section", { class: "painel" },
    el("h2", {}, "O que você quer saber?"),
    el("div", { class: "filtros" }, el("label", { class: "campo" }, "Mês", mes), contas.length > 1 ? el("label", { class: "campo" }, "Conta", conta) : null, campoCat),
    lista), resposta);

  for (const s of [mes, conta, cat]) s.addEventListener("change", perguntar);

  function pintar() {
    trocar(lista, perguntas.map((p) => el("button", { type: "button", class: p === escolhida ? "ativo" : "", "aria-pressed": String(p === escolhida),
      textContent: p.titulo, onclick: () => { escolhida = p; perguntar(true); } })));
    campoCat.hidden = !escolhida || escolhida.categoria === "nao";
  }

  async function perguntar(rolar) {
    pintar();
    if (!escolhida) return trocar(resposta, el("div", { class: "vazio", textContent: "Escolha uma pergunta. A resposta sai dos seus lançamentos, sem IA, e nenhum dado sai do painel." }));
    const q = new URLSearchParams({ mes: mes.value });
    if (conta.value) q.set("conta", conta.value);
    if (escolhida.categoria !== "nao" && cat.value) q.set("categoria", cat.value);
    // Guarda a pergunta no endereço: ao voltar do Extrato, a mesma resposta aparece.
    history.replaceState(null, "", `#/perguntas/p=${escolhida.id}&${q}`);
    const titulo = el("h2", {}, escolhida.titulo);
    if (escolhida.categoria === "obrigatoria" && !cat.value) return trocar(resposta, titulo, el("p", { textContent: "Escolha a categoria acima." }));
    const meu = ++pedido;
    try {
      const r = await api(`/api/perguntas/${escolhida.id}?${q}`);
      if (meu !== pedido) return; // outra pergunta foi feita enquanto esta carregava
      trocar(resposta, titulo,
        el("p", { class: "resposta", textContent: r.frase }),
        r.filtro ? el("p", {}, el("a", { href: r.filtro, textContent: "Ver os lançamentos no Extrato →" })) : null,
        r.secoes.map(secao),
        r.notas.map((n) => el("p", { class: "sub", textContent: n })));
      if (rolar === true && resposta.getBoundingClientRect().top > innerHeight * 0.6) resposta.scrollIntoView({ behavior: "smooth" });
    } catch (e) {
      if (meu === pedido) trocar(resposta, titulo, el("div", { class: "erro", textContent: e.message }));
    }
  }

  const secao = (s) => el("div", {}, el("h3", { textContent: s.titulo }),
    el("table", {}, el("tbody", {}, s.linhas.map((l) => el("tr", {},
      el("td", {}, l.filtro ? el("a", { href: l.filtro, style: { color: "inherit" }, textContent: l.rotulo }) : l.rotulo, l.sub ? el("div", { class: "sub", textContent: l.sub }) : null),
      el("td", { class: "valor", textContent: l.sinal ? `${l.valor > 0 ? "+" : "−"}${brl(Math.abs(l.valor))}` : brl(l.valor) }))))));

  await perguntar();
}
