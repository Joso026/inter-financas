// Login com senha única para o painel hospedado.
// - Senha guardada só como hash scrypt (APP_SENHA_HASH), gerado por `npm run gerar-senha`.
// - Sessão em cookie HttpOnly, assinado com HMAC (APP_SEGREDO). Trocar o segredo derruba todas as sessões.
// - Bloqueio após tentativas erradas, registrado no banco (funciona entre instâncias serverless).
// Rodando no próprio computador sem APP_SENHA_HASH, o login fica desligado (comportamento de antes).
import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { IncomingMessage, ServerResponse } from "node:http";
import { sql } from "./db.js";
import { ErroHttp } from "./http.js";

const scrypt = promisify(scryptCb) as (senha: string, sal: Buffer, tamanho: number) => Promise<Buffer>;

const COOKIE = "sessao";
const DURACAO_DIAS = 30;
const MAX_FALHAS_IP = 5;       // por IP em 15 minutos
const MAX_FALHAS_GERAL = 30;   // de qualquer IP em 1 hora (ataque distribuído)

export const naVercel = Boolean(process.env.VERCEL);
const senhaHash = process.env.APP_SENHA_HASH?.trim() || null;
const segredo = process.env.APP_SEGREDO?.trim() || null;

/** Login obrigatório? Na Vercel sempre; no computador só se a senha estiver configurada. */
export const loginAtivo = naVercel || Boolean(senhaHash);

export function verificarConfiguracao(): void {
  if (!loginAtivo) return;
  if (!senhaHash || !segredo || segredo.length < 32) {
    throw new ErroHttp(503, "Login não configurado: defina APP_SENHA_HASH e APP_SEGREDO (veja o README).");
  }
}

export async function gerarHash(senha: string): Promise<string> {
  const sal = randomBytes(16);
  const hash = await scrypt(senha.normalize("NFKC"), sal, 64);
  return `scrypt:${sal.toString("base64")}:${hash.toString("base64")}`;
}

async function senhaConfere(senha: string): Promise<boolean> {
  const [alg, salB64, hashB64] = (senhaHash ?? "").split(":");
  if (alg !== "scrypt" || !salB64 || !hashB64) return false;
  const esperado = Buffer.from(hashB64, "base64");
  const obtido = await scrypt(senha.normalize("NFKC"), Buffer.from(salB64, "base64"), esperado.length);
  return timingSafeEqual(obtido, esperado);
}

function assinar(valor: string): string {
  return createHmac("sha256", segredo!).update(valor).digest("base64url");
}

function lerCookies(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const parte of (req.headers.cookie ?? "").split(";")) {
    const i = parte.indexOf("=");
    if (i > 0) out[parte.slice(0, i).trim()] = decodeURIComponent(parte.slice(i + 1).trim());
  }
  return out;
}

export function sessaoValida(req: IncomingMessage): boolean {
  if (!loginAtivo) return true;
  if (!segredo) return false;
  const valor = lerCookies(req)[COOKIE];
  if (!valor) return false;
  const [exp, assinatura] = valor.split(".");
  if (!exp || !assinatura || Number(exp) < Date.now()) return false;
  const esperada = Buffer.from(assinar(exp));
  const recebida = Buffer.from(assinatura);
  return esperada.length === recebida.length && timingSafeEqual(esperada, recebida);
}

function https(req: IncomingMessage): boolean {
  return naVercel || req.headers["x-forwarded-proto"] === "https";
}

function definirCookie(req: IncomingMessage, res: ServerResponse, valor: string, maxAge: number): void {
  const partes = [`${COOKIE}=${encodeURIComponent(valor)}`, "Path=/", "HttpOnly", "SameSite=Strict", `Max-Age=${maxAge}`];
  if (https(req)) partes.push("Secure");
  res.setHeader("Set-Cookie", partes.join("; "));
}

export function ipDe(req: IncomingMessage): string {
  const xff = req.headers["x-forwarded-for"];
  const primeiro = (Array.isArray(xff) ? xff[0] : xff)?.split(",")[0]?.trim();
  return primeiro || (req.headers["x-real-ip"] as string) || req.socket.remoteAddress || "desconhecido";
}

export async function login(req: IncomingMessage, res: ServerResponse, senha: unknown): Promise<{ ok: true }> {
  verificarConfiguracao();
  const ip = ipDe(req);
  const [{ falhasIp, falhasGeral }] = await sql<{ falhasIp: number; falhasGeral: number }[]>`
    select count(*) filter (where ip = ${ip} and criado_em > now() - interval '15 minutes')::int as "falhasIp",
           count(*) filter (where criado_em > now() - interval '1 hour')::int as "falhasGeral"
    from tentativas_login where not sucesso and criado_em > now() - interval '1 hour'`;
  if (falhasIp >= MAX_FALHAS_IP || falhasGeral >= MAX_FALHAS_GERAL) {
    throw new ErroHttp(429, "Muitas tentativas erradas. Espere 15 minutos e tente de novo.");
  }

  const ok = typeof senha === "string" && senha.length > 0 && senha.length <= 200 && (await senhaConfere(senha));
  await sql`insert into tentativas_login (ip, sucesso) values (${ip}, ${ok})`;
  // Limpa registros antigos de vez em quando.
  if (Math.random() < 0.05) await sql`delete from tentativas_login where criado_em < now() - interval '30 days'`;
  if (!ok) {
    await new Promise((r) => setTimeout(r, 600)); // atrasa respostas erradas
    throw new ErroHttp(401, "Senha incorreta.");
  }

  const exp = String(Date.now() + DURACAO_DIAS * 86400_000);
  definirCookie(req, res, `${exp}.${assinar(exp)}`, DURACAO_DIAS * 86400);
  return { ok: true };
}

export function logout(req: IncomingMessage, res: ServerResponse): { ok: true } {
  definirCookie(req, res, "", 0);
  return { ok: true };
}

/** Chamadas do agendador da Vercel trazem "Authorization: Bearer CRON_SECRET". */
export function cronAutorizado(req: IncomingMessage): boolean {
  const esperado = process.env.CRON_SECRET?.trim();
  if (!esperado) return false;
  const recebido = Buffer.from(req.headers.authorization ?? "");
  const certo = Buffer.from(`Bearer ${esperado}`);
  return recebido.length === certo.length && timingSafeEqual(recebido, certo);
}
