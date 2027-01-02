// Encontra transferências entre as próprias contas: mesmo valor, sinais opostos, contas diferentes, até 2 dias.
import { diferencaDias } from "./datas.js";

export const DIAS_PAR = 2;

export interface Movimento { id: string; conta_id: string; data: string; valor: number }

/** Casa cada saída com a entrada mais próxima no tempo; cada lançamento entra em um par só. */
export function parear<T extends Movimento>(lista: T[], ignorados: Set<string> = new Set()): { saida: T; entrada: T; dias: number }[] {
  const porValor = new Map<number, T[]>();
  for (const e of lista) if (e.valor > 0) {
    const k = Math.round(e.valor * 100);
    porValor.set(k, [...(porValor.get(k) ?? []), e]);
  }
  const candidatos = lista.filter((s) => s.valor < 0).flatMap((saida) =>
    (porValor.get(Math.round(-saida.valor * 100)) ?? [])
      .filter((entrada) => entrada.conta_id !== saida.conta_id && !ignorados.has(`${saida.id}|${entrada.id}`))
      .map((entrada) => ({ saida, entrada, dias: Math.abs(diferencaDias(entrada.data, saida.data)) }))
      .filter((p) => p.dias <= DIAS_PAR));
  candidatos.sort((a, b) => a.dias - b.dias || b.saida.data.localeCompare(a.saida.data) || a.saida.id.localeCompare(b.saida.id));
  const usados = new Set<string>();
  const pares = candidatos.filter((p) => {
    if (usados.has(p.saida.id) || usados.has(p.entrada.id)) return false;
    usados.add(p.saida.id).add(p.entrada.id);
    return true;
  });
  return pares.sort((a, b) => b.saida.data.localeCompare(a.saida.data));
}
