// Sugestões automáticas de fixos a partir do histórico e projeção das parcelas do cartão.
import { sql } from "./db.js";
import { normalizar } from "./categorizacao.js";
import { casaPadrao } from "./fixos.js";
import { contaNosTotais, noDiaADia } from "./filtros.js";
import { diferencaDias, hojeISO, inicioMes, paraData, somarDias } from "./datas.js";

const MIN_MESES = 3;
const TOLERANCIA_SUGESTAO = 0.2; // 20% em torno da mediana

function mediana(nums: number[]): number {
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Palavras iniciais da descrição até o primeiro "token" com número (datas, códigos, parcelas). */
export function chaveDescricao(descricao: string): string {
  const tokens = normalizar(descricao).split(" ").filter(Boolean);
  const out: string[] = [];
  for (const t of tokens) {
    if (/\d/.test(t)) break;
    out.push(t);
    if (out.length === 4) break;
  }
  return out.join(" ");
}

function tituloBonito(chave: string): string {
  return chave.replace(/\b\w/g, (c) => c.toUpperCase());
}

export interface Sugestao {
  chave: string;
  nome: string;
  tipo: "gasto" | "ganho";
  valor: number;
  dia: number;
  meses: number;
  ultima_data: string;
  categoria_id: number | null;
  categoria_nome: string | null;
  exemplos: { data: string; descricao: string; valor: number }[];
}

export async function sugerirFixos(): Promise<Sugestao[]> {
  const desde = somarDias(hojeISO(), -400);
  type Linha = { id: string; data: string; descricao: string; valor: number; categoria_id: number | null; categoria_nome: string | null };
  const transacoes: Linha[] = await sql<Linha[]>`
    select t.id, t.data, t.descricao, t.valor, t.categoria_id, c.nome as categoria_nome
    from transacoes t left join categorias c on c.id = t.categoria_id
    where t.data >= ${desde} and t.recorrente_id is null and ${contaNosTotais()}
    order by t.data`;
  const ignoradas = new Set((await sql<{ chave: string }[]>`select chave from sugestoes_ignoradas`).map((x) => x.chave));
  const recorrentes = await sql<{ tipo: string; padrao_descricao: string | null; nome: string }[]>`
    select tipo, padrao_descricao, nome from recorrentes`;

  const grupos = new Map<string, Linha[]>();
  for (const t of transacoes) {
    const chave = chaveDescricao(t.descricao);
    if (chave.length < 3) continue;
    const k = `${t.valor < 0 ? "gasto" : "ganho"}|${chave}`;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k)!.push(t);
  }

  const hoje = hojeISO();
  const sugestoes: Sugestao[] = [];
  for (const [k, lista] of grupos) {
    const [tipo, chave] = k.split("|") as ["gasto" | "ganho", string];
    if (ignoradas.has(k)) continue;

    const meses = new Set(lista.map((t) => t.data.slice(0, 7)));
    if (meses.size < MIN_MESES) continue;
    if (lista.length / meses.size > 1.5) continue; // aparece várias vezes por mês: não é fixo

    const valores = lista.map((t) => Math.abs(t.valor));
    const med = mediana(valores);
    const dentro = valores.filter((v) => Math.abs(v - med) / med <= TOLERANCIA_SUGESTAO).length;
    if (dentro / valores.length < 0.7) continue;

    const ultima = lista[lista.length - 1];
    if (diferencaDias(hoje, ultima.data) > 60) continue; // parou de acontecer

    const amostra = lista.map((t) => t.descricao);
    if (recorrentes.some((r) => r.tipo === tipo && amostra.some((d) => casaPadrao(r.padrao_descricao, d)))) continue;

    const contagemCat = new Map<number, { n: number; nome: string | null }>();
    for (const t of lista) if (t.categoria_id) {
      const c = contagemCat.get(t.categoria_id) ?? { n: 0, nome: t.categoria_nome };
      c.n++;
      contagemCat.set(t.categoria_id, c);
    }
    const [catId, cat] = [...contagemCat.entries()].sort((a, b) => b[1].n - a[1].n)[0] ?? [null, null];

    sugestoes.push({
      chave: k,
      nome: tituloBonito(chave),
      tipo,
      valor: Math.round(med * 100) / 100,
      dia: Math.round(mediana(lista.map((t) => paraData(t.data).getUTCDate()))),
      meses: meses.size,
      ultima_data: ultima.data,
      categoria_id: catId,
      categoria_nome: cat?.nome ?? null,
      exemplos: lista.slice(-4).reverse().map((t) => ({ data: t.data, descricao: t.descricao, valor: t.valor })),
    });
  }
  return sugestoes.sort((a, b) => b.meses - a.meses || b.valor - a.valor).slice(0, 30);
}

// ───────────────────────── Parcelas ─────────────────────────

export interface CompraParcelada {
  descricao: string;
  conta_nome: string;
  valor_parcela: number;
  parcela_atual: number;
  parcelas_total: number;
  restantes: number;
  total_restante: number;
  ultima_data: string;
  proximas: string[]; // competências (AAAA-MM-01)
}

export async function parcelasFuturas(): Promise<{ compras: CompraParcelada[]; porMes: { competencia: string; total: number }[] }> {
  const desde = somarDias(hojeISO(), -400);
  const lista = await sql<{ conta_id: string; conta_nome: string; data: string; descricao: string; valor: number; parcela_atual: number; parcelas_total: number }[]>`
    select t.conta_id, coalesce(c.apelido, c.nome) as conta_nome, t.data, t.descricao, t.valor, t.parcela_atual, t.parcelas_total
    from transacoes t join contas c on c.id = t.conta_id
    where t.parcelas_total > 1 and t.parcela_atual is not null and t.valor < 0 and t.data >= ${desde}
      and ${noDiaADia()}`;

  // Uma mesma compra aparece uma vez por fatura; fica a parcela mais recente.
  const compras = new Map<string, (typeof lista)[number]>();
  for (const t of lista) {
    const base = normalizar(t.descricao.replace(/\b\d{1,2}\s*\/\s*\d{1,2}\b/g, " "));
    const k = `${t.conta_id}|${base}|${t.parcelas_total}|${Math.round(Math.abs(t.valor))}`;
    const atual = compras.get(k);
    if (!atual || t.parcela_atual > atual.parcela_atual) compras.set(k, t);
  }

  const mesAtual = inicioMes(hojeISO());
  const resultado: CompraParcelada[] = [];
  const porMes = new Map<string, number>();
  for (const t of compras.values()) {
    const restantes = t.parcelas_total - t.parcela_atual;
    if (restantes <= 0) continue;
    const valor = Math.abs(t.valor);
    const proximas: string[] = [];
    for (let k = 1; k <= restantes; k++) {
      const c = inicioMes(t.data, k);
      if (c < mesAtual) continue; // parcela que já deveria ter aparecido
      proximas.push(c);
      porMes.set(c, (porMes.get(c) ?? 0) + valor);
    }
    if (!proximas.length) continue;
    resultado.push({
      descricao: t.descricao,
      conta_nome: t.conta_nome,
      valor_parcela: valor,
      parcela_atual: t.parcela_atual,
      parcelas_total: t.parcelas_total,
      restantes: proximas.length,
      total_restante: Math.round(valor * proximas.length * 100) / 100,
      ultima_data: t.data,
      proximas,
    });
  }
  return {
    compras: resultado.sort((a, b) => b.total_restante - a.total_restante),
    porMes: [...porMes.entries()].sort().map(([competencia, total]) => ({ competencia, total: Math.round(total * 100) / 100 })),
  };
}
