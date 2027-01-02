// Contas puras do "quanto posso gastar por dia", das contas a vencer e do simulador de compra.
// Sem banco aqui: tudo entra por parâmetro, para poder testar cada regra.
import { diferencaDias, inicioMes, somarDias } from "./datas.js";

export interface Compromisso {
  id: number;
  nome: string;
  tipo: "gasto" | "ganho";
  vencimento: string;
  valor: number;
}

export interface EntradaLimite {
  hoje: string;
  saldo: number;               // contas do dia a dia
  compromissos: Compromisso[]; // fixos pendentes, inclusive atrasados
  parcelas: number;            // parcelas do cartão que ainda vão aparecer este mês
  fatura: number;              // fatura em aberto do cartão conectado
  faltaDesafio: number;        // quanto falta guardar para bater a meta do mês
}

export interface Linha { rotulo: string; valor: number }

export interface Limite {
  porDia: number;      // nunca negativo
  livre: number;       // pode ser negativo
  falta: number;       // quanto falta quando o livre é negativo
  dias: number;        // dias até `ate`, contando hoje
  ate: string;
  recebimento: { nome: string; data: string } | null; // preenchido quando o aperto é antes de um recebimento
  linhas: Linha[];     // somam exatamente `livre`
}

const arred = (v: number) => Math.round(v * 100) / 100;
const paraBaixo = (v: number) => Math.floor(v * 100 + 1e-6) / 100; // o limite nunca arredonda para cima
const soma = (l: Compromisso[]) => arred(l.reduce((s, c) => s + c.valor, 0));

export const fimDoMes = (iso: string) => somarDias(inicioMes(iso, 1), -1);

/**
 * Calcula o valor livre por dia até o fim do mês e também até a véspera de cada recebimento, e fica com o MENOR.
 * Assim o limite não libera hoje um dinheiro que só entra depois.
 * Ganho atrasado não conta (pode não vir); gasto atrasado conta (ainda tem de ser pago).
 */
export function calcularLimite(e: EntradaLimite): Limite {
  const fim = fimDoMes(e.hoje);
  const gastos = e.compromissos.filter((c) => c.tipo === "gasto" && c.vencimento <= fim);
  const ganhos = e.compromissos.filter((c) => c.tipo === "ganho" && c.vencimento >= e.hoje && c.vencimento <= fim);

  const trecho = (ate: string, recebimento: Limite["recebimento"]): Limite => {
    const noFim = ate === fim && !recebimento;
    const linhas: Linha[] = [
      { rotulo: "Saldo das contas do dia a dia", valor: arred(e.saldo) },
      { rotulo: "Ganhos fixos a receber", valor: soma(ganhos.filter((g) => g.vencimento <= ate)) },
      { rotulo: "Contas atrasadas", valor: -soma(gastos.filter((g) => g.vencimento < e.hoje)) },
      { rotulo: "Contas a pagar", valor: -soma(gastos.filter((g) => g.vencimento >= e.hoje && g.vencimento <= ate)) },
      // Parcelas, fatura e Desafio não têm dia certo: entram na conta do mês inteiro.
      ...(noFim ? [
        { rotulo: "Parcelas do cartão", valor: -arred(e.parcelas) },
        { rotulo: "Fatura em aberto do cartão", valor: -arred(e.fatura) },
        { rotulo: "Falta para a meta do Desafio", valor: -arred(e.faltaDesafio) },
      ] : []),
    ].filter((l, i) => i === 0 || l.valor !== 0);
    const livre = arred(linhas.reduce((s, l) => s + l.valor, 0));
    const dias = diferencaDias(ate, e.hoje) + 1;
    return { porDia: livre > 0 ? paraBaixo(livre / dias) : 0, livre, falta: livre < 0 ? arred(-livre) : 0, dias, ate, recebimento, linhas };
  };

  const trechos = [trecho(fim, null)];
  for (const g of ganhos) {
    if (g.vencimento > e.hoje) trechos.push(trecho(somarDias(g.vencimento, -1), { nome: g.nome, data: g.vencimento }));
  }
  // Menor limite; entre os negativos, o que mais falta. No empate fica o do mês inteiro (primeiro da lista).
  return trechos.reduce((pior, t) => (t.porDia < pior.porDia || (t.porDia === pior.porDia && t.falta > pior.falta) ? t : pior));
}

export interface ContaProxima extends Compromisso {
  dias: number;        // negativo = atrasada
  atrasada: boolean;
  saldoDepois: number;
}

/** Atrasadas + próximos `janela` dias, com o saldo depois de cada lançamento. Ganhos entram para o saldo fazer sentido. */
export function contasAVencer(hoje: string, saldo: number, compromissos: Compromisso[], janela = 7): ContaProxima[] {
  const ate = somarDias(hoje, janela);
  const ordem = (c: Compromisso) => `${c.vencimento < hoje ? "0" : "1"}${c.vencimento}${c.tipo === "ganho" ? "0" : "1"}`;
  let corrente = saldo;
  return compromissos
    .filter((c) => c.vencimento <= ate && !(c.tipo === "ganho" && c.vencimento < hoje))
    .sort((a, b) => ordem(a).localeCompare(ordem(b)))
    .map((c) => {
      corrente = arred(corrente + (c.tipo === "ganho" ? c.valor : -c.valor));
      const dias = diferencaDias(c.vencimento, hoje);
      return { ...c, dias, atrasada: dias < 0, saldoDepois: corrente };
    });
}

/** Divide em centavos exatos: as primeiras parcelas levam o centavo que sobra. */
export function dividirParcelas(valor: number, parcelas: number): number[] {
  const total = Math.round(valor * 100);
  const base = Math.floor(total / parcelas);
  return Array.from({ length: parcelas }, (_, i) => (base + (i < total - base * parcelas ? 1 : 0)) / 100);
}

export interface MesSimulado { competencia: string; sem: number; parcela: number; com: number }

/** Saldo no fim de cada mês com e sem a compra. `meses` começa no mês atual. */
export function simularCompra(
  meses: { competencia: string; saldo: number }[], compra: { valor: number; parcelas: number; inicio: string },
) {
  const valores = dividirParcelas(compra.valor, compra.parcelas);
  let acumulado = 0;
  const linhas: MesSimulado[] = meses.map((m) => {
    const i = valores.findIndex((_, k) => inicioMes(compra.inicio, k) === m.competencia);
    const parcela = i >= 0 ? valores[i] : 0;
    acumulado = arred(acumulado + parcela);
    return { competencia: m.competencia, sem: m.saldo, parcela, com: arred(m.saldo - acumulado) };
  });
  const negativoSem = linhas.find((l) => l.sem < 0)?.competencia ?? null;
  const negativoCom = linhas.find((l) => l.com < 0)?.competencia ?? null;
  return {
    linhas, negativoSem, negativoCom,
    foraDoPeriodo: arred(compra.valor - acumulado), // parcelas depois do último mês projetado
  };
}
