// Exporta todas as tabelas do schema financas para backups/AAAA-MM-DD_HHMM.json. Uso: npm run backup
import { mkdirSync, writeFileSync } from "node:fs";
import { sql } from "./db.js";

async function main(): Promise<void> {
  const tabelas = await sql<{ tablename: string }[]>`
    select tablename from pg_tables where schemaname = 'financas' order by tablename`;
  const dados: Record<string, unknown[]> = {};
  for (const { tablename } of tabelas) {
    dados[tablename] = [...(await sql`select * from ${sql("financas")}.${sql(tablename)}`)];
  }
  mkdirSync("backups", { recursive: true });
  const agora = new Date();
  const nome = `backups/${agora.toISOString().slice(0, 10)}_${agora.toTimeString().slice(0, 5).replace(":", "")}.json`;
  writeFileSync(nome, JSON.stringify({ geradoEm: agora.toISOString(), tabelas: dados }, null, 1));
  const resumo = Object.entries(dados).map(([t, l]) => `${t}: ${l.length}`).join(", ");
  console.log(`Backup salvo em ${nome} (${resumo})`);
}

main()
  .catch((e) => {
    console.error("Falha no backup:", e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => sql.end());
