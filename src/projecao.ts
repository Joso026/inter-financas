// Projeção de saldo: fim do mês atual e próximos meses, a partir de fixos, parcelas e média de variáveis.
import { sql } from "./db.js";
import { parcelasFuturas } from "./analise.js";
import { garantirOcorrencias, type Recorrente } from "./fixos.js";
import { hojeISO, inicioMes, paraData, ultimoDiaMes } from "./datas.js";

const MESES_MEDIA = 3; // meses completos usados na média de gastos variáveis

/** O fixo acontece nesta competência? (sem limite de janela, para projetar longe) */
export function ocorreNoMes(r: Recorrente, competencia: string): boolean {
  if (!r.ativo) return false;
  if (competencia < inicioMes(r.inicio)) return false;
  if (r.fim && competencia > inicioMes(r.fim)) return false;
  if (r.frequencia === "anual") return paraData(competencia).getUTCMonth() + 1 === r.mes;
  return true;
}

// "Variável" = não vinculado a um fixo, não parcelado e fora das categorias ignoradas nos totais.
const filtroVariavel = () => sql`
  t.recorrente_id is null and coalesce(t.parcelas_total, 0) <= 1 and not coalesce(c.ignorar_em_totais, false)`;

async function mediasVariaveis(mesAtual: string) {
  // Uma consulta só: meses completos da média + mês atual (marcado por "atual").
  const linhas = await sql<{ mes: string; atual: boolean; saidas: number; entradas: number }[]>`
    select to_char(date_trunc('month', t.data), 'YYYY-MM-DD') as mes, t.data >= ${mesAtual} as atual,
           coalesce(-sum(t.valor) filter (where t.valor < 0), 0) as saidas,
           coalesce(sum(t.valor) filter (where t.valor > 0), 0) as entradas
    from transacoes t left join categorias c on c.id = t.categoria_id
    where t.data >= ${inicioMes(mesAtual, -MESES_MEDIA)} and ${filtroVariavel()}
    group by 1, 2`;
  const completos = linhas.filter((l) => !l.atual);
  const atual = linhas.filter((l) => l.atual);
  const n = Math.max(1, completos.length);
  return {
    mesesNaMedia: completos.length,
    gastoMedio: completos.reduce((s, l) => s + l.saidas, 0) / n,
    ganhoMedio: completos.reduce((s, l) => s + l.entradas, 0) / n,
    gastoNoMes: atual.reduce((s, l) => s + l.saidas, 0),
    ganhoNoMes: atual.reduce((s, l) => s + l.entradas, 0),
  };
}

/** Saldo das contas correntes no fim de cada um dos últimos meses, reconstruído a partir do saldo atual. */
function movimentosConta(mesAtual: string, meses: number) {
  return sql<{ mes: string; movimento: number }[]>`
    select to_char(date_trunc('month', t.data), 'YYYY-MM-DD') as mes, sum(t.valor) as movimento
    from transacoes t join contas ct on ct.id = t.conta_id
    where ct.tipo = 'BANK' and t.data >= ${inicioMes(mesAtual, -meses + 1)}
    group by 1`;
}

function saldoHistorico(saldoAtual: number, mesAtual: string, meses: number, linhas: { mes: string; movimento: number }[]) {
  const mov = new Map(linhas.map((l) => [l.mes, l.movimento]));
  // Fim do mês m = saldo atual − movimentos de todos os meses depois de m.
  const resultado: { competencia: string; saldoFinal: number }[] = [];
  let saldo = saldoAtual - (mov.get(mesAtual) ?? 0); // fim do mês passado
  for (let k = 1; k < meses; k++) {
    const comp = inicioMes(mesAtual, -k);
    resultado.unshift({ competencia: comp, saldoFinal: arred(saldo) });
    saldo -= mov.get(comp) ?? 0;
  }
  return resultado;
}

const arred = (v: number) => Math.round(v * 100) / 100;

export async function projetar(opcoes: { meses?: number; ganhosVariaveis?: boolean } = {}) {
  const meses = Math.min(24, Math.max(1, opcoes.meses ?? 12));
  const comGanhosVar = Boolean(opcoes.ganhosVariaveis);
  const hoje = hojeISO();
  const mesAtual = inicioMes(hoje);
  const diasMes = ultimoDiaMes(mesAtual);
  const diaHoje = paraData(hoje).getUTCDate();
  const diasRestantes = diasMes - diaHoje;

  await garantirOcorrencias(); // no máximo uma vez por dia; alterações de fixos já regeram na hora

  // Tudo independente: uma rodada de consultas em paralelo em vez de 7 em sequência.
  const HIST_MESES = 7;
  const [contas, medias, { porMes }, pendentes, recorrentes, movimentos] = await Promise.all([
    sql<{ tipo: string; saldo: number }[]>`select tipo, saldo from contas`,
    mediasVariaveis(mesAtual),
    parcelasFuturas(),
    sql<{ nome: string; tipo: string; vencimento: string; valor_previsto: number }[]>`
      select r.nome, r.tipo, o.vencimento, o.valor_previsto
      from ocorrencias o join recorrentes r on r.id = o.recorrente_id
      where o.competencia = ${mesAtual} and o.status = 'pendente'
      order by o.vencimento`,
    sql<Recorrente[]>`select * from recorrentes where ativo`,
    movimentosConta(mesAtual, HIST_MESES),
  ]);
  const saldoAtual = arred(contas.filter((c) => c.tipo === "BANK").reduce((s, c) => s + c.saldo, 0));
  const faturaCartao = arred(contas.filter((c) => c.tipo === "CREDIT").reduce((s, c) => s + c.saldo, 0));
  const parcelasDe = (comp: string) => porMes.find((p) => p.competencia === comp)?.total ?? 0;

  // ── Mês atual ──
  const ganhosAReceber = arred(pendentes.filter((p) => p.tipo === "ganho").reduce((s, p) => s + p.valor_previsto, 0));
  const gastosAPagar = arred(pendentes.filter((p) => p.tipo === "gasto").reduce((s, p) => s + p.valor_previsto, 0));
  const parcelasMes = parcelasDe(mesAtual);
  const variaveisRestantes = arred((medias.gastoMedio / diasMes) * diasRestantes);
  const ganhosVarRestantes = comGanhosVar ? arred(Math.max(0, medias.ganhoMedio - medias.ganhoNoMes)) : 0;
  const saldoFimMes = arred(saldoAtual + ganhosAReceber + ganhosVarRestantes - gastosAPagar - parcelasMes - variaveisRestantes);

  // ── Próximos meses ──
  const futuro: {
    competencia: string; ganhosFixos: number; ganhosVariaveis: number; gastosFixos: number;
    parcelas: number; variaveis: number; resultado: number; saldoFinal: number;
  }[] = [];
  let saldo = saldoFimMes;
  for (let k = 1; k <= meses; k++) {
    const comp = inicioMes(hoje, k);
    const doMes = recorrentes.filter((r) => ocorreNoMes(r, comp));
    const ganhosFixos = arred(doMes.filter((r) => r.tipo === "ganho").reduce((s, r) => s + r.valor_previsto, 0));
    const gastosFixos = arred(doMes.filter((r) => r.tipo === "gasto").reduce((s, r) => s + r.valor_previsto, 0));
    const parcelas = arred(parcelasDe(comp));
    const variaveis = arred(medias.gastoMedio);
    const ganhosVariaveis = comGanhosVar ? arred(medias.ganhoMedio) : 0;
    const resultado = arred(ganhosFixos + ganhosVariaveis - gastosFixos - parcelas - variaveis);
    saldo = arred(saldo + resultado);
    futuro.push({ competencia: comp, ganhosFixos, ganhosVariaveis, gastosFixos, parcelas, variaveis, resultado, saldoFinal: saldo });
  }

  return {
    hoje,
    saldoAtual,
    faturaCartao,
    premissas: {
      mesesNaMedia: medias.mesesNaMedia,
      gastoVariavelMedio: arred(medias.gastoMedio),
      ganhoVariavelMedio: arred(medias.ganhoMedio),
      incluiGanhosVariaveis: comGanhosVar,
    },
    mes: {
      competencia: mesAtual,
      diasRestantes,
      ganhosAReceber,
      ganhosVariaveisRestantes: ganhosVarRestantes,
      gastosAPagar,
      parcelas: parcelasMes,
      variaveisRestantes,
      gastoVariavelNoMes: arred(medias.gastoNoMes),
      ritmoVariavel: arred(medias.gastoNoMes + variaveisRestantes), // quanto o mês deve fechar em variáveis
      saldoFimMes,
      pendentes,
    },
    historico: saldoHistorico(saldoAtual, mesAtual, HIST_MESES, movimentos),
    futuro,
  };
}
