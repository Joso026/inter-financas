import postgres from "postgres";
import { existsSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");

/** Cria um cliente com as configurações do projeto (usado pelo app e pelo script de cópia entre bancos). */
export function criarCliente(url: string, max = Number(process.env.DB_MAX_CONEXOES) || (process.env.VERCEL ? 3 : 5)) {
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  return postgres(url, {
    max,
    // Local: mantém as conexões abertas (abrir custa TLS + autenticação; o driver reconecta se o pooler derrubar).
    // Vercel: cada instância é efêmera e congela entre chamadas; fecha conexões ociosas logo para não acumular no pooler.
    idle_timeout: process.env.VERCEL ? 10 : 0,
    connect_timeout: 15,
    // Com prepare:false, toda consulta com parâmetro custava 2 idas ao banco (Parse/Describe + Execute).
    // O Session pooler (porta 5432) mantém uma conexão de servidor por cliente, então prepared statements são seguros.
    // Atenção: no Transaction pooler (porta 6543) isto precisaria voltar a false.
    prepare: !/:6543\//.test(url),
    ssl: local ? false : "require",
    connection: { search_path: "financas" },
    onnotice: () => {},
    types: {
      // numeric volta como number (valores monetários cabem com folga em double)
      numeric: { to: 1700, from: [1700], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
      // date volta como texto 'YYYY-MM-DD', sem conversão de fuso
      date: { to: 1082, from: [1082], serialize: (x: string) => x, parse: (x: string) => x },
    },
  });
}

const url = process.env.SUPABASE_DB_URL?.trim();
if (!url) {
  throw new Error("SUPABASE_DB_URL não definida no .env (string de conexão do Session pooler do Supabase).");
}

export const sql = criarCliente(url);

export type Sql = typeof sql;
