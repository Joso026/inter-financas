// Contas: papel e apelido de cada uma, importação de extrato em arquivo e transferências entre contas.
import { api, brl, dataBR, el, toast } from "../util.js";
import { lerValor } from "../simulador.js";

const PAPEIS = {
  dia_a_dia: ["Dia a dia", "entra no saldo, nos totais e no limite por dia"],
  reserva: ["Dinheiro guardado", "aparece separado e não conta como disponível"],
  acompanhar: ["Só acompanhar", "aparece separado e fica fora de todos os totais"],
};
const MAX_ARQUIVO = 3_000_000;

const seletorPapel = (atual) => el("select", {}, Object.entries(PAPEIS).map(([v, [nome, dica]]) =>
  el("option", { value: v, textContent: `${nome}: ${dica}`, selected: v === atual })));

/** OFX e CSV de banco costumam vir em UTF-8 ou no padrão antigo do Windows. */
async function lerArquivo(arquivo) {
  const bytes = await arquivo.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export async function telaContas(raiz) {
  const pContas = el("section", { class: "painel" });
  const pImportar = el("section", { class: "painel" });
  const pTransf = el("section", { class: "painel" });
  raiz.append(pContas, pTransf, pImportar);
  let contas = [];

  // ── Lista ──
  async function carregarContas() {
    contas = await api("/api/contas");
    pContas.replaceChildren(el("h2", {}, "Suas contas"),
      contas.length
        ? el("div", { style: { overflowX: "auto" } }, el("table", {},
            el("thead", {}, el("tr", {}, ["Conta", "Saldo", ""].map((h, i) => el("th", { class: i === 1 ? "valor" : "", textContent: h })))),
            el("tbody", {}, contas.map((c) => el("tr", {},
              el("td", {}, el("b", { textContent: c.nome }), el("div", { textContent: PAPEIS[c.papel][0] }), el("div", { class: "sub", textContent: [
                c.tipo === "CREDIT" ? "cartão" : null,
                c.origem === "arquivo" ? `extrato importado até ${dataBR(c.extrato_ate)}` : "atualiza sozinha pela Pluggy",
                `${c.lancamentos} lançamentos`,
              ].filter(Boolean).join(" · ") })),
              el("td", { class: "valor", textContent: brl(c.saldo) }),
              el("td", { class: "acoes" },
                el("button", { class: "discreto", textContent: "✎", title: "Mudar nome e papel", "aria-label": `Editar ${c.nome}`, onclick: () => editar(c) }),
                c.origem === "arquivo" ? el("button", { class: "discreto perigo", textContent: "✕", title: "Apagar", "aria-label": `Apagar ${c.nome}`, onclick: () => apagar(c) }) : null))))))
        : el("div", { class: "vazio", textContent: "Nenhuma conta ainda. Sincronize ou importe um extrato." }));
  }

  async function apagar(c) {
    if (!confirm(`Apagar “${c.nome}” e os ${c.lancamentos} lançamentos importados dela? Isso não dá para desfazer.`)) return;
    try {
      await api(`/api/contas/${encodeURIComponent(c.id)}`, { metodo: "DELETE" });
      toast("Conta apagada.");
      tudo();
    } catch (e) { toast(e.message); }
  }

  function editar(c) {
    const apelido = el("input", { maxLength: 60, value: c.apelido ?? "", placeholder: c.nome_banco });
    const papel = seletorPapel(c.papel);
    const erro = el("div", { class: "erro", hidden: true });
    const d = el("dialog", {}, el("form", { onsubmit: async (ev) => {
      ev.preventDefault();
      try {
        await api(`/api/contas/${encodeURIComponent(c.id)}`, { metodo: "PUT", corpo: { apelido: apelido.value.trim() || null, papel: papel.value } });
        d.close();
        tudo();
      } catch (e) { erro.textContent = e.message; erro.hidden = false; }
    } },
      el("h3", { textContent: c.nome_banco }),
      el("label", { class: "campo" }, "Nome que você quer ver (opcional)", apelido),
      el("label", { class: "campo" }, "Papel", papel),
      erro,
      el("div", { class: "rodape" },
        el("button", { type: "button", textContent: "Cancelar", onclick: () => d.close() }),
        el("button", { type: "submit", class: "primario", textContent: "Salvar" }))));
    d.addEventListener("close", () => d.remove());
    document.body.append(d);
    d.showModal();
  }

  // ── Importação ──
  function montarImportar() {
    const arquivo = el("input", { type: "file", accept: ".ofx,.csv,.txt", "aria-label": "Arquivo do extrato" });
    const saida = el("div", { "aria-live": "polite" });
    arquivo.addEventListener("change", async () => {
      const f = arquivo.files[0];
      saida.replaceChildren();
      if (!f) return;
      if (f.size > MAX_ARQUIVO) return saida.replaceChildren(el("div", { class: "erro", textContent: "Arquivo grande demais. Exporte um período menor." }));
      try {
        const conteudo = await lerArquivo(f);
        const p = await api("/api/importar/previa", { metodo: "POST", corpo: { conteudo } });
        if (arquivo.files[0] === f) saida.replaceChildren(previa(p, conteudo));
      } catch (e) {
        saida.replaceChildren(el("div", { class: "erro", textContent: e.message }));
      }
    });
    pImportar.replaceChildren(
      el("h2", {}, "Importar extrato de outro banco"),
      el("p", { class: "sub", style: { marginTop: 0 }, textContent: "Para contas que não conectam pela Pluggy, como a de outra pessoa. Exporte o extrato em OFX (melhor) ou CSV no site do banco. Importe só com a concordância do dono da conta: quem tiver a senha do painel verá os lançamentos." }),
      arquivo, saida);
  }

  function previa(p, conteudo) {
    const deArquivo = contas.filter((c) => c.origem === "arquivo");
    const destino = el("select", {}, el("option", { value: "", textContent: "Criar conta nova" }),
      deArquivo.map((c) => el("option", { value: c.id, textContent: c.nome, selected: c.id === p.contaConhecida })));
    const nome = el("input", { maxLength: 60, value: p.banco ?? "", placeholder: "ex.: Conta da família" });
    const papel = seletorPapel("acompanhar");
    const saldo = el("input", { type: "text", inputMode: "decimal", value: p.saldo == null ? "" : p.saldo.toLocaleString("pt-BR", { useGrouping: false }), placeholder: p.saldo == null ? "não veio no arquivo" : "" });
    const campoNome = el("label", { class: "campo" }, "Nome da conta", nome);
    const campoPapel = el("label", { class: "campo" }, "Papel", papel);
    const ajustar = () => { campoNome.hidden = campoPapel.hidden = Boolean(destino.value); };
    destino.addEventListener("change", ajustar);
    ajustar();
    const botao = el("button", { type: "submit", class: "primario", textContent: `Importar ${p.quantidade} lançamentos` });
    return el("form", { style: { display: "grid", gap: "12px", marginTop: "14px" }, onsubmit: async (ev) => {
      ev.preventDefault();
      botao.disabled = true;
      try {
        const r = await api("/api/importar", { metodo: "POST", corpo: {
          conteudo, conta_id: destino.value || null, nome: nome.value, papel: papel.value, saldo: saldo.value.trim() ? lerValor(saldo.value) : null } });
        toast(`${r.novas} lançamento(s) importado(s)${r.repetidas ? `, ${r.repetidas} já existiam` : ""}.`);
        montarImportar();
        tudo();
      } catch (e) {
        toast(e.message);
        botao.disabled = false;
      }
    } },
      el("div", {}, el("b", { textContent: `${p.quantidade} lançamentos de ${dataBR(p.de)} a ${dataBR(p.ate)}` }),
        el("div", { class: "sub", textContent: `entradas ${brl(p.entradas)} · saídas ${brl(p.saidas)}${p.ignoradas ? ` · ${p.ignoradas} linha(s) que não consegui ler ficam de fora` : ""}` })),
      el("table", {}, el("tbody", {}, p.exemplos.map((l) => el("tr", {},
        el("td", { class: "sub", textContent: dataBR(l.data) }), el("td", { textContent: l.descricao }),
        el("td", { class: `valor ${l.valor < 0 ? "neg" : "pos"}`, textContent: brl(l.valor) }))))),
      el("p", { class: "sub", style: { margin: 0 }, textContent: "Confira se as saídas estão negativas antes de importar." }),
      el("label", { class: "campo" }, "Para qual conta?", destino), campoNome, campoPapel,
      el("label", { class: "campo" }, `Saldo da conta${p.saldoEm ? ` em ${dataBR(p.saldoEm)}` : ""} (R$)`, saldo),
      el("div", {}, botao));
  }

  // ── Transferências entre contas ──
  async function carregarTransferencias() {
    const pares = await api("/api/transferencias");
    pTransf.hidden = !pares.length;
    if (!pares.length) return;
    const corpoPar = (p) => ({ saida: p.saida.id, entrada: p.entrada.id });
    const confirmar = async (lista) => {
      try {
        const r = await api("/api/transferencias/confirmar", { metodo: "POST", corpo: { pares: lista.map(corpoPar) } });
        toast(`${r.confirmadas} transferência(s) fora dos gastos e ganhos.`);
        carregarTransferencias();
      } catch (e) { toast(e.message); }
    };
    pTransf.replaceChildren(
      el("h2", {}, `Transferências entre suas contas? (${pares.length})`,
        pares.length > 1 ? el("button", { textContent: "Confirmar todas", onclick: () => confirm(`Marcar ${pares.length} pares como “Entre contas próprias”?`) && confirmar(pares) }) : null),
      el("p", { class: "sub", style: { marginTop: 0 }, textContent: "Mesmo valor saindo de uma conta e entrando em outra em até 2 dias. Confirmando, os dois lados deixam de contar como gasto e ganho." }),
      el("div", { style: { overflowX: "auto" } }, el("table", {}, el("tbody", {}, pares.slice(0, 30).map((p) => el("tr", {},
        el("td", {}, el("b", { textContent: `${p.saida.conta_nome} → ${p.entrada.conta_nome}` }),
          el("div", { class: "sub", textContent: `${dataBR(p.saida.data)} · ${p.saida.descricao} / ${p.entrada.descricao}` })),
        el("td", { class: "valor", textContent: brl(p.entrada.valor) }),
        el("td", { class: "acoes" },
          el("button", { class: "discreto", textContent: "Confirmar", onclick: () => confirmar([p]) }),
          el("button", { class: "discreto", textContent: "Não é", onclick: async () => {
            try { await api("/api/transferencias/ignorar", { metodo: "POST", corpo: corpoPar(p) }); carregarTransferencias(); } catch (e) { toast(e.message); }
          } }))))))),
      pares.length > 30 ? el("div", { class: "sub", textContent: `Mostrando 30 de ${pares.length}.` }) : null);
  }

  const tudo = () => Promise.all([carregarContas(), carregarTransferencias()]).catch((e) => toast(e.message));
  await carregarContas();
  montarImportar();
  await carregarTransferencias();
}
