// Projeção de saldo: fim do mês atual e próximos meses, a partir de fixos, parcelas e média de variáveis.
import { sql } from "./db.js";
import { parcelasFuturas } from "./analise.js";
import { casaPadrao, garantirOcorrencias, type Recorrente } from "./fixos.js";
import { contaNosTotais } from "./filtros.js";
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
  t.recorrente_id is null and coalesce(t.parcelas_total, 0) <= 1 and ${contaNosTotais()}`;

/** O lançamento tem o texto de um fixo ativo do mesmo tipo? (mesmo sem vínculo, ex.: antes do início do fixo) */
function ehDeFixo(t: { valor: number; descricao: string }, fixos: Pick<Recorrente, "tipo" | "padrao_descricao">[]) {
  const tipo = t.valor < 0 ? "gasto" : "ganho";
  return fixos.some((r) => r.tipo === tipo && casaPadrao(r.padrao_descricao, t.descricao));
}

async function mediasVariaveis(mesAtual: string) {
  // Meses completos da média + mês atual. Lançamentos com o texto de um fixo ativo ficam de fora,
  // senão eles entram na média e de novo como fixo (contagem em dobro).
  const [linhas, fixos] = await Promise.all([
    sql<{ mes: string; atual: boolean; valor: number; descricao: string }[]>`
      select to_char(date_trunc('month', t.data), 'YYYY-MM-DD') as mes, t.data >= ${mesAtual} as atual,
             t.valor, t.descricao
      from transacoes t left join categorias c on c.id = t.categoria_id
      where t.data >= ${inicioMes(mesAtual, -MESES_MEDIA)} and ${filtroVariavel()}`,
    sql<Pick<Recorrente, "tipo" | "padrao_descricao">[]>`
      select tipo, padrao_descricao from recorrentes where ativo and padrao_descricao is not null`,
  ]);
  const meses = new Set<string>();
  let gastoTotal = 0, ganhoTotal = 0, gastoNoMes = 0;
  for (const l of linhas) {
    if (!l.atual) meses.add(l.mes);
    if (ehDeFixo(l, fixos)) continue;
    if (l.atual) {
      if (l.valor < 0) gastoNoMes -= l.valor;
    } else if (l.valor < 0) gastoTotal -= l.valor; else ganhoTotal += l.valor;
  }
  const n = Math.max(1, meses.size);
  return { mesesNaMedia: meses.size, gastoMedio: gastoTotal / n, ganhoMedio: ganhoTotal / n, gastoNoMes };
}

/** Saldo das contas correntes no fim de cada um dos últimos meses, reconstruído a partir do saldo atual. */
function movimentosConta(mesAtual: string, meses: number) {
  return sql<{ mes: string; movimento: number }[]>`
    select to_char(date_trunc('month', t.data), 'YYYY-MM-DD') as mes, sum(t.valor) as movimento
    from transacoes t join contas ct on ct.id = t.conta_id
    where ct.tipo = 'BANK' and ct.papel = 'dia_a_dia' and t.data >= ${inicioMes(mesAtual, -meses + 1)}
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
    sql<{ tipo: string; saldo: number }[]>`select tipo, saldo from contas where papel = 'dia_a_dia'`,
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
  const ganhosVarRestantes = comGanhosVar ? arred((medias.ganhoMedio / diasMes) * diasRestantes) : 0; // proporcional aos dias, como os gastos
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
