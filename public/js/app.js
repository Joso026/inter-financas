// Navegação por abas (hash), botão de sincronizar e contador de alertas.
import { api, dataHoraBR, toast, brl } from "./util.js";
import { telaVisao } from "./telas/visao.js";
import { telaExtrato } from "./telas/extrato.js";
import { telaCategorias } from "./telas/categorias.js";
import { telaFixos } from "./telas/fixos.js";
import { telaProjecoes } from "./telas/projecoes.js";
import { telaAnalises } from "./telas/analises.js";
import { telaPlano } from "./telas/plano.js";

const TELAS = { visao: telaVisao, extrato: telaExtrato, categorias: telaCategorias, fixos: telaFixos, projecoes: telaProjecoes, analises: telaAnalises, plano: telaPlano };
const conteudo = document.getElementById("conteudo");
let naoLidosAnterior = null;

async function navegar() {
  const [, nome = "visao", ...resto] = location.hash.split("/");
  const tela = TELAS[nome] ?? telaVisao;
  document.querySelectorAll("nav a").forEach((a) => a.classList.toggle("ativa", a.getAttribute("href") === `#/${nome}`));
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
    const badge = document.getElementById("badge");
    badge.hidden = m.naoLidos === 0;
    badge.textContent = m.naoLidos;
    document.title = m.naoLidos ? `(${m.naoLidos}) Minhas finanças` : "Minhas finanças";
    const s = m.ultimaSincronizacao;
    document.getElementById("meta").textContent = s
      ? s.erro ? "⚠️ Última sincronização falhou" : `Sincronizado ${dataHoraBR(s.fim ?? s.inicio)}`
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

document.getElementById("btnSincronizar").addEventListener("click", async (ev) => {
  const b = ev.currentTarget;
  b.disabled = true;
  b.textContent = "Sincronizando…";
  try {
    const r = await api("/api/sincronizar", { metodo: "POST" });
    toast(r.historicoInicial ? `Histórico importado: ${r.novas} transações.` : `${r.novas} transação(ões) nova(s).`);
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
