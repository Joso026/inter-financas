// Gera os valores de login para as variáveis de ambiente (Vercel ou .env). Uso: npm run gerar-senha
// A senha é digitada sem aparecer na tela e nunca é gravada: só o hash sai daqui.
import { randomBytes } from "node:crypto";
import { stdin, stdout } from "node:process";
import { gerarHash } from "./auth.js";

function perguntarOculto(pergunta: string): Promise<string> {
  return new Promise((resolver) => {
    stdout.write(pergunta);
    let valor = "";
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const ouvir = (tecla: string) => {
      for (const c of tecla) {
        if (c === "\r" || c === "\n") {
          stdin.setRawMode?.(false);
          stdin.pause();
          stdin.off("data", ouvir);
          stdout.write("\n");
          return resolver(valor);
        }
        if (c === "\u0003") process.exit(130); // Ctrl+C
        if (c === "\u007f" || c === "\b") valor = valor.slice(0, -1);
        else valor += c;
      }
    };
    stdin.on("data", ouvir);
  });
}

const senha = await perguntarOculto("Escolha a senha do painel (mín. 12 caracteres): ");
if (senha.length < 12) {
  console.error("Senha curta demais. Use pelo menos 12 caracteres (uma frase funciona bem).");
  process.exit(1);
}
if ((await perguntarOculto("Repita a senha: ")) !== senha) {
  console.error("As senhas não conferem.");
  process.exit(1);
}

console.log(`
Copie estas 3 variáveis para a Vercel (Settings → Environment Variables).
Não cole em chats nem em arquivos que vão para o GitHub.

APP_SENHA_HASH=${await gerarHash(senha)}
APP_SEGREDO=${randomBytes(32).toString("base64url")}
CRON_SECRET=${randomBytes(24).toString("base64url")}
`);
