// Navegação pelo menu lateral (hash), botão de sincronizar e contador de alertas.
import { api, dataHoraBR, toast, brl } from "./util.js";
import { telaVisao } from "./telas/visao.js";
import { telaExtrato } from "./telas/extrato.js";
import { telaCategorias } from "./telas/categorias.js";
import { telaFixos } from "./telas/fixos.js";
import { telaProjecoes } from "./telas/projecoes.js";
import { telaAnalises } from "./telas/analises.js";
import { telaPlano } from "./telas/plano.js";
import { telaDesafio } from "./telas/desafio.js";
import { telaContas } from "./telas/contas.js";
import { telaPerguntas } from "./telas/perguntas.js";

const TELAS = { visao: telaVisao, extrato: telaExtrato, categorias: telaCategorias, fixos: telaFixos, projecoes: telaProjecoes, analises: telaAnalises, plano: telaPlano, desafio: telaDesafio, contas: telaContas, perguntas: telaPerguntas };
const conteudo = document.getElementById("conteudo");
let naoLidosAnterior = null;

async function navegar() {
  const [, nome = "visao", ...resto] = location.hash.split("/");
  const tela = TELAS[nome] ?? telaVisao;
  document.querySelectorAll(".lateral nav a").forEach((a) => {
    const ativa = a.getAttribute("href") === `#/${nome}`;
    a.classList.toggle("ativa", ativa);
    if (ativa) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  // Gráficos da tela anterior: libera antes de trocar (senão ficam presos na memória).
  if (window.Chart) Object.values(window.Chart.instances).forEach((g) => g.destroy());
  conteudo.replaceChildren();
  try {
    await tela(conteudo, new URLSearchParams(resto.join("/")));
  } catch (e) {
    conteudo.replaceChildren(Object.assign(document.createElement("div"), { className: "erro", textContent: e.message }));
  }
}

export async function atualizarAlertas() {
  try {
    const m = await api("/api/alertas");
    // Um sino no menu lateral e outro na barra do celular.
    document.querySelectorAll(".badge-alertas").forEach((badge) => {
      badge.hidden = m.naoLidos === 0;
      badge.textContent = m.naoLidos;
    });
    document.title = m.naoLidos ? `(${m.naoLidos}) Minhas finanças` : "Minhas finanças";
    const s = m.ultimaSincronizacao;
    document.getElementById("meta").textContent = s
      ? s.erro ? "⚠️ Última sincronização falhou" : `${s.avisos ? "⚠️ Um banco não atualizou · " : ""}Sincronizado ${dataHoraBR(s.fim ?? s.inicio)}`
      : "";
    if (naoLidosAnterior !== null && m.naoLidos > naoLidosAnterior) {
      const novo = m.alertas.find((a) => !a.lido);
      toast(`${novo.tipo === "gasto_novo" ? "Novo gasto" : "Alerta"}: ${novo.titulo} — ${brl(novo.valor)}`, { rotulo: "Ver", fn: () => (location.hash = "#/visao") });
      if (location.hash === "" || location.hash.startsWith("#/visao")) navegar();
    }
    naoLidosAnterior = m.naoLidos;
    return m;
  } catch {
    return null;
  }
}

// Menu lateral como gaveta em telas estreitas.
const btnMenu = document.getElementById("btnMenu");
const menuLateral = document.getElementById("menuLateral");
function abrirMenu(aberto) {
  document.body.classList.toggle("menu-aberto", aberto);
  btnMenu.setAttribute("aria-expanded", String(aberto));
}
btnMenu.addEventListener("click", () => {
  abrirMenu(true);
  (menuLateral.querySelector("nav a.ativa") ?? menuLateral.querySelector("nav a")).focus();
});
document.getElementById("fundoMenu").addEventListener("click", () => abrirMenu(false));
menuLateral.addEventListener("click", (ev) => { if (ev.target.closest("a")) abrirMenu(false); });
document.addEventListener("keydown", (ev) => {
  if (ev.key !== "Escape" || !document.body.classList.contains("menu-aberto")) return;
  abrirMenu(false);
  btnMenu.focus();
});

document.getElementById("btnSincronizar").addEventListener("click", async (ev) => {
  const b = ev.currentTarget;
  b.disabled = true;
  b.textContent = "Sincronizando…";
  try {
    const r = await api("/api/sincronizar", { metodo: "POST" });
    toast(r.avisos?.length ? "Sincronizado, mas um banco não atualizou. Veja os alertas na Visão geral."
      : r.historicoInicial ? `Histórico importado: ${r.novas} transações.` : `${r.novas} transação(ões) nova(s).`);
    await atualizarAlertas();
    navegar();
  } catch (e) {
    toast("Falha ao sincronizar: " + e.message);
  } finally {
    b.disabled = false;
    b.textContent = "↻ Sincronizar";
  }
});

// Botão "Sair" só aparece quando o login está ativo (painel hospedado).
fetch("/api/sessao").then((r) => r.json()).then((s) => {
  if (s.loginAtivo && !s.autenticado) return location.replace("/login.html");
  const sair = document.getElementById("btnSair");
  sair.hidden = !s.loginAtivo;
  sair.addEventListener("click", async () => {
    await fetch("/api/logout", { method: "POST" });
    location.replace("/login.html");
  });
}).catch(() => {});

window.addEventListener("hashchange", navegar);
navegar();
atualizarAlertas();
setInterval(atualizarAlertas, 60_000);
