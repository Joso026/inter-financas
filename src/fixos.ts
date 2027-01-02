// Gastos e ganhos fixos: geração das ocorrências mensais e conciliação com o extrato.
import { sql } from "./db.js";
import { normalizar } from "./categorizacao.js";
import { noDiaADia } from "./filtros.js";
import { diaNoMes, diferencaDias, hojeISO, inicioMes, mesDe, somarDias } from "./datas.js";

export const MESES_HISTORICO = 12; // ocorrências geradas para trás
export const MESES_FUTURO = 2;     // ocorrências geradas para frente
export const JANELA_DIAS = 7;      // distância máxima entre vencimento e lançamento para conciliar sozinho
const DIAS_ATRASO_ALERTA = 3;
const DIAS_AVISO_VENCER = 3; // avisa esta quantidade de dias antes do vencimento

export interface Recorrente {
  id: number;
  tipo: "gasto" | "ganho";
  nome: string;
  valor_previsto: number;
  frequencia: "mensal" | "anual";
  dia: number;
  mes: number | null;
  categoria_id: number | null;
  padrao_descricao: string | null;
  tolerancia_pct: number;
  conta_id: string | null;
  inicio: string;
  fim: string | null;
  ativo: boolean;
}

/** Competências (1º dia do mês) em que o fixo deve existir, dentro da janela histórico/futuro. */
export function competenciasDe(r: Recorrente, hoje = hojeISO()): string[] {
  if (!r.ativo) return [];
  const de = [inicioMes(r.inicio), inicioMes(hoje, -MESES_HISTORICO)].sort()[1];
  const ate = [inicioMes(hoje, MESES_FUTURO), ...(r.fim ? [inicioMes(r.fim)] : [])].sort()[0];
  const lista: string[] = [];
  for (let c = de; c <= ate; c = inicioMes(c, 1)) {
    if (r.frequencia === "anual" && mesDe(c) !== r.mes) continue;
    lista.push(c);
  }
  return lista;
}

/**
 * Cria, atualiza ou remove ocorrências automáticas para refletir o cadastro.
 * Tudo numa única instrução SQL para todos os fixos (antes eram 4 por fixo, ~40 idas ao banco).
 */
export async function gerarOcorrencias(recorrenteId?: number): Promise<void> {
  const recorrentes = await sql<Recorrente[]>`
    select * from recorrentes ${recorrenteId != null ? sql`where id = ${recorrenteId}` : sql``}`;
  const hoje = hojeISO();
  const mesAtual = inicioMes(hoje);
  const janela = inicioMes(hoje, -MESES_HISTORICO);

  const ids: number[] = [], comps: string[] = [], vencs: string[] = [], valores: number[] = [];
  for (const r of recorrentes) {
    for (const c of competenciasDe(r, hoje)) {
      ids.push(r.id);
      comps.push(c);
      vencs.push(diaNoMes(c, r.dia));
      valores.push(r.valor_previsto);
    }
  }
  const escopo = recorrentes.map((r) => r.id);
  if (!escopo.length) return;

  await sql`
    with desejadas as (
      select * from unnest(${ids}::int[], ${comps}::date[], ${vencs}::date[], ${valores}::numeric[])
        as d(recorrente_id, competencia, vencimento, valor_previsto)
    ),
    -- Fora do calendário: ativo → automáticas da janela que não são mais desejadas (mudou início/fim/frequência);
    -- inativo → só as pendentes do mês atual em diante (o histórico fica).
    fora as (
      select o.id, o.transacao_id
      from ocorrencias o join recorrentes r on r.id = o.recorrente_id
      where o.recorrente_id = any(${escopo}::int[]) and not o.manual and (
        (r.ativo and o.competencia >= ${janela}
           and not exists (select 1 from desejadas d where d.recorrente_id = o.recorrente_id and d.competencia = o.competencia))
        or (not r.ativo and o.status = 'pendente' and o.competencia >= ${mesAtual}))
    ),
    solta as (
      update transacoes set recorrente_id = null
      where id in (select transacao_id from fora where transacao_id is not null) returning 1
    ),
    apaga as (delete from ocorrencias where id in (select id from fora) returning 1),
    insere as (
      insert into ocorrencias (recorrente_id, competencia, vencimento, valor_previsto)
      select recorrente_id, competencia, vencimento, valor_previsto from desejadas
      on conflict (recorrente_id, competencia) do nothing returning 1
    ),
    -- Mudanças de valor ou dia valem do mês atual em diante; só reescreve o que mudou de fato.
    atualiza as (
      update ocorrencias o set valor_previsto = d.valor_previsto, vencimento = d.vencimento, atualizado_em = now()
      from desejadas d
      where o.recorrente_id = d.recorrente_id and o.competencia = d.competencia
        and o.status = 'pendente' and not o.manual and o.competencia >= ${mesAtual}
        and (o.valor_previsto is distinct from d.valor_previsto or o.vencimento is distinct from d.vencimento)
      returning 1
    )
    select (select count(*) from solta) + (select count(*) from apaga)
         + (select count(*) from insere) + (select count(*) from atualiza) as mudancas`;

  if (recorrenteId == null) ocorrenciasGeradasEm = hoje;
}

/**
 * As ocorrências só mudam quando um fixo é alterado (que chama gerarOcorrencias direto) ou quando o mês vira.
 * Nas leituras basta garantir que foram geradas hoje.
 */
let ocorrenciasGeradasEm: string | null = null;
export async function garantirOcorrencias(): Promise<void> {
  if (ocorrenciasGeradasEm !== hojeISO()) await gerarOcorrencias();
}

interface Candidata {
  id: string;
  data: string;
  descricao: string;
  valor: number;
  conta_id: string;
}

export function casaPadrao(padrao: string | null, descricao: string): boolean {
  if (!padrao) return false;
  const p = normalizar(padrao);
  return Boolean(p) && normalizar(descricao).includes(p);
}

/** Pontua uma transação como pagamento de uma ocorrência: menor é melhor; null = não serve. */
export function pontuar(
  r: Pick<Recorrente, "tipo" | "padrao_descricao" | "conta_id">,
  oc: { vencimento: string; valor_previsto: number },
  t: Candidata,
  janela = JANELA_DIAS,
): number | null {
  if (r.tipo === "gasto" ? t.valor >= 0 : t.valor <= 0) return null;
  if (r.conta_id && r.conta_id !== t.conta_id) return null;
  if (!casaPadrao(r.padrao_descricao, t.descricao)) return null;
  const dist = Math.abs(diferencaDias(t.data, oc.vencimento));
  if (dist > janela) return null;
  const difValor = Math.abs(Math.abs(t.valor) - oc.valor_previsto) / oc.valor_previsto;
  return dist + difValor * 30; // 10% de diferença de valor "custa" 3 dias de distância
}

export interface ResultadoConciliacao {
  conciliadas: number;
  alertas: number;
}

/** Associa lançamentos do extrato às ocorrências pendentes e gera alertas (atraso, valor diferente). */
export async function conciliar(): Promise<ResultadoConciliacao> {
  await garantirOcorrencias();
  const res: ResultadoConciliacao = { conciliadas: 0, alertas: 0 };
  const hoje = hojeISO();
  const recenteDesde = inicioMes(hoje, -1); // alertas só para o mês atual e o anterior
  const novosAlertas: NovoAlerta[] = [];

  // Leituras independentes em paralelo (cada ida ao banco custa ~150 ms).
  const [pendentes, usadasLista, atrasadas, aVencer] = await Promise.all([
    sql<(Recorrente & { oc_id: number; vencimento: string; oc_previsto: number; oc_competencia: string })[]>`
      select r.*, o.id as oc_id, o.vencimento, o.valor_previsto as oc_previsto, o.competencia as oc_competencia
      from ocorrencias o join recorrentes r on r.id = o.recorrente_id
      where o.status = 'pendente' and not o.manual and r.padrao_descricao is not null
      order by o.vencimento`,
    sql<{ transacao_id: string }[]>`select transacao_id from ocorrencias where transacao_id is not null`,
    // Atrasos: só do mês atual e do anterior, para não lotar de alertas antigos.
    sql<{ id: number; nome: string; tipo: string; vencimento: string; valor_previsto: number; recorrente_id: number }[]>`
      select o.id, r.nome, r.tipo, o.vencimento, o.valor_previsto, r.id as recorrente_id
      from ocorrencias o join recorrentes r on r.id = o.recorrente_id
      where o.status = 'pendente' and o.vencimento < ${somarDias(hoje, -DIAS_ATRASO_ALERTA)}
        and o.competencia >= ${recenteDesde}`,
    // Gastos que vencem nos próximos dias: aviso antes, uma vez por ocorrência.
    sql<{ id: number; nome: string; vencimento: string; valor_previsto: number; recorrente_id: number }[]>`
      select o.id, r.nome, o.vencimento, o.valor_previsto, r.id as recorrente_id
      from ocorrencias o join recorrentes r on r.id = o.recorrente_id
      where o.status = 'pendente' and r.tipo = 'gasto'
        and o.vencimento between ${hoje} and ${somarDias(hoje, DIAS_AVISO_VENCER)}`,
  ]);

  const pagas = new Set<number>();
  if (pendentes.length) {
    const minData = somarDias(pendentes[0].vencimento, -JANELA_DIAS);
    const usadas = new Set(usadasLista.map((x) => x.transacao_id));
    const transacoes = await sql<Candidata[]>`
      select t.id, t.data, t.descricao, t.valor, t.conta_id from transacoes t
      where t.data >= ${minData} and (${noDiaADia()}
        or t.conta_id in (select conta_id from recorrentes where ativo and conta_id is not null))`;
    const doDiaADia = new Set((await sql<{ id: string }[]>`select id from contas where papel = 'dia_a_dia'`).map((c) => c.id));

    const pares: { oc: number; tx: string; recorrente: number; valor: number }[] = [];
    for (const p of pendentes) {
      let melhor: { t: Candidata; nota: number } | null = null;
      for (const t of transacoes) {
        if (usadas.has(t.id)) continue;
        // Conta guardada ou só acompanhada não paga fixo, a não ser que o fixo aponte para ela.
        if (!p.conta_id && !doDiaADia.has(t.conta_id)) continue;
        const nota = pontuar(p, { vencimento: p.vencimento, valor_previsto: p.oc_previsto }, t);
        if (nota != null && (!melhor || nota < melhor.nota)) melhor = { t, nota };
      }
      if (!melhor) continue;
      usadas.add(melhor.t.id);
      pagas.add(p.oc_id);
      const real = Math.abs(melhor.t.valor);
      pares.push({ oc: p.oc_id, tx: melhor.t.id, recorrente: p.id, valor: real });

      const dif = (real - p.oc_previsto) / p.oc_previsto;
      // Ao conciliar o histórico (ex.: fixo criado com início no passado), meses antigos não geram alerta.
      if (Math.abs(dif) * 100 > p.tolerancia_pct && p.oc_competencia >= recenteDesde) {
        novosAlertas.push({ chave: `valor:${p.oc_id}`, tipo: "valor_diferente",
          titulo: `${p.nome}: valor ${dif > 0 ? "maior" : "menor"} que o previsto`, valor: real,
          detalhes: { previsto: p.oc_previsto, real, variacao_pct: Math.round(dif * 100), data: melhor.t.data, recorrente_id: p.id } });
      }
    }

    // Todas as conciliações automáticas numa instrução só (os dois lados já estão livres).
    if (pares.length) {
      await sql`
        with v as (
          select * from unnest(${pares.map((x) => x.oc)}::bigint[], ${pares.map((x) => x.tx)}::text[],
                               ${pares.map((x) => x.recorrente)}::int[], ${pares.map((x) => x.valor)}::numeric[])
            as v(oc, tx, recorrente, valor)
        ),
        liga as (update transacoes t set recorrente_id = v.recorrente from v where t.id = v.tx returning 1)
        update ocorrencias o set status = 'pago', transacao_id = v.tx, valor_real = v.valor, manual = false, atualizado_em = now()
        from v where o.id = v.oc`;
      res.conciliadas = pares.length;
    }
  }

  for (const a of atrasadas) {
    if (pagas.has(a.id)) continue; // acabou de ser conciliada
    novosAlertas.push({ chave: `atrasado:${a.id}`, tipo: "fixo_atrasado",
      titulo: a.tipo === "gasto" ? `${a.nome}: pagamento não encontrado` : `${a.nome}: recebimento não encontrado`,
      valor: a.valor_previsto, detalhes: { vencimento: a.vencimento, recorrente_id: a.recorrente_id, data: a.vencimento } });
  }
  for (const a of aVencer) {
    if (pagas.has(a.id)) continue;
    novosAlertas.push({ chave: `avencer:${a.id}`, tipo: "fixo_a_vencer", titulo: `${a.nome} vence em breve`,
      valor: a.valor_previsto, detalhes: { vencimento: a.vencimento, recorrente_id: a.recorrente_id, data: a.vencimento } });
  }
  res.alertas = await alertarVarios(novosAlertas);
  await limparAlertasDeFixos(); // depois de conciliar, para valer já para o que acabou de ser pago
  return res;
}

/** Avisos de atraso e de vencimento que perderam o sentido (pago, ignorado, apagado ou já vencido) somem se não foram lidos. */
async function limparAlertasDeFixos(): Promise<void> {
  await sql`
    delete from alertas a
    where not a.lido and (
      (a.tipo = 'fixo_atrasado' and a.chave like 'atrasado:%'
        and not exists (select 1 from ocorrencias o where 'atrasado:' || o.id = a.chave and o.status = 'pendente'))
      or (a.tipo = 'fixo_a_vencer' and a.chave like 'avencer:%'
        and not exists (select 1 from ocorrencias o where 'avencer:' || o.id = a.chave and o.status = 'pendente' and o.vencimento >= ${hojeISO()})))`;
}

export interface NovoAlerta {
  chave: string | null;
  tipo: string;
  titulo: string;
  valor: number;
  detalhes: Record<string, unknown>;
  transacao_id?: string | null;
}

/** Grava vários alertas numa instrução só; os repetidos (mesma chave ou mesma transação+tipo) são ignorados. */
export async function alertarVarios(lista: NovoAlerta[]): Promise<number> {
  if (!lista.length) return 0;
  const linhas = lista.map((a) => ({
    chave: a.chave, tipo: a.tipo, titulo: a.titulo, valor: a.valor,
    // Objeto direto: o driver já serializa para jsonb. JSON.stringify aqui gravaria um texto dentro do JSON.
    detalhes: a.detalhes, transacao_id: a.transacao_id ?? null,
  }));
  const r = await sql`
    insert into alertas ${sql(linhas, "chave", "tipo", "titulo", "valor", "detalhes", "transacao_id")}
    on conflict do nothing returning id`;
  return r.length;
}

export async function alertar(chave: string, tipo: string, titulo: string, valor: number, detalhes: Record<string, unknown>): Promise<number> {
  return alertarVarios([{ chave, tipo, titulo, valor, detalhes }]);
}

export async function marcarPago(ocorrenciaId: number, transacaoId: string | null, manual: boolean): Promise<void> {
  await sql.begin(async (tx) => {
    const [oc] = await tx<{ recorrente_id: number; transacao_id: string | null }[]>`
      select recorrente_id, transacao_id from ocorrencias where id = ${ocorrenciaId} for update`;
    if (!oc) throw new Error("Ocorrência não encontrada");
    if (oc.transacao_id) await tx`update transacoes set recorrente_id = null where id = ${oc.transacao_id}`;
    let valorReal: number | null = null;
    if (transacaoId) {
      const [t] = await tx<{ valor: number }[]>`
        update transacoes set recorrente_id = ${oc.recorrente_id} where id = ${transacaoId} returning valor`;
      if (!t) throw new Error("Transação não encontrada");
      valorReal = Math.abs(t.valor);
      // Se a transação estava em outra ocorrência, libera aquela.
      await tx`
        update ocorrencias set transacao_id = null, valor_real = null, status = 'pendente', manual = false, atualizado_em = now()
        where transacao_id = ${transacaoId} and id <> ${ocorrenciaId}`;
    }
    await tx`
      update ocorrencias set status = 'pago', transacao_id = ${transacaoId}, valor_real = ${valorReal},
        manual = ${manual}, atualizado_em = now()
      where id = ${ocorrenciaId}`;
  });
  await limparAlertasDeFixos();
}

export async function ignorarOcorrencia(id: number): Promise<void> {
  await soltarTransacao(id);
  await sql`update ocorrencias set status = 'ignorado', transacao_id = null, valor_real = null, manual = true, atualizado_em = now() where id = ${id}`;
  await limparAlertasDeFixos();
}

export async function reabrirOcorrencia(id: number): Promise<void> {
  await soltarTransacao(id);
  await sql`update ocorrencias set status = 'pendente', transacao_id = null, valor_real = null, manual = false, atualizado_em = now() where id = ${id}`;
  await sql`delete from alertas where chave in (${`valor:${id}`}, ${`atrasado:${id}`}) and not lido`;
}

async function soltarTransacao(ocorrenciaId: number): Promise<void> {
  await sql`
    update transacoes set recorrente_id = null
    where id = (select transacao_id from ocorrencias where id = ${ocorrenciaId})`;
}

/** Lançamentos que podem ser o pagamento de uma ocorrência (janela larga, para escolha manual). */
export async function candidatas(ocorrenciaId: number) {
  const [p] = await sql<(Recorrente & { vencimento: string; oc_previsto: number })[]>`
    select r.*, o.vencimento, o.valor_previsto as oc_previsto
    from ocorrencias o join recorrentes r on r.id = o.recorrente_id where o.id = ${ocorrenciaId}`;
  if (!p) throw new Error("Ocorrência não encontrada");
  const sinal = p.tipo === "gasto" ? sql`valor < 0` : sql`valor > 0`;
  const lista = await sql<(Candidata & { conta_nome: string; categoria_nome: string | null; ocupada: boolean })[]>`
    select t.id, t.data, t.descricao, t.valor, t.conta_id, coalesce(c.apelido, c.nome) as conta_nome, cat.nome as categoria_nome,
           exists (select 1 from ocorrencias o where o.transacao_id = t.id and o.id <> ${ocorrenciaId}) as ocupada
    from transacoes t join contas c on c.id = t.conta_id left join categorias cat on cat.id = t.categoria_id
    where ${sinal} and t.data between ${somarDias(p.vencimento, -25)} and ${somarDias(p.vencimento, 25)}`;
  return lista
    .map((t) => {
      const difValor = Math.abs(Math.abs(t.valor) - p.oc_previsto) / p.oc_previsto;
      const nota = Math.abs(diferencaDias(t.data, p.vencimento)) + difValor * 30 - (casaPadrao(p.padrao_descricao, t.descricao) ? 50 : 0)
        + (p.categoria_id && t.categoria_nome == null ? 5 : 0);
      return { ...t, nota, casaPadrao: casaPadrao(p.padrao_descricao, t.descricao) };
    })
    .sort((a, b) => a.nota - b.nota)
    .slice(0, 30);
}
