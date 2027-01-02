// Utilidades compartilhadas pelas telas.

export const brl = (v) => Number(v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const dataBR = (s) => (s ? s.slice(0, 10).split("-").reverse().join("/") : "");
export const dataHoraBR = (s) => (s ? new Date(s).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");
export const $ = (sel, raiz = document) => raiz.querySelector(sel);

/** Cria elementos sem innerHTML (os textos vêm do banco e nunca são interpretados como HTML). */
export function el(tag, props = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "style" && typeof v === "object") Object.assign(e.style, v);
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (k in e) e[k] = v;
    else e.setAttribute(k, v);
  }
  for (const f of filhos.flat()) if (f != null && f !== false) e.append(f);
  return e;
}

/** Troca o conteúdo de um elemento. Aceita listas e ignora null/false (o replaceChildren nativo escreveria “null” na tela). */
export function trocar(pai, ...filhos) {
  pai.replaceChildren(...filhos.flat(Infinity).filter((f) => f != null && f !== false));
}

export async function api(caminho, { metodo = "GET", corpo } = {}) {
  const r = await fetch(caminho, {
    method: metodo,
    headers: corpo ? { "Content-Type": "application/json" } : undefined,
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  if (r.status === 401) {
    location.replace("/login.html"); // sessão expirou ou ainda não entrou
    throw new Error("Faça login para continuar.");
  }
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(dados.erro || `Erro HTTP ${r.status}`);
  return dados;
}

let timerToast;
export function toast(mensagem, acao) {
  document.querySelector(".toast")?.remove();
  const t = el("div", { class: "toast" }, el("span", { textContent: mensagem }));
  if (acao) t.append(el("button", { textContent: acao.rotulo, onclick: () => { t.remove(); acao.fn(); } }));
  document.body.append(t);
  clearTimeout(timerToast);
  timerToast = setTimeout(() => t.remove(), acao ? 10000 : 5000);
}

export function chipCategoria(t, onclick) {
  if (!t.categoria_id) return el("span", { class: "chip sem", onclick, title: t.categoria_pluggy ? `Pluggy: ${t.categoria_pluggy}` : "" }, "Sem categoria");
  return el("span", { class: "chip", onclick, title: t.categoria_manual ? "Definida manualmente" : "Automática" },
    el("span", { class: "ponto", style: { background: t.categoria_cor } }),
    `${t.categoria_icone ? t.categoria_icone + " " : ""}${t.categoria_nome}`,
    t.categoria_manual ? el("span", { class: "manual", textContent: "✎" }) : null);
}

export function opcoesCategorias(categorias, selecionada, { incluirVazia = null } = {}) {
  const opts = [];
  if (incluirVazia) opts.push(el("option", { value: "", textContent: incluirVazia }));
  for (const c of categorias) {
    opts.push(el("option", { value: String(c.id), textContent: `${c.icone ?? ""} ${c.nome}`.trim(), selected: String(c.id) === String(selecionada) }));
  }
  return opts;
}

export function iso(d) {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
}

/** Sugere um padrão de regra a partir da descrição: tira datas, números longos e ruído. */
export function sugerirPadrao(descricao) {
  return descricao
    .replace(/\d{2}\/\d{2}(\/\d{2,4})?/g, " ")
    .replace(/\b\d{4,}\b/g, " ")
    .replace(/\*+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .slice(0, 3)
    .join(" ");
}
