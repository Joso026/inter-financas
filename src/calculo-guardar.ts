// Contas puras da reserva em meses, do orçamento da semana e das assinaturas. Sem banco aqui, para testar cada regra.
import { diferencaDias, inicioMes, paraData, somarDias } from "./datas.js";

const arred = (v: number) => Math.round(v * 100) / 100;
const paraBaixo = (v: number) => Math.floor(v * 100 + 1e-6) / 100;

// ───────────────────────── Reserva ─────────────────────────

/** Por quantos meses o dinheiro guardado paga o essencial. null = ainda não há gasto essencial para comparar. */
export function reservaEmMeses(guardado: number, essencialMes: number) {
  if (essencialMes <= 0) return { meses: null, proximoMarco: null };
  const meses = Math.max(0, guardado) / essencialMes;
  const alvo = [1, 3, 6].find((m) => meses < m);
  return {
    meses: Math.floor(meses * 10 + 1e-6) / 10, // para baixo: nunca promete mais do que tem
    proximoMarco: alvo ? { meses: alvo, valor: arred(alvo * essencialMes), falta: arred(alvo * essencialMes - Math.max(0, guardado)) } : null,
  };
}

// ───────────────────────── Semana ─────────────────────────

/** Semana de segunda a domingo, cortada no começo e no fim do mês. */
export function semanaDoMes(hoje: string) {
  const diaSemana = (paraData(hoje).getUTCDay() + 6) % 7; // 0 = segunda
  const fimMes = somarDias(inicioMes(hoje, 1), -1);
  const de = [somarDias(hoje, -diaSemana), inicioMes(hoje)].sort()[1];
  const ate = [somarDias(hoje, 6 - diaSemana), fimMes].sort()[0];
  return { de, ate, fimMes, dias: diferencaDias(ate, de) + 1, diasRestantes: diferencaDias(ate, hoje) + 1, diasDepois: diferencaDias(fimMes, ate) };
}

export interface OrcamentoMes {
  categoria_id: number;
  nome: string;
  valor: number;       // limite do mês
  fixos: number;       // fixos da categoria no mês (pagos + a pagar): saem antes de dividir
  antes: number;       // variáveis gastos no mês antes desta semana
  naSemana: number;    // variáveis gastos nesta semana
}

/**
 * Divide o que restava do mês no começo da semana pelos dias que faltavam. Gastar demais numa semana
 * diminui as próximas sozinho, porque a conta é refeita a partir do que sobrou.
 */
export function orcamentoDaSemana(o: OrcamentoMes, s: ReturnType<typeof semanaDoMes>) {
  const restava = arred(o.valor - o.fixos - o.antes);
  const limite = restava > 0 ? paraBaixo((restava * s.dias) / (s.dias + s.diasDepois)) : 0;
  const sobraMes = arred(restava - o.naSemana);
  return {
    categoria_id: o.categoria_id, nome: o.nome, limite, gasto: arred(o.naSemana), resta: arred(limite - o.naSemana),
    // Quanto cabe em cada semana cheia daqui para frente; null se o mês acaba nesta semana.
    proximas: s.diasDepois > 0 ? (sobraMes > 0 ? paraBaixo((sobraMes / s.diasDepois) * Math.min(7, s.diasDepois)) : 0) : null,
  };
}

// ───────────────────────── Assinaturas ─────────────────────────

export interface Cobranca { data: string; valor: number; descricao: string } // valor positivo

export type Ritmo = "mensal" | "anual" | "uma_vez" | "parou";

function mediana(n: number[]): number {
  const s = [...n].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const DIAS_MENSAL = 45;  // sem cobrança por mais tempo que isso, a mensal parece ter parado
const DIAS_ANUAL = 400;

/** Resume as cobranças de uma assinatura (em ordem de data). */
export function resumirAssinatura(cobrancas: Cobranca[], hoje: string) {
  const ultima = cobrancas[cobrancas.length - 1];
  const dias = [...new Set(cobrancas.map((c) => c.data))];
  const intervalos = dias.slice(1).map((d, i) => diferencaDias(d, dias[i]));
  const desde = diferencaDias(hoje, ultima.data);
  const anual = intervalos.length > 0 && mediana(intervalos) >= 330;

  const ritmo: Ritmo = anual ? (desde <= DIAS_ANUAL ? "anual" : "parou")
    : desde > DIAS_MENSAL ? "parou"
    : new Set(dias.map((d) => d.slice(0, 7))).size < 2 ? "uma_vez" : "mensal";

  // Mais de uma cobrança por mês (ex.: dois planos com o mesmo nome): vale a soma dos 31 dias até a última.
  const meses = new Set(cobrancas.map((c) => c.data.slice(0, 7))).size;
  const umaPorMes = cobrancas.length === meses;
  const noMes = umaPorMes ? ultima.valor : cobrancas.filter((c) => diferencaDias(ultima.data, c.data) < 28).reduce((s, c) => s + c.valor, 0);
  const mensal = ritmo === "mensal" ? arred(noMes) : ritmo === "anual" ? arred(ultima.valor / 12) : 0;

  let aumento: { de: number; para: number; data: string } | null = null;
  if (umaPorMes) for (let i = 1; i < cobrancas.length; i++) {
    const de = cobrancas[i - 1].valor, para = cobrancas[i].valor;
    if (para - de >= 0.5 && para > de * 1.01) aumento = { de, para, data: cobrancas[i].data };
  }
  return {
    ritmo, mensal, anual: ritmo === "anual" ? arred(ultima.valor) : arred(mensal * 12),
    ultima: { data: ultima.data, valor: ultima.valor }, aumento, cobrancas: cobrancas.length,
  };
}

/**
 * Cobrança com cara de assinatura: uma por mês, em pelo menos 3 meses, sempre perto do mesmo dia e do mesmo valor.
 * Empresas que só processam pagamentos (valores e datas soltos) não passam.
 */
export function ehRegular(cobrancas: Cobranca[], hoje: string, tolerancia = 0.25): boolean {
  const ult = cobrancas.slice(-4);
  if (ult.length < 3 || diferencaDias(hoje, ult[ult.length - 1].data) > DIAS_MENSAL) return false;
  const med = mediana(ult.map((c) => c.valor));
  return ult.every((c) => Math.abs(c.valor - med) <= med * tolerancia)
    && ult.slice(1).every((c, i) => { const d = diferencaDias(c.data, ult[i].data); return d >= 24 && d <= 38; });
}

/** Parte igual no começo de todas as descrições, para o link do extrato achar todas. */
export function inicioComum(descricoes: string[]): string {
  let p = descricoes[0] ?? "";
  for (const d of descricoes) while (p && !d.toLowerCase().startsWith(p.toLowerCase())) p = p.slice(0, -1);
  return p.trim();
}
