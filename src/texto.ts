// Funções de texto sem banco, para os cálculos poderem ser testados sozinhos.

/**
 * Minúsculas, sem acentos e sem pontuação, para que "IFOOD *Restaurante São João"
 * case com "ifood restaurante sao joao".
 */
export function normalizar(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Palavras iniciais da descrição até o primeiro "token" com número (datas, códigos, parcelas). */
export function chaveDescricao(descricao: string): string {
  const tokens = normalizar(descricao).split(" ").filter(Boolean);
  const out: string[] = [];
  for (const t of tokens) {
    if (/\d/.test(t)) break;
    out.push(t);
    if (out.length === 4) break;
  }
  return out.join(" ");
}
