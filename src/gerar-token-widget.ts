// Gera o token do widget do celular (WIDGET_TOKEN). Uso: npm run gerar-token-widget
// Coloque o valor nas variáveis de ambiente da Vercel (e no .env, se quiser testar no computador).
// Para revogar o acesso do widget, gere outro e troque na Vercel.
import { randomBytes } from "node:crypto";

const token = randomBytes(32).toString("base64url");
console.log("\nWIDGET_TOKEN=" + token + "\n");
console.log("Endereço para o widget (troque pelo domínio do seu painel na Vercel):");
console.log("https://SEU-PAINEL.vercel.app/api/widget/" + token + "\n");
console.log("Guarde só no app do widget e na Vercel. Não compartilhe: quem tiver esse endereço vê o resumo.");
