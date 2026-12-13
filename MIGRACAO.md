# Migração do banco: Ohio (us-east-2) → São Paulo (sa-east-1)

**Por quê:** cada ida ao banco hoje leva ~160 ms, porque o projeto Supabase está em Ohio. Em São Paulo deve cair para ~10–30 ms, e as telas ficam praticamente instantâneas.

**Quanto tempo:** ~15 minutos. O painel fica parado só durante a cópia, que leva menos de 1 minuto.

**Risco:** baixo.
- O banco antigo **não é alterado em nenhum momento**.
- A cópia acontece numa transação única: ou copia tudo, ou nada.
- Antes de gravar, a cópia salva um backup local em JSON.
- No fim, confere a contagem de cada tabela e as somas de valores.
- Se algo falhar, basta não trocar o `.env`. Se já tiver trocado, volte a linha antiga.

---

## Passo 1: criar o projeto novo (você)
1. No Supabase, na sua conta **pessoal**, crie um projeto novo.
2. Em **Region**, escolha **South America (São Paulo)**.
3. Guarde a senha do banco.
4. Espere o projeto ficar *Healthy*, o que leva 1 a 2 minutos.
5. Em **Connect**, escolha **Session pooler** (porta **5432**) e copie a URI. Troque `[YOUR-PASSWORD]` pela senha.
   - Confira se o host contém `sa-east-1`, por exemplo `aws-0-sa-east-1.pooler.supabase.com`.

## Passo 2: ajustar o `.env` (você)
No `C:\inter-financas\.env`:
1. **Renomeie** a linha atual `SUPABASE_DB_URL=...` para `SUPABASE_DB_URL_ANTIGO=...`, mantendo o valor.
2. **Adicione** a linha `SUPABASE_DB_URL=` com a URI do projeto novo.

O resultado fica assim:
```
SUPABASE_DB_URL_ANTIGO=postgresql://postgres.xxxx:SENHA_ANTIGA@aws-0-us-east-2.pooler.supabase.com:5432/postgres
SUPABASE_DB_URL=postgresql://postgres.yyyy:SENHA_NOVA@aws-0-sa-east-1.pooler.supabase.com:5432/postgres
```
Não cole as senhas no chat.

## Passo 3: parar o painel (você)
No terminal onde o painel roda, aperte **Ctrl+C**. Assim nenhuma sincronização grava no banco antigo durante a cópia.

## Passo 4: criar as tabelas e copiar os dados (eu ou você)
Criar as tabelas no banco novo:
```powershell
npm run migrar
```
Copiar e conferir:
```powershell
npm run copiar-banco
```
A cópia mostra a contagem de cada tabela e termina com **"Cópia concluída e conferida"**. Se aparecer ✗ ou "Falha", nada muda no banco antigo; me mande a mensagem.

## Passo 5: voltar a usar (você)
```powershell
npm run dev
```
Abra o painel e confira se as telas mostram os mesmos números. Eu também posso medir os tempos de novo.

## Passo 6: depois de uma semana usando sem problemas (você)
1. **Pause** o projeto antigo no Supabase, em *Project Settings → General → Pause project*.
2. Remova a linha `SUPABASE_DB_URL_ANTIGO` do `.env`.
3. Exclua o projeto antigo quando tiver certeza. Excluir é **definitivo**, por isso fica por último.

---

### Se precisar voltar atrás
- No `.env`, volte a apontar `SUPABASE_DB_URL` para o endereço antigo e reinicie o painel.
- O que entrou só no banco novo é recuperado na próxima sincronização, que relê os últimos 10 dias da Pluggy.
- Cadastros feitos só no banco novo (fixos, metas) precisariam ser refeitos.

### Detalhes técnicos da cópia (`src/copiar-banco.ts`)
- Copia todas as tabelas do schema `financas`, exceto `migracoes`, mantendo os mesmos ids.
- Apaga antes as categorias padrão que a migração cria no banco novo, para os ids da origem valerem.
- Acerta as sequências (`setval`), para novos cadastros continuarem a numeração.
- Recusa rodar se o banco novo ainda não tiver as tabelas, se as versões das migrações forem diferentes ou se ele já tiver lançamentos. Para refazer a cópia por cima: `npm run copiar-banco -- --sobrescrever`.
