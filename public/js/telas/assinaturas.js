// Assinaturas (aba de Fixos): custo por mês e por ano, último aumento e a decisão de manter ou cancelar.
import { api, brl, dataBR, el, toast, trocar } from "../util.js";

const RITMO = {
  mensal: () => "todo mês",
  anual: (a) => `uma vez por ano, ${brl(a.anual)}`,
  uma_vez: () => "só um mês de cobrança até agora: ainda não entra na soma",
  parou: () => "sem cobrança recente: não entra na soma",
};

export async function telaAssinaturas(raiz) {
  const grade = el("div", { class: "grade" });
  const painel = el("section", { class: "painel" });
  raiz.append(grade, painel);

  async function decidir(chave, decisao) {
    try {
      await api("/api/assinaturas", { metodo: "PUT", corpo: { chave, decisao } });
      await carregar();
    } catch (e) { toast(e.message); }
  }

  const cartao = (rotulo, valor, extra) => el("div", { class: "cartao" },
    el("div", { class: "rotulo", textContent: rotulo }), el("div", { class: "numero", textContent: valor }), el("div", { class: "extra", textContent: extra }));

  function linha(a) {
    const estado = a.decisao === "cancelar"
      ? a.cobradaDepois
        ? el("div", { class: "sub neg", textContent: `! Cobrada em ${dataBR(a.ultima.data)}, depois de você marcar para cancelar (${dataBR(a.decididoEm)})` })
        : el("div", { class: "sub", textContent: `Para cancelar desde ${dataBR(a.decididoEm)}. Sem cobrança depois disso.` })
      : null;
    const botao = (rotulo, decisao) => {
      const ativo = a.decisao === decisao;
      return el("button", { type: "button", class: ativo ? "ativo" : "", "aria-pressed": String(ativo), textContent: rotulo, onclick: () => decidir(a.chave, ativo ? null : decisao) });
    };
    const busca = a.busca.length >= 3 ? `#/extrato/q=${encodeURIComponent(a.busca)}&periodo=365` : null;
    return el("div", { class: "assinatura" },
      el("div", { class: "orc-topo" },
        busca ? el("a", { href: busca, style: { color: "inherit", fontWeight: "600" }, textContent: a.nome }) : el("b", { textContent: a.nome }),
        el("b", { textContent: a.mensal ? `${brl(a.mensal)}/mês` : brl(a.ultima.valor) })),
      el("div", { class: "sub", textContent: `${RITMO[a.ritmo](a)} · última em ${dataBR(a.ultima.data)}${a.mensal ? ` · ${brl(a.anual)} por ano` : ""}` }),
      a.aumento ? el("div", { class: "sub", textContent: `Último aumento: de ${brl(a.aumento.de)} para ${brl(a.aumento.para)} em ${dataBR(a.aumento.data)}` }) : null,
      estado,
      el("div", { class: "atalhos", style: { marginTop: "8px" } },
        botao("Manter", "manter"), botao("Quero cancelar", "cancelar"),
        el("button", { type: "button", textContent: "Não é assinatura", onclick: () => decidir(a.chave, "nao_e") })));
  }

  async function carregar() {
    const r = await api("/api/assinaturas");
    const s = r.resumo;
    trocar(grade,
      cartao("Assinaturas por mês", brl(s.mensal), r.conferir.length ? `faltam ${r.conferir.length} para você conferir abaixo` : "as que ainda estão sendo cobradas"),
      cartao("Em um ano", brl(s.anual), "mantendo o preço de hoje"),
      cartao("Economia se cancelar as marcadas", `${brl(s.economiaMensal)}/mês`, `${brl(s.economiaAnual)} por ano`));
    trocar(painel,
      el("h2", {}, "Suas assinaturas"),
      el("p", { class: "sub", style: { marginTop: 0 }, textContent: "O painel não cancela nada: cancele no site ou app do serviço. Se uma marcada para cancelar for cobrada de novo, você recebe um aviso." }),
      r.itens.length ? el("div", {}, r.itens.map(linha))
        : el("div", { class: "vazio", textContent: "Nenhuma assinatura encontrada. Se faltar alguma, mude a categoria dela para “Assinaturas” no Extrato." }),
      r.conferir.length ? [
        el("h3", { textContent: `Confira: é assinatura? (${r.conferir.length})` }),
        el("p", { class: "sub", textContent: "Ainda não entram na soma. Empresas de pagamento, como Pagar.me e Vindi, aparecem aqui porque o banco não diz qual loja cobrou." }),
        el("div", {}, r.conferir.map(linha))] : null,
      r.paradas.length ? el("details", {},
        el("summary", { textContent: `Sem cobrança recente (${r.paradas.length})` }), el("div", {}, r.paradas.map(linha))) : null,
      r.itens.length ? el("p", { class: "sub", textContent: "Falta alguma? No Extrato, mude a categoria dela para “Assinaturas”." }) : null,
      r.descartadas.length ? el("details", {},
        el("summary", { textContent: `Marcadas como “não é assinatura” (${r.descartadas.length})` }),
        r.descartadas.map((d) => el("div", { class: "orc-topo", style: { marginTop: "8px" } }, d.nome, el("button", { class: "discreto", textContent: "Voltar para a lista", onclick: () => decidir(d.chave, null) })))) : null);
  }
  await carregar();
}
