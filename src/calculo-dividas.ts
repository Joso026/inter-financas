// Contas puras do plano para quitar dívidas (sem banco, para testar). Valores em centavos por dentro.

export interface Divida {
  id: number;
  nome: string;
  saldo: number;
  juros_mes: number | null; // % ao mês; null = desconhecido (calculado como 0 e avisado na tela)
  parcela: number;
}

export type Estrategia = "juros" | "saldo";

export interface Plano {
  meses: number | null;     // null = nesse ritmo não termina
  totalJuros: number | null;
  quitacoes: { id: number; nome: string; mes: number }[]; // mes 1 = primeiro pagamento
}

const MAX_MESES = 600;
const cent = (v: number) => Math.round(v * 100);
const jurosDe = (saldo: number, pct: number | null) => Math.round((saldo * (pct ?? 0)) / 100);

/** A parcela não cobre nem os juros do mês: a dívida cresce mesmo pagando em dia. */
export const parcelaNaoCobreJuros = (d: Divida) =>
  d.saldo > 0 && (d.juros_mes ?? 0) > 0 && cent(d.parcela) <= jurosDe(cent(d.saldo), d.juros_mes);

/**
 * Resumo das dívidas abertas. A parcela descontada do salário fica separada: o dinheiro nem chega na conta,
 * então ela não precisa de fixo e não deve ser contada de novo como gasto.
 */
export function resumirDividas(dividas: (Divida & { desconto_folha?: boolean; fixo_nome?: string | null })[]) {
  const abertas = dividas.filter((d) => d.saldo > 0);
  const daConta = abertas.filter((d) => !d.desconto_folha);
  const somar = (l: Divida[], k: "saldo" | "parcela") => l.reduce((s, d) => s + cent(d[k]), 0) / 100;
  return {
    abertas: abertas.length,
    total: somar(abertas, "saldo"),
    parcelas: somar(daConta, "parcela"),
    parcelasFolha: somar(abertas.filter((d) => d.desconto_folha), "parcela"),
    semJuros: abertas.filter((d) => d.juros_mes == null).length,
    semFixo: daConta.filter((d) => d.parcela > 0 && !d.fixo_nome).length,
  };
}

/** Ordem de ataque: maior juro primeiro (paga menos juros) ou menor saldo primeiro (termina a primeira mais cedo). */
export function ordenar<T extends Divida>(dividas: T[], estrategia: Estrategia): T[] {
  const juros = (d: T) => d.juros_mes ?? 0;
  return [...dividas].sort((a, b) => estrategia === "juros"
    ? juros(b) - juros(a) || a.saldo - b.saldo || a.id - b.id
    : a.saldo - b.saldo || juros(b) - juros(a) || a.id - b.id);
}

/**
 * Mês a mês: soma os juros, paga a parcela de cada dívida e joga o que sobra na primeira da ordem.
 * Quando uma termina, a parcela dela passa a reforçar a próxima (o total pago por mês continua o mesmo).
 * Com `repassar: false` cada dívida recebe só a própria parcela: é o "continuar como está".
 */
export function simularQuitacao(dividas: Divida[], extra: number, estrategia: Estrategia, { repassar = true } = {}): Plano {
  const fila = ordenar(dividas.filter((d) => d.saldo > 0), estrategia).map((d) => ({ ...d, resta: cent(d.saldo), parc: cent(d.parcela) }));
  const orcamento = fila.reduce((s, d) => s + d.parc, 0) + cent(extra);
  const quitacoes: Plano["quitacoes"] = [];
  let totalJuros = 0;

  for (let mes = 1; fila.some((d) => d.resta > 0); mes++) {
    if (mes > MAX_MESES) return { meses: null, totalJuros: null, quitacoes };
    let caixa = orcamento;
    for (const d of fila) {
      if (d.resta <= 0) continue;
      const j = jurosDe(d.resta, d.juros_mes);
      totalJuros += j;
      d.resta += j;
      const pago = Math.min(d.parc, d.resta);
      d.resta -= pago;
      caixa -= pago;
    }
    if (repassar) for (const d of fila) {
      if (caixa <= 0) break;
      const pago = Math.min(caixa, d.resta);
      d.resta -= pago;
      caixa -= pago;
    }
    for (const d of fila) if (d.resta <= 0 && !quitacoes.some((q) => q.id === d.id)) quitacoes.push({ id: d.id, nome: d.nome, mes });
  }
  return { meses: quitacoes.length ? Math.max(...quitacoes.map((q) => q.mes)) : 0, totalJuros: totalJuros / 100, quitacoes };
}
