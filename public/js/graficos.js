// Configuração comum dos gráficos (Chart.js, carregado de /vendor). Paleta validada com o validador de CVD.
import { brl } from "./util.js";

/* Categóricas na ordem fixa da paleta de referência (slots 1–4); validadas em modo claro sobre #ffffff:
   CVD ΔE adjacente ≥ 11.8, normal ≥ 23.8. Slots 2–4 ficam abaixo de 3:1 → cada gráfico tem tabela de dados. */
export const COR = {
  s1: "#257de0", // azul
  s2: "#f47230", // laranja
  s3: "#00b894", // água
  s4: "#f2a600", // amarelo
  negativo: "#ec4647", // polo vermelho do par divergente azul↔vermelho
  grade: "#efeee9",
  texto: "#6b6a66",
  superficie: "#ffffff",
};

const Chart = window.Chart;
if (Chart) {
  Chart.defaults.font.family = '"Segoe UI", system-ui, sans-serif';
  Chart.defaults.font.size = 12;
  Chart.defaults.color = COR.texto;
  Chart.defaults.animation = { duration: 250 };
  Chart.defaults.plugins.legend.labels.usePointStyle = true;
  Chart.defaults.plugins.legend.labels.pointStyle = "rectRounded";
  Chart.defaults.plugins.legend.align = "start";
  Chart.defaults.plugins.tooltip.backgroundColor = "#1d1d1b";
  Chart.defaults.plugins.tooltip.padding = 10;
  Chart.defaults.plugins.tooltip.boxPadding = 4;
}

export const mesCurto = (comp) =>
  new Date(`${comp.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR", { month: "short", year: "2-digit" }).replace(". de ", "/").replace(".", "");

const brlCurto = (v) => {
  const a = Math.abs(v);
  const s = a >= 1000 ? `${(a / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : a.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
  return `${v < 0 ? "−" : ""}R$ ${s}`;
};

/** Eixos e tooltip padrão: grade discreta, valores em R$, tooltip por índice (todas as séries do mês). */
export function opcoesBase({ empilhado = false, legenda = true } = {}) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: { display: legenda },
      tooltip: {
        callbacks: {
          label: (ctx) => ` ${ctx.dataset.label}: ${brl(ctx.parsed.y)}`,
        },
      },
    },
    scales: {
      x: { stacked: empilhado, grid: { display: false }, border: { color: COR.grade } },
      y: {
        stacked: empilhado,
        grid: { color: COR.grade },
        border: { display: false },
        ticks: { callback: (v) => brlCurto(v), maxTicksLimit: 6 },
      },
    },
  };
}

/** Estilo de barra: cantos de 4px na ponta, 2px de espaço da cor da superfície entre barras/segmentos. */
export const barra = (cor) => ({
  backgroundColor: cor,
  borderColor: COR.superficie,
  borderWidth: 2,
  borderRadius: 4,
  borderSkipped: false,
  maxBarThickness: 28,
});

export function criarGrafico(canvas, config) {
  if (!Chart) throw new Error("Chart.js não carregou");
  return new Chart(canvas, config);
}

/** Tabela de dados que acompanha cada gráfico (acessibilidade e leitura exata). */
export function tabelaDados(el, colunas, linhas) {
  return el("details", { class: "tabela-dados" },
    el("summary", { textContent: "Ver dados em tabela" }),
    el("table", {},
      el("thead", {}, el("tr", {}, colunas.map((c, i) => el("th", { textContent: c, class: i ? "valor" : "" })))),
      el("tbody", {}, linhas.map((l) => el("tr", {}, l.map((v, i) => el("td", { textContent: v, class: i ? "valor" : "" })))))));
}
