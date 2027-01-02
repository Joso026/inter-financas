// Salário nivelado: uma renda segura a partir dos meses mais fracos. Sem banco aqui, para testar cada regra.
const arred = (v: number) => Math.round(v * 100) / 100;

export const MESES_FRACOS = 3;
const MESES_GASTO = 3; // o gasto de hoje importa mais que o de um ano atrás
export const MINIMO_MESES = 4; // com 3 ou menos, "os 3 mais fracos" seriam todos

export interface MesRenda { competencia: string; entradas: number; saidas: number }

/** `meses`: só meses completos, em ordem. null = histórico curto demais. */
export function nivelarRenda(meses: MesRenda[]) {
  if (meses.length < MINIMO_MESES) return null;
  const fracos = [...meses].sort((a, b) => a.entradas - b.entradas).slice(0, MESES_FRACOS);
  const segura = Math.floor((fracos.reduce((s, m) => s + m.entradas, 0) / MESES_FRACOS) * 100 + 1e-6) / 100;
  const media = (l: MesRenda[], k: "entradas" | "saidas") => arred(l.reduce((s, m) => s + m[k], 0) / l.length);

  // Refaz o histórico: o que passa da renda segura é separado, o que falta sai do que foi separado.
  let separado = 0, pior = 0;
  const linhas = meses.map((m) => {
    const diferenca = arred(m.entradas - segura); // positivo = separar; negativo = usar
    separado = arred(separado + diferenca);
    pior = Math.min(pior, separado);
    return { competencia: m.competencia, entradas: arred(m.entradas), diferenca, fraco: fracos.includes(m) };
  });
  const gastoMedio = media(meses.slice(-MESES_GASTO), "saidas");
  return {
    segura, rendaMedia: media(meses, "entradas"), gastoMedio,
    passaDaSegura: arred(Math.max(0, gastoMedio - segura)), // gasto médio acima da renda segura
    colchao: Math.abs(pior), // quanto seria preciso ter no começo para nenhum mês faltar
    linhas,
  };
}

/** O que fazer neste mês com o que já entrou. */
export function mesAtual(segura: number, entrou: number) {
  return { entrou: arred(entrou), separar: arred(Math.max(0, entrou - segura)), faltaParaSegura: arred(Math.max(0, segura - entrou)) };
}
