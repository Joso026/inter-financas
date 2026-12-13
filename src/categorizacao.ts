// Decide a categoria de uma transação: regras do usuário > mapeamento Pluggy > sem categoria.
import { sql } from "./db.js";

export interface Regra {
  id: number;
  padrao: string;
  modo: "contem" | "comeca" | "regex";
  conta_id: string | null;
  valor_min: number | null;
  valor_max: number | null;
  categoria_id: number;
  prioridade: number;
  ativo: boolean;
}

export interface DadosCategorizacao {
  descricao: string;
  conta_id: string;
  valor: number;
  categoria_pluggy: string | null;
}

/**
 * Minúsculas, sem acentos e sem pontuação, para que "IFOOD *Restaurante São João"
 * case com "ifood restaurante sao joao".
 */
export function normalizar(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function regraCasa(r: Pick<Regra, "padrao" | "modo" | "conta_id" | "valor_min" | "valor_max">, t: DadosCategorizacao): boolean {
  if (r.conta_id && r.conta_id !== t.conta_id) return false;
  const v = Math.abs(t.valor);
  if (r.valor_min != null && v < r.valor_min) return false;
  if (r.valor_max != null && v > r.valor_max) return false;
  const desc = normalizar(t.descricao);
  const padrao = normalizar(r.padrao);
  if (!padrao) return false;
  switch (r.modo) {
    case "contem":
      return desc.includes(padrao);
    case "comeca":
      return desc.startsWith(padrao);
    case "regex":
      try {
        return new RegExp(r.padrao, "i").test(t.descricao);
      } catch {
        return false;
      }
  }
}

export class Categorizador {
  private constructor(
    private regras: Regra[],
    private mapaPluggy: Map<string, number>,
  ) {}

  static async carregar(): Promise<Categorizador> {
    const regras = await sql<Regra[]>`
      select id, padrao, modo, conta_id, valor_min, valor_max, categoria_id, prioridade, ativo
      from regras where ativo order by prioridade, id`;
    const cats = await sql<{ id: number; categorias_pluggy: string[] }[]>`select id, categorias_pluggy from categorias`;
    const mapa = new Map<string, number>();
    for (const c of cats) for (const nome of c.categorias_pluggy) mapa.set(nome.toLowerCase(), c.id);
    return new Categorizador(regras, mapa);
  }

  categoria(t: DadosCategorizacao): number | null {
    for (const r of this.regras) if (regraCasa(r, t)) return r.categoria_id;
    if (t.categoria_pluggy) return this.mapaPluggy.get(t.categoria_pluggy.toLowerCase()) ?? null;
    return null;
  }
}

/**
 * Recalcula a categoria das transações não editadas manualmente.
 * Se `somenteRegraId` for passado, só altera as transações que essa regra captura.
 */
export async function recategorizar(somenteRegraId?: number): Promise<number> {
  const cat = await Categorizador.carregar();
  let alvo: Pick<Regra, "padrao" | "modo" | "conta_id" | "valor_min" | "valor_max"> | null = null;
  if (somenteRegraId != null) {
    const [r] = await sql<Regra[]>`select * from regras where id = ${somenteRegraId}`;
    if (!r) throw new Error("Regra não encontrada");
    alvo = r;
  }

  const lista = await sql<(DadosCategorizacao & { id: string; categoria_id: number | null })[]>`
    select id, descricao, conta_id, valor, categoria_pluggy, categoria_id
    from transacoes where not categoria_manual`;

  const mudancas: { id: string; categoria_id: number | null }[] = [];
  for (const t of lista) {
    if (alvo && !regraCasa(alvo, t)) continue;
    const nova = cat.categoria(t);
    if (nova !== t.categoria_id) mudancas.push({ id: t.id, categoria_id: nova });
  }

  for (let i = 0; i < mudancas.length; i += 500) {
    const lote = mudancas.slice(i, i + 500);
    const ids = lote.map((m) => m.id);
    const cats = lote.map((m) => m.categoria_id);
    await sql`
      update transacoes t set categoria_id = v.categoria_id, atualizado_em = now()
      from (select unnest(${ids}::text[]) as id, unnest(${cats}::int[]) as categoria_id) v
      where t.id = v.id`;
  }
  return mudancas.length;
}
