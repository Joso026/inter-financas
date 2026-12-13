import { existsSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");

function obrigatoria(nome: string): string {
  const valor = process.env[nome]?.trim();
  if (!valor) {
    throw new Error(`Variável ${nome} não definida. Copie .env.example para .env e preencha.`);
  }
  return valor;
}

export const config = {
  clientId: obrigatoria("PLUGGY_CLIENT_ID"),
  clientSecret: obrigatoria("PLUGGY_CLIENT_SECRET"),
  itemIds: obrigatoria("PLUGGY_ITEM_IDS")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  intervaloMinutos: Math.max(5, Number(process.env.INTERVALO_MINUTOS) || 30),
  porta: Number(process.env.PORTA) || 3737,
};
