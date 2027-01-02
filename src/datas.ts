// Datas sem fuso: tudo em 'AAAA-MM-DD', calculado em UTC para não sofrer com horário de verão.

const DIA_SP = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });

/** Hoje em São Paulo, qualquer que seja o fuso do servidor (a Vercel roda em UTC e viraria o dia às 21h). */
export function hojeISO(agora = new Date()): string {
  const p = Object.fromEntries(DIA_SP.formatToParts(agora).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

export function paraData(iso: string): Date {
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`);
}

export function paraISO(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function somarDias(iso: string, dias: number): string {
  const d = paraData(iso);
  d.setUTCDate(d.getUTCDate() + dias);
  return paraISO(d);
}

/** Primeiro dia do mês de `iso`, deslocado `meses` meses. */
export function inicioMes(iso: string, meses = 0): string {
  const d = paraData(iso);
  return paraISO(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + meses, 1)));
}

export function ultimoDiaMes(competencia: string): number {
  const d = paraData(competencia);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
}

/** Data do dia `dia` no mês da competência (dia 31 vira o último dia em meses curtos). */
export function diaNoMes(competencia: string, dia: number): string {
  const d = paraData(competencia);
  return paraISO(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), Math.min(dia, ultimoDiaMes(competencia)))));
}

export function diferencaDias(a: string, b: string): number {
  return Math.round((paraData(a).getTime() - paraData(b).getTime()) / 86400000);
}

export function mesDe(iso: string): number {
  return paraData(iso).getUTCMonth() + 1;
}
