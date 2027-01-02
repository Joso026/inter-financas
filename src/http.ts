// Roteador HTTP mínimo + arquivos estáticos.
import type { IncomingMessage, ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export class ErroHttp extends Error {
  constructor(public status: number, mensagem: string) {
    super(mensagem);
  }
}

export interface Contexto {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  params: Record<string, string>;
  corpo: () => Promise<any>;
}

type Handler = (ctx: Contexto) => Promise<unknown> | unknown;
interface Rota {
  metodo: string;
  regex: RegExp;
  nomes: string[];
  handler: Handler;
}

export class Roteador {
  private rotas: Rota[] = [];

  private add(metodo: string, caminho: string, handler: Handler): this {
    const nomes: string[] = [];
    const padrao = caminho.replace(/:(\w+)/g, (_, n: string) => {
      nomes.push(n);
      return "([^/]+)";
    });
    this.rotas.push({ metodo, regex: new RegExp(`^${padrao}$`), nomes, handler });
    return this;
  }
  get(c: string, h: Handler) { return this.add("GET", c, h); }
  post(c: string, h: Handler) { return this.add("POST", c, h); }
  put(c: string, h: Handler) { return this.add("PUT", c, h); }
  patch(c: string, h: Handler) { return this.add("PATCH", c, h); }
  delete(c: string, h: Handler) { return this.add("DELETE", c, h); }

  encontrar(metodo: string, caminho: string): { handler: Handler; params: Record<string, string> } | null {
    for (const r of this.rotas) {
      if (r.metodo !== metodo) continue;
      const m = r.regex.exec(caminho);
      if (!m) continue;
      const params: Record<string, string> = {};
      r.nomes.forEach((n, i) => (params[n] = decodeURIComponent(m[i + 1])));
      return { handler: r.handler, params };
    }
    return null;
  }
}

export function json(res: ServerResponse, status: number, corpo: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(corpo));
}

export function lerCorpo(req: IncomingMessage, maximo = 1_000_000): Promise<any> {
  // Na Vercel o corpo pode já vir lido pelo runtime (req.body); no servidor local, lê o stream.
  const pre = (req as IncomingMessage & { body?: unknown }).body;
  if (pre !== undefined && pre !== null) {
    if (typeof pre === "object" && !Buffer.isBuffer(pre)) return Promise.resolve(pre);
    try {
      const texto = Buffer.isBuffer(pre) ? pre.toString("utf8") : String(pre);
      return Promise.resolve(texto ? JSON.parse(texto) : {});
    } catch {
      return Promise.reject(new ErroHttp(400, "JSON inválido"));
    }
  }
  return new Promise((ok, falha) => {
    let dados = "";
    req.setEncoding("utf8"); // acentos divididos entre dois pedaços não se perdem
    req.on("data", (p) => {
      dados += p;
      if (dados.length > maximo) falha(new ErroHttp(413, "Corpo muito grande"));
    });
    req.on("end", () => {
      if (!dados) return ok({});
      try {
        ok(JSON.parse(dados));
      } catch {
        falha(new ErroHttp(400, "JSON inválido"));
      }
    });
    req.on("error", falha);
  });
}

const TIPOS: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
};

/** Serve um arquivo de dentro de `raiz`, recusando caminhos que escapem dela. */
export async function servirArquivo(res: ServerResponse, raiz: URL, caminho: string): Promise<boolean> {
  const base = resolve(fileURLToPath(raiz));
  const alvo = resolve(base, "." + normalize("/" + caminho));
  if (alvo !== base && !alvo.startsWith(base + sep)) return false;
  try {
    const conteudo = await readFile(alvo);
    res.writeHead(200, { "Content-Type": TIPOS[extname(alvo)] ?? "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(conteudo);
    return true;
  } catch {
    return false;
  }
}

// Helpers de validação
export function texto(v: unknown, campo: string, { obrigatorio = true, max = 200 } = {}): string | null {
  if (v == null || v === "") {
    if (obrigatorio) throw new ErroHttp(400, `Campo '${campo}' obrigatório`);
    return null;
  }
  const s = String(v).trim();
  if (obrigatorio && !s) throw new ErroHttp(400, `Campo '${campo}' obrigatório`);
  if (s.length > max) throw new ErroHttp(400, `Campo '${campo}' muito longo`);
  return s;
}

export function numero(v: unknown, campo: string, obrigatorio = false): number | null {
  if (v == null || v === "") {
    if (obrigatorio) throw new ErroHttp(400, `Campo '${campo}' obrigatório`);
    return null;
  }
  const n = Number(String(v).replace(",", "."));
  if (!Number.isFinite(n)) throw new ErroHttp(400, `Campo '${campo}' inválido`);
  return n;
}

export function inteiro(v: unknown, campo: string, obrigatorio = false): number | null {
  const n = numero(v, campo, obrigatorio);
  if (n != null && !Number.isInteger(n)) throw new ErroHttp(400, `Campo '${campo}' deve ser inteiro`);
  return n;
}

export function dataISO(v: unknown, campo: string): string | null {
  if (v == null || v === "") return null;
  const s = String(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new ErroHttp(400, `Campo '${campo}' deve estar no formato AAAA-MM-DD`);
  return s;
}
