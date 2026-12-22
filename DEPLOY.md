# Publicar na Vercel

O painel hospedado usa o mesmo banco (Supabase, São Paulo) e a mesma conexão Pluggy do painel local. Os dois podem funcionar ao mesmo tempo.

## 1. Gerar a senha e os segredos (no seu terminal)
```powershell
npm run gerar-senha
```
- Digite a senha duas vezes. Ela não aparece na tela.
- O script imprime 3 linhas: `APP_SENHA_HASH`, `APP_SEGREDO` e `CRON_SECRET`.
- Guarde essas linhas só até colá-las na Vercel. Não as coloque no GitHub nem em chats.

## 2. Importar o projeto
1. Entre em https://vercel.com/new com a sua conta pessoal e conecte o GitHub, se pedir.
2. Importe o repositório **Joso026/inter-financas**.
3. Em **Framework Preset**, escolha **Other**. Build, saída e região vêm do `vercel.json`.
4. Antes de clicar em *Deploy*, abra **Environment Variables** e cadastre:

| Nome | Valor |
|---|---|
| `SUPABASE_DB_URL` | o mesmo do seu `.env` (Session pooler de São Paulo, porta 5432) |
| `PLUGGY_CLIENT_ID` | o mesmo do `.env` |
| `PLUGGY_CLIENT_SECRET` | o mesmo do `.env` |
| `PLUGGY_ITEM_IDS` | o mesmo do `.env` |
| `APP_SENHA_HASH` | gerado no passo 1 |
| `APP_SEGREDO` | gerado no passo 1 |
| `CRON_SECRET` | gerado no passo 1 |
| `WIDGET_TOKEN` | opcional, para o widget do celular: veja WIDGET.md |

5. Clique em **Deploy**.

## 3. Conferir
- Abra o endereço `https://<projeto>.vercel.app`. Deve aparecer a tela de login.
- Entre com a senha e confira se as telas mostram os mesmos números do painel local.
- Em **Settings → Cron Jobs**, deve aparecer `/api/cron/sincronizar`, todo dia às 11:00 UTC (08:00 em Brasília).

## Como funciona
- Cada `git push` na branch `main` publica uma versão nova automaticamente.
- Sem `APP_SENHA_HASH` e `APP_SEGREDO`, a API recusa tudo (erro 503). Não existe painel hospedado sem senha.
- **Trocar a senha:** rode `npm run gerar-senha` de novo, atualize as variáveis na Vercel e faça um redeploy.
- **Derrubar todas as sessões abertas:** troque só o `APP_SEGREDO` e faça um redeploy.
- **Bloqueio de tentativas:** 5 senhas erradas do mesmo IP em 15 minutos (ou 30 no total em 1 hora) bloqueiam o login por 15 minutos.
- **Plano gratuito:** a sincronização automática roda 1 vez por dia. O botão "Sincronizar" funciona a qualquer hora.
