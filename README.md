# inter-financas

Painel pessoal, **somente leitura**, com o saldo e o extrato da sua conta PF do Banco Inter.
Os dados chegam pelo Open Finance por meio do **Meu Pluggy**, que é gratuito para quem lê as próprias contas.
O programa roda só no seu computador (`http://127.0.0.1:3737`) e avisa no próprio painel quando aparece um gasto novo.

> Não há nenhum código de pagamento ou transferência. O cliente só faz `GET`, além do `POST /auth`, que serve apenas para obter a chave de acesso.

## Como funciona

```
App do Inter ──(Open Finance)──► Meu Pluggy ──► API Pluggy ──► servidor local ──► Supabase (schema financas)
                                                                   │
                                                          painel em 127.0.0.1
```

- O servidor sincroniza a cada `INTERVALO_MINUTOS` (padrão: 30) e grava contas e transações no Supabase. O painel lê do banco.
- **Primeira sincronização:** importa 12 meses de histórico, sem gerar alertas.
- **Sincronizações seguintes:** relêem os últimos 10 dias. Cada saída nova vira um alerta em "Gastos detectados".
- O Meu Pluggy atualiza os dados com o Inter **a cada 24 horas**. Um gasto aparece depois da próxima atualização, não na hora.

### Categorias
A categoria de cada transação é decidida nesta ordem:
1. **Regras suas**, avaliadas da menor para a maior prioridade (ex.: "descrição contém uber → Transporte"). A comparação ignora maiúsculas, acentos e pontuação.
2. **Categoria enviada pela Pluggy**, traduzida pelo mapeamento da tela *Categorias e regras*.
3. **Sem categoria**.

Quando você troca a categoria de uma transação à mão, ela fica marcada como **manual** e nenhuma regra mexe nela de novo. Para voltar ao automático, escolha "↺ Automática".

Categorias marcadas como **"fora dos totais"** não entram nas somas de entradas e saídas, para não contar o mesmo dinheiro duas vezes. Vêm marcadas assim: Pagamento de fatura, Investimentos e Entre contas próprias.

### Fixos (gastos e ganhos recorrentes)
- **Cadastro:** nome, valor previsto, dia do vencimento, mensal ou anual, categoria e o **texto que aparece no extrato** (ex.: "claro", "copasa").
- **Conciliação automática** (a cada sincronização): para cada mês, procura um lançamento com o texto, do mesmo tipo (saída/entrada), até 7 dias antes ou depois do vencimento. O mais próximo em data e valor é vinculado e o mês fica **Pago**.
- **Situações:** ✓ Pago · ⏳ A vencer · ! Atrasado (venceu e não achou lançamento) · – Ignorado (não haverá este mês).
- **Alertas:** fixo atrasado há mais de 3 dias, e valor pago fora da tolerância (padrão: 15%).
- **Fixo sem texto de identificação:** não é conciliado sozinho. Use "Marcar pago" e escolha o lançamento (ou "Pago, sem lançamento").
- **Sugestões:** lançamentos que se repetem em pelo menos 3 meses, uma vez por mês, com valor parecido (±20%) e que aconteceram nos últimos 60 dias. "Não é fixo" esconde a sugestão de vez.
- **Editar um fixo:** mudanças de valor ou dia valem do mês atual em diante; o histórico fica como estava. Desativar mantém o histórico e remove os meses futuros.
- **Parcelas do cartão:** compras parceladas em aberto, projetadas mês a mês. Aparecem quando há cartão de crédito no compartilhamento do Meu Pluggy.

### Projeções e análises
- **Projeção do mês:** saldo de hoje + ganhos fixos a receber + entradas variáveis esperadas − fixos a pagar − parcelas − gastos variáveis estimados para os dias que faltam.
- **Projeção de 6, 12 ou 24 meses:** a cada mês soma ganhos fixos e entradas variáveis médias, e subtrai gastos fixos, parcelas e a média de gastos variáveis.
- **"Variável"** é tudo que não está vinculado a um fixo, não é parcelado e não está numa categoria fora dos totais. A média usa os últimos 3 meses completos.
- **Entradas variáveis** entram por padrão: quem não tem salário cadastrado como fixo teria uma projeção irreal sem elas. Desmarque a opção para ver a versão conservadora.
- **Saldo real dos meses passados:** reconstruído a partir do saldo de hoje, desfazendo os lançamentos da conta corrente.
- **Análises:** gastos por categoria comparados com o mês anterior e com a média dos 3 meses anteriores; entradas × saídas e resultado mês a mês, com taxa de poupança (resultado ÷ entradas).
- Cada gráfico tem uma **tabela de dados** ("Ver dados em tabela"). As cores seguem uma paleta validada para daltonismo.

### Plano: orçamentos, metas, diagnóstico e fechamentos
- **Orçamentos:** limite mensal por categoria, com barra de progresso, marca do ritmo previsto e situação (no limite, ritmo acima, perto do limite, estourado). Alerta em 80% e em 100%. As sugestões partem da média dos últimos 3 meses.
- **Alertas inteligentes**, verificados a cada sincronização nos lançamentos dos últimos 10 dias:
  - **Cobrança duplicada:** mesma conta, valor e descrição em até 2 dias.
  - **Assinatura nova:** primeira cobrança numa categoria de assinatura.
  - **Aumento de preço:** algo cobrado todo mês com valor idêntico (±2%) que veio mais de 5% mais caro. Fixos cadastrados têm o alerta de valor próprio.
  - **Gasto fora do comum:** lançamento de pelo menos R$ 100 e 3× maior que o normal da categoria (com no mínimo 8 lançamentos de histórico).
- **Metas:** valor, prazo e aportes/retiradas registrados à mão (o painel não move dinheiro). Mostra quanto falta e quanto guardar por mês para cumprir o prazo. A reserva de emergência sugerida é de 6 meses de gastos.
- **Diagnóstico e plano de ação:** regras simples sobre a projeção do mês, o ritmo dos variáveis, categorias acima da média, orçamentos, fixos atrasados, taxa de poupança, assinaturas, tarifas e juros, lançamentos sem categoria e a reserva. Cada item tem um atalho para agir. **Não faz recomendação de investimentos.**
- **Fechamento mensal:** na primeira sincronização de cada mês, o mês anterior é fechado com entradas, saídas, resultado, poupança, saldo final, categorias, fixos, orçamentos, metas e destaques. Dá para refazer pela tela.

## Configuração (uma vez)

### Pluggy
1. **Crie sua conta no Meu Pluggy** (https://meu.pluggy.ai) e conecte o Banco Inter.
2. **No Dashboard da Pluggy** (https://dashboard.pluggy.ai), abra a **aplicação demo** e conecte o seu item do Meu Pluggy. Guia oficial: https://meu.pluggy.ai/api-guide
3. **Copie** o **Client ID**, o **Client Secret** e o **ID do item**.

### Supabase (projeto pessoal)
1. Crie um projeto na sua conta **pessoal**, região *South America (São Paulo)*.
2. Em **Connect**, escolha **Session pooler** e copie a URI. Troque `[YOUR-PASSWORD]` pela senha do banco.

### Arquivo .env
```powershell
Copy-Item .env.example .env
notepad .env
```
Preencha `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET`, `PLUGGY_ITEM_IDS` e `SUPABASE_DB_URL`.

Para mais de um banco, separe os IDs por vírgula em `PLUGGY_ITEM_IDS` (e repita na Vercel). Um banco novo entra só para acompanhar, e poupança entra como dinheiro guardado: mude na tela Contas.

> O Client Secret da Pluggy expira em 180 dias. Quando expirar, gere outro no Dashboard e atualize o `.env`.

## Uso

```powershell
npm install
npm run migrar      # cria/atualiza as tabelas no Supabase (seguro rodar várias vezes)
npm test            # testes automáticos dos cálculos
npm run verificar   # testa a conexão com a Pluggy pelo terminal
npm run dev         # abre o painel em http://127.0.0.1:3737
npm run backup      # exporta todas as tabelas para backups/AAAA-MM-DD_HHMM.json
npm run copiar-banco # copia tudo de SUPABASE_DB_URL_ANTIGO para SUPABASE_DB_URL e confere (veja MIGRACAO.md)
```

Para abrir uma segunda cópia do painel sem sincronizar (útil para testes), defina `SEM_SINCRONIZAR=1` e outra `PORTA`.

### Telas
- **Visão geral:** quanto dá para gastar por dia, contas dos próximos 7 dias, saldos, entradas e saídas do mês, gastos por categoria e alertas de gastos novos. Inclui o orçamento da semana, que nunca libera mais do que o limite por dia.
- **Extrato:** busca, filtros (conta, categoria, tipo, período, valor), troca de categoria com um clique (com atalho para criar uma regra) e exportação CSV para o Excel.
- **Fixos:** mês a mês (◀ ▶), status de cada fixo, quanto falta pagar, sobra prevista, sugestões, cadastro e parcelas futuras. A aba Assinaturas mostra o custo por mês e por ano, o último aumento e avisa se uma marcada para cancelar for cobrada de novo. Cobranças em dúvida ficam em "Confira" e só entram na soma depois que você confirma.
- **Projeções:** simulador "posso comprar?", saldo previsto no fim do mês e nos próximos meses, com gráfico do saldo real e projetado e das entradas e saídas previstas.
- **Análises:** gastos por categoria (com a média de referência) e evolução mensal.
- **Plano:** diagnóstico com plano de ação, plano para quitar dívidas (inclusive consignado, descontado do salário), orçamentos, metas e fechamentos mensais. Mostra também por quantos meses o dinheiro guardado paga o essencial e uma renda segura para quem ganha valores diferentes a cada mês (salário nivelado). Estornos, Pix devolvidos e empréstimos recebidos não contam como renda nesse cálculo.
- **Perguntas:** 10 perguntas prontas (por que gastei mais, onde gastei, juros pagos…), com mês, conta e categoria à escolha. Sem IA: as respostas saem dos lançamentos e têm link para o Extrato.
- **Contas:** nome e papel de cada conta (dia a dia, dinheiro guardado ou só acompanhar), importação de extrato em OFX ou CSV e transferências entre contas para confirmar. Reimportar o mesmo extrato não duplica lançamentos.
- **Categorias e regras:** cadastro de categorias, regras com prévia do que capturam e mapeamento das categorias da Pluggy.

## Estrutura

| Arquivo | Função |
|---|---|
| `db/migrations/*.sql` | Esquema do banco (aplicado por `npm run migrar`) |
| `src/db.ts` | Conexão com o Supabase |
| `src/pluggy.ts` | Cliente da API Pluggy, somente leitura |
| `src/sync.ts` | Sincronização Pluggy → banco e alertas |
| `src/categorizacao.ts` | Regras e mapeamento de categorias |
| `src/fixos.ts` | Ocorrências mensais dos fixos e conciliação |
| `src/analise.ts` | Sugestões de fixos e parcelas futuras |
| `src/api-fixos.ts` | Endpoints dos fixos |
| `src/projecao.ts` | Cálculo das projeções |
| `src/filtros.ts` | O que conta nos totais (papel da conta e categoria), usado por todas as consultas |
| `src/calculo-limite.ts` | Contas do limite por dia, dos vencimentos e do simulador (sem banco, coberto por testes) |
| `src/limite.ts`, `src/api-limite.ts` | Dados e endpoints do limite e do simulador |
| `src/calculo-dividas.ts`, `src/api-dividas.ts` | Simulação de quitação (coberta por testes) e endpoints das dívidas |
| `src/api-contas.ts` | Papel e apelido das contas, importação e transferências |
| `src/extrato-arquivo.ts`, `src/transferencias.ts` | Leitura de OFX e CSV e busca de pares entre contas (cobertas por testes) |
| `src/calculo-guardar.ts`, `src/guardar.ts`, `src/api-guardar.ts` | Reserva em meses, orçamento da semana e assinaturas (cálculos cobertos por testes) |
| `src/calculo-renda.ts`, `src/renda.ts` | Salário nivelado (cálculo coberto por testes) |
| `src/calculo-perguntas.ts`, `src/api-perguntas.ts` | Respostas da tela Perguntas (cálculos cobertos por testes) |
| `testes/*.test.mjs` | Testes automáticos (`npm test`) |
| `src/api-analises.ts` | Endpoints de projeção e análises |
| `src/inteligencia.ts` | Alertas inteligentes e situação dos orçamentos |
| `src/diagnostico.ts` | Diagnóstico, metas e fechamento mensal |
| `src/api-plano.ts` | Endpoints de orçamentos, metas, diagnóstico e fechamentos |
| `src/api.ts` | Endpoints `/api/*` |
| `src/server.ts` | Servidor local e agendamento |
| `src/backup.ts`, `src/migrar.ts`, `src/verificar.ts` | Scripts de linha de comando |
| `public/` | Painel (HTML, CSS e módulos JS, sem build) |

## Segurança

- O servidor escuta apenas em `127.0.0.1`, então não fica acessível na rede.
- As tabelas ficam no schema `financas`, que **não é exposto** pela API pública do Supabase. O RLS está ligado em todas as tabelas, sem policies, então as chaves `anon`/`authenticated` não leem nada.
- A única credencial do banco é a `SUPABASE_DB_URL` no `.env`, usada só pelo servidor local.
- `.env`, `data/` e `backups/` estão no `.gitignore`.
- As ações do painel (POST, PUT, PATCH, DELETE) só são aceitas a partir da própria página.
