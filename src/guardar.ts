// Reserva em meses, orçamento da semana e assinaturas, com os dados do banco.
import { sql } from "./db.js";
import { chaveDescricao } from "./analise.js";
import { inicioComum, orcamentoDaSemana, reservaEmMeses, resumirAssinatura, semanaDoMes, type OrcamentoMes } from "./calculo-guardar.js";
import type { Limite } from "./calculo-limite.js";
import { contaNosTotais, noDiaADia } from "./filtros.js";
import { hojeISO, inicioMes, somarDias } from "./datas.js";

const arred = (v: number) => Math.round(v * 100) / 100;
const MESES_RESERVA = 3;

export async function situacaoReserva() {
  const mes = inicioMes(hojeISO());
  const de = inicioMes(mes, -MESES_RESERVA);
  const [contas, categorias] = await Promise.all([
    sql<{ nome: string; saldo: number }[]>`
      select coalesce(apelido, nome) as nome, saldo from contas where papel = 'reserva' and tipo = 'BANK' order by 1`,
    // Todas as categorias de gasto, com o total dos meses completos; `meses` é igual em todas as linhas.
    sql<{ id: number | null; nome: string; icone: string | null; essencial: boolean; total: number; meses: number }[]>`
      with g as (
        select t.categoria_id, -sum(t.valor) as total
        from transacoes t left join categorias c on c.id = t.categoria_id
        where t.valor < 0 and t.data >= ${de} and t.data < ${mes} and ${contaNosTotais()} group by 1),
      m as (select count(distinct date_trunc('month', t.data))::int as n from transacoes t
        where t.data >= ${de} and t.data < ${mes} and ${noDiaADia()})
      select c.id, c.nome, c.icone, c.essencial, coalesce(g.total, 0) as total, m.n as meses
      from categorias c left join g on g.categoria_id = c.id cross join m
      where c.tipo <> 'ganho' and (not c.ignorar_em_totais or g.total > 0)
      union all select null, 'Sem categoria', null, false, g.total, m.n from g cross join m where g.categoria_id is null
      order by 5 desc, 2`,
  ]);
  const meses = Math.max(1, categorias[0]?.meses ?? 0);
  const linhas = categorias.map((c) => ({ id: c.id, nome: c.nome, icone: c.icone, essencial: c.essencial, porMes: arred(c.total / meses) }));
  const essencialMes = arred(categorias.filter((c) => c.essencial).reduce((s, c) => s + c.total, 0) / meses);
  const guardado = arred(contas.reduce((s, c) => s + c.saldo, 0));
  return {
    contas, guardado, essencialMes, mesesUsados: categorias[0]?.meses ?? 0, de, ate: somarDias(mes, -1),
    ...reservaEmMeses(guardado, essencialMes), categorias: linhas,
    // Pix e lançamentos sem categoria podem esconder um gasto essencial (ex.: aluguel pago por Pix).
    semClassificar: arred(linhas.filter((c) => !c.essencial && (c.id == null || c.nome === "Transferências")).reduce((s, c) => s + c.porMes, 0)),
  };
}

export async function situacaoSemana(hoje: string) {
  const s = semanaDoMes(hoje);
  const mes = inicioMes(hoje), proximo = inicioMes(hoje, 1);
  const linhas = await sql<(OrcamentoMes & { icone: string | null })[]>`
    select o.categoria_id, c.nome, c.icone, o.valor,
      coalesce(g.fixos, 0) + coalesce((
        select sum(oc.valor_previsto) from ocorrencias oc join recorrentes r on r.id = oc.recorrente_id
        where oc.status = 'pendente' and r.tipo = 'gasto' and r.categoria_id = o.categoria_id and oc.competencia = ${mes}), 0) as fixos,
      coalesce(g.antes, 0) as antes, coalesce(g.semana, 0) as "naSemana"
    from orcamentos o join categorias c on c.id = o.categoria_id
    left join lateral (
      select -sum(t.valor) filter (where t.recorrente_id is not null) as fixos,
             -sum(t.valor) filter (where t.recorrente_id is null and t.data < ${s.de}) as antes,
             -sum(t.valor) filter (where t.recorrente_id is null and t.data between ${s.de} and ${s.ate}) as semana
      from transacoes t
      where t.categoria_id = o.categoria_id and t.valor < 0 and ${noDiaADia()} and t.data >= ${mes} and t.data < ${proximo}) g on true
    where o.ativo and c.nome <> 'Assinaturas' order by c.nome`;
  return { ...s, orcamentos: linhas.map((l) => ({ ...orcamentoDaSemana(l, s), icone: l.icone })) };
}

/** Junta a semana com o limite por dia, que continua mandando: a semana nunca libera mais do que ele. */
export function fecharSemana(s: Awaited<ReturnType<typeof situacaoSemana>>, limite: Limite) {
  const livre = Math.min(Math.max(0, limite.livre), arred(limite.porDia * s.diasRestantes));
  const restaOrcamentos = arred(s.orcamentos.reduce((t, o) => t + Math.max(0, o.resta), 0));
  return { ...s, livre, restaOrcamentos, orcamentosPassam: restaOrcamentos > livre };
}

// ───────────────────────── Assinaturas ─────────────────────────

export type Decisao = "manter" | "cancelar" | "nao_e";

export async function decisoesAssinaturas(): Promise<Map<string, { decisao: Decisao; decidido_em: string }>> {
  const l = await sql<{ chave: string; decisao: Decisao; decidido_em: string }[]>`select chave, decisao, decidido_em from assinaturas`;
  return new Map(l.map((x) => [x.chave, x]));
}

export async function listarAssinaturas() {
  const hoje = hojeISO();
  const [lista, decisoes] = await Promise.all([
    // Vale a categoria do lançamento ou a do fixo ligado a ele.
    sql<{ data: string; descricao: string; valor: number }[]>`
      select t.data, t.descricao, -t.valor as valor
      from transacoes t left join recorrentes r on r.id = t.recorrente_id
      where t.valor < 0 and t.data >= ${somarDias(hoje, -800)} and ${noDiaADia()} and coalesce(t.parcelas_total, 1) <= 1
        and exists (select 1 from categorias c where c.id in (t.categoria_id, r.categoria_id)
                    and (c.nome = 'Assinaturas' or 'video streaming' = any(c.categorias_pluggy)))
      order by t.data, t.id`,
    decisoesAssinaturas(),
  ]);
  const grupos = new Map<string, typeof lista>();
  for (const t of lista) {
    const chave = chaveDescricao(t.descricao) || t.descricao.toLowerCase().slice(0, 60);
    grupos.set(chave, [...(grupos.get(chave) ?? []), t] as typeof lista);
  }
  const itens = [...grupos].map(([chave, g]) => {
    const d = decisoes.get(chave);
    const r = resumirAssinatura(g, hoje);
    return {
      chave, nome: chave.replace(/(^|\s)\S/g, (x) => x.toUpperCase()), busca: inicioComum(g.map((t) => t.descricao)), ...r,
      decisao: d?.decisao ?? null, decididoEm: d?.decidido_em ?? null,
      cobradaDepois: d?.decisao === "cancelar" && r.ultima.data > d.decidido_em,
    };
  });
  const validas = itens.filter((i) => i.decisao !== "nao_e");
  const somar = (l: typeof itens, k: "mensal" | "anual") => arred(l.reduce((s, i) => s + i[k], 0));
  const cancelar = validas.filter((i) => i.decisao === "cancelar");
  return {
    itens: validas.sort((a, b) => b.mensal - a.mensal || b.ultima.data.localeCompare(a.ultima.data)),
    descartadas: itens.filter((i) => i.decisao === "nao_e").map((i) => ({ chave: i.chave, nome: i.nome })),
    resumo: { mensal: somar(validas, "mensal"), anual: somar(validas, "anual"), economiaMensal: somar(cancelar, "mensal"), economiaAnual: somar(cancelar, "anual") },
  };
}
