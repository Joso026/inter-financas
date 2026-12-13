// Teste rápido de configuração: autentica, lista as contas e as 5 últimas transações.
// Uso: npm run verificar
import { config } from "./config.js";
import { PluggyClient, nomeConta } from "./pluggy.js";

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pluggy = new PluggyClient(config.clientId, config.clientSecret);

for (const itemId of config.itemIds) {
  const item = await pluggy.item(itemId);
  console.log(`\nItem ${item.id} — ${item.connector?.name ?? "?"} — status ${item.status} — atualizado em ${item.lastUpdatedAt ?? "?"}`);
  for (const c of await pluggy.contas(itemId)) {
    console.log(`  ${nomeConta(c)} (${c.type}/${c.subtype}) nº ${c.number}: ${brl(c.balance)}`);
    const de = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const ts = (await pluggy.transacoes(c.id, { dateFrom: de })).sort((a, b) => b.date.localeCompare(a.date));
    for (const t of ts.slice(0, 5)) {
      console.log(`     ${t.date.slice(0, 10)}  ${t.type.padEnd(6)} ${brl(t.amount).padStart(14)}  ${t.description}`);
    }
  }
}
console.log("\nConfiguração OK.");
