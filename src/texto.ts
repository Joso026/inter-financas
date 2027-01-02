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

/** Nome do lugar ou da pessoa, como veio do banco, sem "Compra no débito - " ou "Pix enviado - " e sem a cidade. */
export function lugarBruto(descricao: string): string {
  const m = /^(pix|compra|transfer[eê]ncia|pagamento|boleto|d[eé]bito)\b[^-]*-\s+(\S.*)$/i.exec(descricao.trim());
  if (!m) return descricao.trim();
  // No débito o banco manda colunas fixas: 22 letras da loja, 13 da cidade e o país.
  const loja = /^compra/i.test(m[1]) && m[2].length >= 36 ? m[2].slice(0, 22) : m[2];
  return loja.trim() || descricao.trim();
}

/** Identifica o lugar mesmo quando o banco muda espaços e símbolos ("Ebn  *spotify" e "Ebn*spotify"). */
export function chaveLugar(descricao: string): string {
  const bruto = lugarBruto(descricao);
  return chaveDescricao(bruto).replace(/ /g, "") || bruto.toLowerCase();
}

/** Compra estornada ou Pix devolvido: desfaz um gasto, não é renda. */
export const ehDevolucao = (t: { descricao: string; valor: number }) => t.valor > 0 && /^(estorno|pix enviado devolvido)\b/i.test(t.descricao);
