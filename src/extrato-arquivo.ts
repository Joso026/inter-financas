// Lê extratos em OFX e CSV exportados pelo site ou app do banco. Sem banco de dados aqui, para testar cada formato.
import { createHash } from "node:crypto";

export interface LancamentoArquivo { data: string; descricao: string; valor: number }
export interface ExtratoArquivo {
  formato: "ofx" | "csv";
  tipo: "BANK" | "CREDIT";
  banco: string | null;
  numero: string | null;
  saldo: number | null;      // OFX traz; CSV não
  saldoEm: string | null;
  de: string;
  ate: string;
  lancamentos: LancamentoArquivo[];
  ignoradas: number;         // linhas que não deu para ler
}

const MAX_LANCAMENTOS = 20_000;

/** "1.234,56", "1234.56", "R$ -12,00", "(50,00)", "10,00 D" → número. null se não for valor. */
export function lerValorBR(texto: string): number | null {
  let s = texto.trim().replace(/[R$\s\u00a0+]/g, "").replace(/\u2212/g, "-");
  let sinal = 1;
  if (/^\(.*\)$/.test(s)) { sinal = -1; s = s.slice(1, -1); }
  const dc = /([DC])$/i.exec(s);
  if (dc) { if (dc[1].toUpperCase() === "D") sinal = -1; s = s.slice(0, -1); }
  if (s.endsWith("-")) { sinal = -1; s = s.slice(0, -1); }
  if (s.startsWith("-")) { sinal = -1; s = s.slice(1); }
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  const v = s.lastIndexOf(","), p = s.lastIndexOf(".");
  if (v >= 0 && p >= 0) s = v > p ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (v >= 0) s = s.replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  return Number.isFinite(n) ? sinal * Math.round(n * 100) / 100 : null;
}

function dataValida(a: string, m: string, d: string): string | null {
  const iso = `${a}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const dt = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === iso ? iso : null;
}

/** dd/mm/aaaa, dd/mm/aa, dd-mm-aaaa ou aaaa-mm-dd (com ou sem hora). */
export function lerData(texto: string): string | null {
  const t = texto.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/.exec(t);
  if (m) return dataValida(m[1], m[2], m[3]);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/.exec(t);
  return m ? dataValida(m[3].length === 2 ? `20${m[3]}` : m[3], m[2], m[1]) : null;
}

const limpar = (s: string) => s
  .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
  .replace(/\s+/g, " ").trim();

function fechar(base: Omit<ExtratoArquivo, "de" | "ate">): ExtratoArquivo {
  if (!base.lancamentos.length) throw new Error("Não encontrei lançamentos nesse arquivo.");
  if (base.lancamentos.length > MAX_LANCAMENTOS) throw new Error("Arquivo grande demais. Exporte um período menor.");
  const datas = base.lancamentos.map((l) => l.data).sort();
  return { ...base, de: datas[0], ate: datas[datas.length - 1] };
}

function lerOFX(texto: string): ExtratoArquivo {
  // Serve para OFX 1 (SGML, sem fechar as tags) e OFX 2 (XML).
  const campo = (bloco: string, tag: string) => {
    const m = new RegExp(`<${tag}>([^<\\r\\n]*)`, "i").exec(bloco);
    return m && m[1].trim() ? limpar(m[1]) : null;
  };
  const dataOFX = (v: string | null) => (v && /^\d{8}/.test(v) ? dataValida(v.slice(0, 4), v.slice(4, 6), v.slice(6, 8)) : null);
  const contas = new Set([...texto.matchAll(/<ACCTID>([^<\r\n]*)/gi)].map((m) => m[1].trim()).filter(Boolean));
  if ((texto.match(/<(?:CC)?STMTRS>/gi) ?? []).length > 1 && contas.size > 1) {
    throw new Error("O arquivo traz mais de uma conta. Exporte uma conta por vez.");
  }
  const lancamentos: LancamentoArquivo[] = [];
  let ignoradas = 0;
  for (const b of texto.split(/<STMTTRN>/i).slice(1)) {
    const bloco = b.split(/<\/STMTTRN>|<\/BANKTRANLIST>|<LEDGERBAL>/i)[0];
    const data = dataOFX(campo(bloco, "DTPOSTED"));
    const valor = lerValorBR(campo(bloco, "TRNAMT") ?? "");
    if (!data || valor == null) { ignoradas++; continue; }
    if (valor === 0) continue;
    const nome = campo(bloco, "NAME"), memo = campo(bloco, "MEMO");
    const descricao = nome && memo && !memo.includes(nome) && !nome.includes(memo) ? `${nome} - ${memo}` : [nome, memo].sort((x, y) => (y?.length ?? 0) - (x?.length ?? 0))[0];
    lancamentos.push({ data, valor, descricao: (descricao ?? "(sem descrição)").slice(0, 300) });
  }
  const saldoBloco = texto.split(/<LEDGERBAL>/i)[1]?.split(/<\/LEDGERBAL>|<AVAILBAL>/i)[0] ?? "";
  return fechar({
    formato: "ofx",
    tipo: /<CREDITCARDMSGSRS|<CCSTMTRS>/i.test(texto) ? "CREDIT" : "BANK",
    banco: campo(texto, "ORG"),
    numero: campo(texto, "ACCTID"),
    saldo: lerValorBR(campo(saldoBloco, "BALAMT") ?? ""),
    saldoEm: dataOFX(campo(saldoBloco, "DTASOF")),
    lancamentos, ignoradas,
  });
}

/** Separa as células de um CSV, respeitando aspas. */
export function linhasCSV(texto: string, sep: string): string[][] {
  const linhas: string[][] = [];
  let linha: string[] = [], cel = "", aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') { cel += '"'; i++; }
      else if (c === '"') aspas = false;
      else cel += c;
    } else if (c === '"' && !cel.trim()) { aspas = true; cel = ""; }
    else if (c === sep) { linha.push(cel); cel = ""; }
    else if (c === "\n") { linha.push(cel.replace(/\r$/, "")); linhas.push(linha); linha = []; cel = ""; }
    else cel += c;
  }
  if (cel || linha.length) linhas.push([...linha, cel]);
  return linhas;
}

const chave = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

function lerCSV(texto: string): ExtratoArquivo {
  for (const sep of [";", ",", "\t"]) {
    const linhas = linhasCSV(texto, sep);
    for (let i = 0; i < Math.min(linhas.length, 30); i++) {
      const cab = linhas[i].map(chave);
      const achar = (re: RegExp) => cab.findIndex((c) => re.test(c));
      const iData = achar(/^(data|date|dt)\b/);
      const iValor = achar(/^(valor|amount|quantia)\b/);
      const iCred = achar(/^(credito|entrada)/), iDeb = achar(/^(debito|saida)/);
      const iDesc = cab.flatMap((c, k) => (/^(descri|historico|lancamento|estabelecimento|title|detalhe|memo)/.test(c) ? [k] : []));
      if (iData < 0 || !iDesc.length || (iValor < 0 && (iCred < 0 || iDeb < 0))) continue;

      const lancamentos: LancamentoArquivo[] = [];
      let ignoradas = 0;
      for (const l of linhas.slice(i + 1)) {
        if (l.every((c) => !c.trim())) continue;
        const data = lerData(l[iData] ?? "");
        let valor = iValor >= 0 ? lerValorBR(l[iValor] ?? "") : null;
        if (iValor < 0) {
          const cr = lerValorBR(l[iCred] ?? ""), de = lerValorBR(l[iDeb] ?? "");
          valor = cr ? Math.abs(cr) : de ? -Math.abs(de) : null;
        }
        if (!data || valor == null) { ignoradas++; continue; }
        if (valor === 0) continue;
        const partes = [...new Set(iDesc.map((k) => limpar(l[k] ?? "")).filter(Boolean))];
        lancamentos.push({ data, valor, descricao: (partes.join(" - ") || "(sem descrição)").slice(0, 300) });
      }
      // Fatura de cartão em CSV (ex.: date,title,amount) traz compras positivas; não dá para saber com certeza, então não aceita.
      if (cab.includes("title") && cab.includes("amount")) throw new Error("Esse CSV parece ser de fatura de cartão. Use o extrato da conta ou o arquivo OFX.");
      return fechar({ formato: "csv", tipo: "BANK", banco: null, numero: null, saldo: null, saldoEm: null, lancamentos, ignoradas });
    }
  }
  throw new Error("Não reconheci as colunas do CSV. Ele precisa ter data, descrição e valor. Se puder, exporte em OFX.");
}

export function lerExtrato(conteudo: string): ExtratoArquivo {
  const texto = conteudo.replace(/^\ufeff/, "");
  return /<OFX>/i.test(texto) ? lerOFX(texto) : lerCSV(texto);
}

/**
 * Identidade estável de cada lançamento: conta + dia + valor + descrição + ordem entre os idênticos do mesmo dia.
 * Não usa o código do banco (FITID), que alguns bancos mudam a cada exportação. Reimportar não duplica.
 */
export function idsEstaveis(contaId: string, lancamentos: LancamentoArquivo[]): string[] {
  const vistos = new Map<string, number>();
  return lancamentos.map((l) => {
    const k = `${contaId}|${l.data}|${l.valor.toFixed(2)}|${chave(l.descricao).replace(/\s+/g, " ")}`;
    const n = (vistos.get(k) ?? 0) + 1;
    vistos.set(k, n);
    return "arq-" + createHash("sha256").update(`${k}|${n}`).digest("hex").slice(0, 32);
  });
}
