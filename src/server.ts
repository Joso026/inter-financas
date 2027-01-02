// Painel local: http://127.0.0.1:PORTA (só acessível neste computador).
import { createServer } from "node:http";
import { readdirSync } from "node:fs";
import { config } from "./config.js";
import { sql } from "./db.js";
import { sincronizarAgora, tratar } from "./app.js";
import { loginAtivo } from "./auth.js";

const servidor = createServer((req, res) => void tratar(req, res, { estaticos: true }));

async function ciclo(): Promise<void> {
  const hora = () => new Date().toLocaleTimeString("pt-BR");
  try {
    const r = await sincronizarAgora();
    if (r.historicoInicial) console.log(`[${hora()}] Histórico importado: ${r.novas} transação(ões).`);
    else console.log(`[${hora()}] Sincronizado: ${r.novas} nova(s), ${r.alertas} alerta(s) de gasto.`);
  } catch (e) {
    console.error(`[${hora()}] Erro na sincronização: ${e instanceof Error ? e.message : e}`);
  }
}

const aplicadas = await sql<{ nome: string }[]>`select nome from financas.migracoes`.catch(() => []);
const pendentes = readdirSync(new URL("../db/migrations/", import.meta.url))
  .filter((f) => f.endsWith(".sql") && !aplicadas.some((a) => a.nome === f));
if (pendentes.length) {
  console.error(`O banco está desatualizado (${pendentes.length} migração(ões) pendente(s)). Rode: npm run migrar`);
  process.exit(1);
}

servidor.listen(config.porta, "127.0.0.1", () => {
  console.log(`Painel em http://127.0.0.1:${config.porta}  (sincronizando a cada ${config.intervaloMinutos} min${loginAtivo ? ", com login" : ""})`);
  if (process.env.SEM_SINCRONIZAR === "1") return void console.log("Sincronização automática desligada (SEM_SINCRONIZAR=1).");
  void ciclo();
  setInterval(() => void ciclo(), config.intervaloMinutos * 60 * 1000);
});
