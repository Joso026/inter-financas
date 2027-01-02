// Resumo para o widget do celular: poucos números, já formatados, acessíveis só com o token do widget.
// O token (WIDGET_TOKEN) é separado da senha do painel: só lê este resumo e pode ser trocado a qualquer hora.
import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { sql } from "./db.js";
import { projetar } from "./projecao.js";
import { contaNosTotais } from "./filtros.js";
import { situacaoLimite } from "./limite.js";
import { hojeISO, inicioMes } from "./datas.js";

const PREFIXO = "/api/widget/";

/** Aceita o token no caminho (/api/widget/<token>, para apps que só fazem GET simples) ou em "Authorization: Bearer". */
export function widgetAutorizado(req: IncomingMessage, caminho: string): boolean {
  const esperado = process.env.WIDGET_TOKEN?.trim();
  if (!esperado || esperado.length < 32) return false;
  const doCaminho = caminho.startsWith(PREFIXO) ? decodeURIComponent(caminho.slice(PREFIXO.length)) : "";
  const doCabecalho = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  const recebido = doCaminho || doCabecalho;
  if (!recebido) return false;
  // Compara os hashes: mesmo tamanho sempre, sem vazar o tamanho do token pelo tempo de resposta.
  const h = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(h(recebido), h(esperado));
}

export const ehRotaWidget = (caminho: string) => caminho === "/api/widget" || caminho.startsWith(PREFIXO);

const brl = (v: number) =>
  (Math.abs(v) < 0.005 ? 0 : v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const horaSP = (d: Date) =>
  d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export async function resumoWidget() {
  const hoje = hojeISO();
  const mes = inicioMes(hoje);
  const [p, lim, [totais], [ultimo], [{ atrasados }], [{ alertas }], [sync]] = await Promise.all([
    projetar({ meses: 1, ganhosVariaveis: true }),
    situacaoLimite(),
    sql<{ entradas: number; saidas: number; gasto_hoje: number }[]>`
      select coalesce(sum(t.valor) filter (where t.valor > 0), 0) as entradas,
             coalesce(-sum(t.valor) filter (where t.valor < 0), 0) as saidas,
             coalesce(-sum(t.valor) filter (where t.valor < 0 and t.data = ${hoje}), 0) as gasto_hoje
      from transacoes t left join categorias c on c.id = t.categoria_id
      where t.data >= ${mes} and ${contaNosTotais()}`,
    sql<{ data: string; descricao: string; valor: number }[]>`
      select t.data, t.descricao, t.valor from transacoes t left join categorias c on c.id = t.categoria_id
      where t.valor < 0 and ${contaNosTotais()}
      order by t.data desc, t.id desc limit 1`,
    sql<{ atrasados: number }[]>`
      select count(*)::int as atrasados from ocorrencias
      where status = 'pendente' and competencia = ${mes} and vencimento < ${hoje}`,
    sql<{ alertas: number }[]>`select count(*)::int as alertas from alertas where not lido`,
    sql<{ fim: Date | null; erro: string | null }[]>`select fim, erro from sincronizacoes order by id desc limit 1`,
  ]);
  const proxima = lim.proximas.find((c) => c.tipo === "gasto");
  const resultado = totais.entradas - totais.saidas;
  return {
    saldo: p.saldoAtual,
    saldoTxt: brl(p.saldoAtual),
    previstoFimMes: p.mes.saldoFimMes,
    previstoFimMesTxt: brl(p.mes.saldoFimMes),
    limiteDia: lim.limite.porDia,
    limiteDiaTxt: lim.limite.falta > 0 ? `faltam ${brl(lim.limite.falta)}` : brl(lim.limite.porDia),
    limiteAteTxt: diaMes(lim.limite.ate),
    proximaContaTxt: proxima
      ? `${proxima.nome.slice(0, 24)} · ${brl(proxima.valor)} · ${proxima.atrasada ? "venceu" : "vence"} ${diaMes(proxima.vencimento)}`
      : "nenhuma nos próximos 7 dias",
    gastoMes: totais.saidas,
    gastoMesTxt: brl(totais.saidas),
    entradasMesTxt: brl(totais.entradas),
    resultadoMes: Math.round(resultado * 100) / 100,
    resultadoMesTxt: (resultado > 0 ? "+" : "") + brl(resultado),
    gastoHojeTxt: brl(totais.gasto_hoje),
    ultimoGastoTxt: ultimo ? `${brl(-ultimo.valor)} · ${ultimo.descricao.replace(/\s+/g, " ").slice(0, 40)}` : "",
    fixosAtrasados: atrasados,
    alertasNaoLidos: alertas,
    sincronizadoTxt: sync?.fim ? horaSP(new Date(sync.fim)) : "",
    erroSincronizacao: Boolean(sync?.erro),
    geradoTxt: horaSP(new Date()),
  };
}
