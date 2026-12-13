# Plano de evolução — inter-financas

Status: **aprovado** · Fase 1 em uso desde 13/12/2026 · Fases 2, 3 e 4 implementadas em 13/12/2026

## 1. Decisões de arquitetura

| Tema | Decisão | Motivo |
|---|---|---|
| Banco | Projeto Supabase **pessoal**, região `sa-east-1` (São Paulo) | Separado da conta da empresa; latência baixa |
| Acesso ao banco | Conexão **Postgres direta** pelo pooler (pacote `postgres`), feita só pelo servidor local | Uma única credencial (`SUPABASE_DB_URL`) no `.env`; nenhuma chave vai ao navegador |
| Isolamento | Tabelas num schema próprio **`financas`**, **não exposto** na Data API, com **RLS ligado** em todas as tabelas e sem policies | Mesmo que alguém obtenha a chave `anon`, não lê nada. Dados bancários exigem esse cuidado |
| Migrações | Arquivos SQL versionados em `db/migrations/NNN_nome.sql`, aplicados por `npm run migrar` (tabela `financas.migracoes` controla o que já rodou) | Reprodutível; posso rodar daqui sem ver a senha, porque ela fica só no `.env` |
| Frontend | Continua sem build: HTML + módulos ES em `public/js/`, navegação por abas (hash), **Chart.js** servido localmente de `node_modules` | Simples de manter; sem CDN |
| Servidor | Continua `node:http` em `127.0.0.1`, com uma pequena tabela de rotas e API em `/api/*` | Sem dependências desnecessárias |
| Sincronização | O monitor grava contas e transações no Supabase (upsert). O painel passa a ler **do banco**, não da Pluggy | Relatórios rápidos e histórico além dos 12 meses que a Pluggy guarda |

> O conector Supabase disponível nesta sessão está ligado à organização da empresa (assescont). **Não vou usá-lo** neste projeto. Tudo passa pela conexão do `.env`.

## 2. Modelo de dados (schema `financas`)

```
contas            id (pluggy) PK · item_id · tipo BANK/CREDIT · subtipo · nome · numero
                  saldo numeric(14,2) · limite · limite_disponivel · atualizado_em

categorias        id · nome · tipo (gasto|ganho|ambos) · cor · icone · pai_id → categorias
                  codigos_pluggy text[]   ← mapeia as categorias que a Pluggy envia
                  sistema bool            ← as que vêm prontas (tradução PT-BR)

transacoes        id (pluggy) PK · conta_id → contas · data date · descricao · valor numeric(14,2)
                  (negativo = saída) · tipo DEBIT/CREDIT · status · categoria_pluggy
                  categoria_id → categorias · categoria_manual bool
                  parcela_atual · parcelas_total · recorrente_id → recorrentes
                  bruto jsonb · criado_em · atualizado_em
                  índices: (conta_id, data), (data), (categoria_id)

regras            id · padrao · modo (contem|comeca|regex) · conta_id? · valor_min? · valor_max?
                  categoria_id · prioridade · ativo

recorrentes       id · tipo (gasto|ganho) · nome · valor_previsto · frequencia (mensal|anual|semanal)
                  dia · mes (se anual) · categoria_id · padrao_descricao · tolerancia_pct
                  conta_id? · inicio · fim? · ativo

ocorrencias       recorrente_id · competencia (1º dia do mês) · transacao_id? · valor_real?
                  status (pendente|pago|atrasado|ignorado) · UNIQUE(recorrente_id, competencia)

orcamentos        categoria_id · competencia · valor · UNIQUE(categoria_id, competencia)     [fase 4]
metas             id · nome · valor_alvo · valor_atual · prazo · ativo                       [fase 4]

alertas           id · tipo (gasto_novo|duplicado|assinatura_nova|aumento_preco|orcamento|fixo_atrasado)
                  transacao_id? · titulo · valor · detalhes jsonb · lido · criado_em

sincronizacoes    id · inicio · fim · novas · atualizadas · erro
```

**Regras de sincronização**
- **Primeira execução:** importa 12 meses de histórico, sem gerar alertas.
- **Execuções seguintes:** relê os últimos 10 dias. Faz `INSERT … ON CONFLICT (id) DO UPDATE` e **preserva** `categoria_id` quando `categoria_manual = true`. Só as transações realmente inseridas geram alertas.
- **Categoria de cada transação nova:** primeiro as **regras do usuário** (por prioridade), depois o mapeamento da categoria Pluggy e, por último, "Sem categoria".
- **Risco conhecido:** uma transação pendente pode trocar de ID quando é liquidada. Mitigação na fase 4: o alerta de duplicidade compara data, valor e descrição.

## 3. Fases

### Fase 1 — Fundação (banco + categorias) ✅
1. Criar o runner de migrações e a migração `001_inicial.sql` (todas as tabelas acima, exceto as da fase 4, RLS ligado).
2. Seed de categorias em PT-BR com o mapeamento das categorias Pluggy (Alimentação, Mercado, Transporte, Moradia, Saúde, Educação, Lazer, Assinaturas, Compras, Transferências, Salário, Investimentos, Impostos/Taxas, Outros…).
3. Reescrever o monitor: gravar no banco, aplicar as regras e gerar alertas em `alertas`. Aposentar o `data/estado.json`.
4. Importar o histórico inicial de 12 meses.
5. API e telas: **Extrato** com busca e filtros (texto, categoria, conta, período, valor), troca de categoria com um clique (e opção "criar regra para descrições parecidas") e tela **Categorias e regras** (CRUD).
6. Botão para exportar o extrato filtrado em CSV.

**Pronto quando:** o histórico aparece vindo do banco, recategorizar persiste, uma regra nova recategoriza as transações antigas (opcional) e as futuras, e os alertas continuam funcionando.

### Fase 2 — Fixos (gastos e ganhos) ✅
1. CRUD de **recorrentes** (gastos e ganhos fixos).
2. **Sugestão automática:** detecta descrições que se repetem em ≥ 3 meses com valor parecido (±15%) e oferece "Cadastrar como fixo".
3. **Conciliação mensal:** associa as transações às ocorrências (pelo padrão de descrição, valor ± tolerância e janela de ±5 dias do vencimento). Mostra status pago, a vencer ou atrasado e alerta quando o valor mudou.
4. **Parcelas do cartão:** lê `parcela_atual/parcelas_total` e projeta as parcelas futuras como compromissos.

**Pronto quando:** a tela "Fixos do mês" mostra cada item com status correto, e as parcelas futuras aparecem listadas por mês.

### Fase 3 — Dashboards e projeções ✅
1. **Visão geral:** saldo atual, entradas e saídas do mês, taxa de poupança e fixos pendentes.
2. **Projeção do mês:** saldo + ganhos a receber − fixos a pagar − parcelas − média diária de variáveis × dias restantes.
3. **Projeção de 6 a 12 meses:** linha de saldo estimado com barras de ganhos fixos × (fixos + parcelas + média de variáveis).
4. **Gastos por categoria:** rosca + tabela comparando com o mês anterior e a média de 3 meses.
5. **Evolução mensal:** barras de entradas × saídas dos últimos 12 meses.

**Pronto quando:** os números do dashboard batem com o extrato e a projeção recalcula quando você altera um fixo.

### Fase 4 — Inteligência e planos de ação ✅
1. **Orçamentos por categoria:** barra de progresso e alertas em 80% e 100%.
2. **Alertas inteligentes:** duplicidade, assinatura nova, aumento de preço, gasto muito acima da média e fixo atrasado.
3. **Metas:** reserva de emergência e outras, com o ritmo mensal necessário.
4. **Diagnóstico e plano de ação:** texto gerado por regras a partir dos dados (sem recomendação de investimentos).
5. **Fechamento mensal:** relatório salvo no dia 1.

## 4. Observações
- **Plano gratuito do Supabase:** o projeto pausa após 7 dias sem uso. Enquanto o painel estiver rodando, a sincronização a cada 30 min mantém o projeto ativo. Se ele pausar, basta reativar no dashboard.
- **Backup:** o plano gratuito não tem backup diário que você consiga baixar. Na fase 1 entra um `npm run backup`, que exporta as tabelas para JSON em `backups/`.
