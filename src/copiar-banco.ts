// Copia todos os dados do schema financas de um banco para outro (migração de região) e confere o resultado.
// Origem: SUPABASE_DB_URL_ANTIGO · Destino: SUPABASE_DB_URL (que já deve ter passado por `npm run migrar`).
// Uso: npm run copiar-banco            (recusa se o destino já tiver lançamentos)
//      npm run copiar-banco -- --sobrescrever
import { mkdirSync, writeFileSync } from "node:fs";
import { criarCliente } from "./db.js";

// Ordem que respeita as chaves estrangeiras. "migracoes" não é copiada: o destino tem a sua.
const TABELAS = [
  "categorias", "contas", "recorrentes", "transacoes", "regras", "ocorrencias", "alertas",
  "sincronizacoes", "sugestoes_ignoradas", "orcamentos", "metas", "metas_aportes", "fechamentos",
  "desafios", "desafios_depositos", "dividas", "transferencias_ignoradas", "assinaturas",
];
const LOTE = 500;

const urlOrigem = process.env.SUPABASE_DB_URL_ANTIGO?.trim();
const urlDestino = process.env.SUPABASE_DB_URL?.trim();
const sobrescrever = process.argv.includes("--sobrescrever");

function host(url: string): string {
  return url.replace(/^.*@/, "").replace(/\/.*$/, ""); // só host:porta, nunca usuário/senha
}

async function main(): Promise<void> {
  if (!urlOrigem || !urlDestino) {
    throw new Error("Defina no .env SUPABASE_DB_URL_ANTIGO (banco atual) e SUPABASE_DB_URL (banco novo).");
  }
  if (urlOrigem === urlDestino) throw new Error("Origem e destino são o mesmo banco.");
  console.log(`Origem:  ${host(urlOrigem)}\nDestino: ${host(urlDestino)}\n`);

  const origem = criarCliente(urlOrigem, 1);
  const destino = criarCliente(urlDestino, 1);
  try {
    // 1) Destino pronto?
    const [m] = await destino`select count(*)::int as n from financas.migracoes`.catch(() => {
      throw new Error("O destino ainda não tem as tabelas. Rode antes: npm run migrar");
    });
    const [mo] = await origem`select count(*)::int as n from financas.migracoes`;
    if (m.n !== mo.n) throw new Error(`Destino tem ${m.n} migração(ões) e a origem ${mo.n}. Rode npm run migrar no destino.`);
    const [{ n: jaTem }] = await destino`select count(*)::int as n from transacoes`;
    if (jaTem > 0 && !sobrescrever) {
      throw new Error(`O destino já tem ${jaTem} lançamento(s). Para apagar e copiar de novo: npm run copiar-banco -- --sobrescrever`);
    }

    // 2) Lê tudo da origem e guarda um backup local antes de mexer no destino.
    const dados: Record<string, Record<string, unknown>[]> = {};
    for (const t of TABELAS) dados[t] = [...(await origem`select * from ${origem(t)} order by 1`)];
    mkdirSync("backups", { recursive: true });
    const arquivo = `backups/antes-da-migracao_${new Date().toISOString().slice(0, 16).replace("T", "_").replace(":", "")}.json`;
    writeFileSync(arquivo, JSON.stringify({ geradoEm: new Date().toISOString(), origem: host(urlOrigem), tabelas: dados }));
    console.log(`Backup da origem salvo em ${arquivo}`);

    // 3) Grava no destino numa transação: ou copia tudo, ou nada.
    await destino.begin(async (tx) => {
      // Limpa (inclui as categorias padrão que a migração 002 criou, para manter os ids da origem).
      await tx.unsafe(`truncate ${TABELAS.map((t) => `financas.${t}`).join(", ")} restart identity cascade`);
      for (const t of TABELAS) {
        const linhas = dados[t];
        if (!linhas.length) continue;
        const colunas = Object.keys(linhas[0]);
        // Valores como vieram (jsonb chega como objeto e o driver o serializa de volta; sem stringify).
        const preparadas = linhas;
        for (let i = 0; i < preparadas.length; i += LOTE) {
          await tx`insert into ${tx(t)} ${tx(preparadas.slice(i, i + LOTE), colunas)}`;
        }
        process.stdout.write(`  ${t}: ${linhas.length}\n`);
      }
      // Sequências continuam de onde a origem parou.
      // (primeiro descobre quais tabelas têm coluna id; o Postgres não garante a ordem das condições num where)
      const comId = await tx<{ tabela: string }[]>`
        select table_name as tabela from information_schema.columns
        where table_schema = 'financas' and column_name = 'id' and table_name = any(${TABELAS}::text[])`;
      for (const { tabela } of comId) {
        const [{ seq }] = await tx<{ seq: string | null }[]>`select pg_get_serial_sequence(${"financas." + tabela}, 'id') as seq`;
        if (seq) await tx.unsafe(`select setval('${seq}', coalesce((select max(id) from financas.${tabela}), 0) + 1, false)`);
      }
    });

    // 4) Confere: contagem por tabela e somas dos valores.
    console.log("\nConferência (origem × destino):");
    let ok = true;
    for (const t of TABELAS) {
      const [a] = await origem`select count(*)::int as n from ${origem(t)}`;
      const [b] = await destino`select count(*)::int as n from ${destino(t)}`;
      const igual = a.n === b.n;
      ok &&= igual;
      console.log(`  ${igual ? "✓" : "✗"} ${t.padEnd(20)} ${a.n} × ${b.n}`);
    }
    const somas = (db: typeof origem) => db`
      select (select coalesce(sum(valor), 0) from transacoes)::text as transacoes,
             (select coalesce(sum(valor_real), 0) from ocorrencias)::text as ocorrencias,
             (select coalesce(sum(valor), 0) from metas_aportes)::text as aportes,
             (select coalesce(sum(saldo), 0) from contas)::text as saldos`;
    const [sa] = await somas(origem);
    const [sb] = await somas(destino);
    for (const k of Object.keys(sa) as (keyof typeof sa)[]) {
      const igual = sa[k] === sb[k];
      ok &&= igual;
      console.log(`  ${igual ? "✓" : "✗"} soma ${String(k).padEnd(15)} ${sa[k]} × ${sb[k]}`);
    }
    if (!ok) throw new Error("A conferência encontrou diferenças. O banco antigo continua intacto; não troque o .env.");
    console.log("\nCópia concluída e conferida. O banco antigo não foi alterado.");
  } finally {
    await Promise.all([origem.end(), destino.end()]);
  }
}

main().catch((e) => {
  console.error("\nFalha na cópia:", e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
