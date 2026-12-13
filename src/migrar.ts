// Aplica as migrações de db/migrations em ordem. Uso: npm run migrar
import { readdirSync, readFileSync } from "node:fs";
import { sql } from "./db.js";

const PASTA = new URL("../db/migrations/", import.meta.url);

async function main(): Promise<void> {
  await sql`create schema if not exists financas`;
  await sql`
    create table if not exists financas.migracoes (
      nome text primary key,
      aplicada_em timestamptz not null default now()
    )`;
  await sql`alter table financas.migracoes enable row level security`;

  const aplicadas = new Set((await sql<{ nome: string }[]>`select nome from financas.migracoes`).map((r) => r.nome));
  const arquivos = readdirSync(PASTA).filter((f) => f.endsWith(".sql")).sort();
  let novas = 0;

  for (const arquivo of arquivos) {
    if (aplicadas.has(arquivo)) continue;
    const conteudo = readFileSync(new URL(arquivo, PASTA), "utf8");
    process.stdout.write(`Aplicando ${arquivo}... `);
    await sql.begin(async (tx) => {
      await tx.unsafe(conteudo);
      await tx`insert into financas.migracoes (nome) values (${arquivo})`;
    });
    console.log("ok");
    novas++;
  }
  console.log(novas ? `${novas} migração(ões) aplicada(s).` : "Banco já está atualizado.");
}

main()
  .catch((e) => {
    console.error("\nFalha na migração:", e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => sql.end());
