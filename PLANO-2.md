# Plano 2: avisar antes do gasto

Status: **aprovado em 02/01/2027** · Fase 1 implementada em 02/01/2027, aguardando conferência · plano para quitar dívidas (Fase 4) antecipado e implementado em 02/01/2027 · Fase 2 implementada em 02/01/2027, falta conectar ou importar os outros bancos · Fase 3 implementada em 02/01/2027 · Fase 4 completa em 02/01/2027 · Fase 5 implementada em 02/01/2027

Escopo: as 10 ideias aprovadas no brainstorm. O modo casal (segundo acesso, divisão de gastos) está fora.

Restrições: mesma stack, só leitura no banco, avisos só dentro do sistema e no widget, sem custo novo.

## 1. O que a leitura do código e dos dados mostrou

| Achado | Consequência no plano |
|---|---|
| Todas as contas `BANK` entram no saldo, na projeção, no widget e no fechamento | Conectar a conta de guardar sem mais nada inflaria o saldo e o limite por dia. Cada conta precisa de um papel antes |
| A Pluggy permite até 5 conexões grátis, **todas do mesmo titular**; dados de outra pessoa exigem plano pago ([ajuda](https://passport.pluggy.ai/support)) | O banco da esposa entra por arquivo de extrato, não por conexão |
| Se uma conexão falha, a sincronização inteira para (`src/sync.ts`) | Isolar o erro por conexão antes de ter mais de uma |
| `hojeISO()` usa o fuso do servidor, e a Vercel roda em UTC | Depois das 21h o painel hospedado já acha que é amanhã (e, no último dia, outro mês). Isso erraria o limite por dia |
| Não há cartão conectado, e "Pagamento de fatura" fica fora dos totais (11 pagamentos em 8 meses, o último em 06/09/2026) | Sem o cartão conectado, pagar a fatura é gasto real e precisa contar |
| 66,5% das saídas dos últimos 90 dias estão em "Transferências" | Reserva, orçamento por semana e perguntas dependem de classificar melhor esses lançamentos |
| Ainda não há orçamentos nem metas cadastrados | As telas novas precisam funcionar com esses dados vazios |

## 2. Fases

Cada fase termina com testes, um commit e a sua conferência. As fases 1 e 3 a 5 têm migração, que você aplica com `npm run migrar`. O `git push` também é seu.

### Fase 1. Base + as três prioridades (ideias 1, 2 e 6) ✅

**Base**
- Migração `010_contas_papel.sql`: `contas.papel` = `dia_a_dia` (padrão) | `reserva` | `acompanhar`. Só `dia_a_dia` entra no saldo disponível, na projeção, no widget e no fechamento.
- `src/datas.ts`: "hoje" sempre em `America/Sao_Paulo`.
- Pagamento de fatura conta como gasto enquanto não houver cartão conectado.

**Limite por dia** (`src/limite.ts`, Visão geral e widget)
- Livre = saldo do dia a dia + ganhos fixos a receber − fixos a pagar − parcelas − fatura em aberto − o que falta da meta do Desafio no mês.
- Limite = livre ÷ dias até o fim do mês, contando hoje.
- Como você recebe mais de uma vez por mês, o cálculo também é feito até a véspera de cada recebimento, e vale o **menor** resultado. Assim o limite não gasta hoje um dinheiro que só chega depois.
- Ganhos variáveis e ganhos atrasados não contam. Gastos atrasados contam.
- O cartão abre a conta detalhada. Se o livre for negativo, mostra "faltam R$ X", sem sugerir gasto.

**Contas a vencer**
- Lista dos próximos 7 dias, com atrasadas no topo e o saldo depois de cada conta.
- Alerta novo `fixo_a_vencer` 3 dias antes, uma vez por ocorrência. Some quando a conta é paga.
- No widget: próxima conta, valor e data.

**Simulador "posso comprar?"** (na tela Projeções)
- Entrada: valor, parcelas e mês da primeira parcela. Nada é gravado.
- Saída: limite por dia antes e depois, saldo mês a mês com e sem a compra e o primeiro mês que ficaria negativo.

**Pronto quando:** o detalhamento do limite soma exatamente o valor mostrado; painel e widget mostram o mesmo número; às 22h a data continua sendo a de hoje.

### Fase 2. Todos os bancos juntos (ideia 9) ✅

- Migração `012_contas_origem.sql`: `contas.origem` (`pluggy` | `arquivo`), `contas.apelido` e data do último extrato importado.
- Sincronização isolada por conexão: uma falha vira aviso, e as outras continuam.
- **Conta de guardar:** conexão Pluggy, se você for titular. Papel `reserva`. Se ela não aparecer, entra por arquivo.
- **Conta da esposa:** ela exporta o extrato em OFX (ou CSV) e você importa na tela. Papel `acompanhar`. Reimportar o mesmo arquivo não duplica lançamentos.
- Transferências entre as contas de vocês: o painel encontra o par (mesmo valor, sinais opostos, até 2 dias) e sugere marcar como "Entre contas próprias". Só marca com a sua confirmação.
- Visão geral separa "para gastar", "guardado" e "acompanhadas"; filtro por conta nas Análises.

**Pronto quando:** o limite por dia não muda ao conectar a conta de guardar, e uma transferência entre contas não aparece como gasto nem como ganho.

**Depende de você:** conectar o banco no Meu Pluggy, colocar o novo ID em `PLUGGY_ITEM_IDS` (no `.env` e na Vercel) e ter o OK da sua esposa para guardar o extrato dela aqui.

### Fase 3. Guardar e cortar (ideias 3, 4 e 5) ✅

- Migração `013_essenciais_assinaturas.sql`: `categorias.essencial` e tabela `assinaturas` (chave, decisão, data).
- **Reserva em meses:** saldo das contas `reserva` ÷ média mensal de gastos essenciais. As essenciais vêm pré-marcadas (mercado, moradia, contas, saúde, transporte), e você ajusta.
- **Orçamento por semana:** divide o que resta do mês pelas semanas que faltam e recalcula quando uma estoura. Usa os orçamentos por categoria quando existirem e, sem eles, o livre do limite por dia. Não cria um segundo limite concorrente.
- **Assinaturas:** nova aba em Fixos com custo mensal e anual, último aumento e decisão "manter" ou "cancelar". Se uma marcada como "cancelar" for cobrada de novo, gera alerta.

**Pronto quando:** cada número abre os lançamentos que o formam.

### Fase 4. Renda e dívidas (ideias 7 e 8) ✅

- Migração `011_dividas.sql` ✅: tabela `dividas` (nome, saldo, juros ao mês, parcela, atraso, fixo ligado).
- **Salário nivelado** ✅ (na tela Plano, sem migração): usa os meses completos do histórico e sugere uma renda segura, igual à média dos 3 meses mais fracos. Mostra quanto separar nos meses bons e quanto usar nos fracos.
- **Plano para quitar dívidas** ✅ (na tela Plano, antecipado): compara pagar primeiro a de maior juro e a de menor saldo, com data de término e total de juros de cada uma. Avisa se a parcela não cobre os juros. Sem dívidas cadastradas, a seção fica recolhida.

**Pronto quando:** os cálculos batem com exemplos conferidos à mão.

### Fase 5. Assistente de perguntas (ideia 11) ✅

- Nova tela "Perguntas", **sem IA**: cerca de 10 perguntas prontas, com mês, categoria e conta à escolha. Exemplos: "Por que gastei mais este mês?", "Quanto gastei em X?", "O que mudou desde o mês passado?".
- As respostas saem de consultas fixas, com link para os lançamentos. Custo zero, e nenhum dado sai do painel.
- Pergunta livre com IA fica como opção futura, com decisão separada, porque tem custo por uso e envia dados financeiros a terceiros.

**Pronto quando:** cada resposta bate com o filtro equivalente no Extrato.

## 3. Testes

Hoje o projeto não tem testes automatizados. A Fase 1 cria `npm test` com o executor do próprio Node, sem dependência nova, para limite, datas, simulador, leitura de OFX e dívidas. As telas são conferidas em banco de teste, em tamanho de computador e de celular.

## 4. Riscos

- **Dados com até 24 h de atraso:** o limite mostra a hora da última sincronização.
- **Fixo sem cadastro:** o limite sai alto demais. O cartão avisa quando houver sugestões de fixos pendentes.
- **Dados da esposa:** ficam visíveis para quem tiver a senha do painel. Dá para apagar a conta e os lançamentos dela pela tela.
- **Extrato em arquivo:** fica desatualizado entre uma importação e outra. A conta mostra "atualizado até DD/MM".

## 5. Decisões em aberto

| Decisão | Recomendação | Quando precisa |
|---|---|---|
| A conta da esposa entra no limite por dia? | Não: só acompanhar | Fase 2 |
| Quem é o titular da conta de guardar? | (resposta sua) | Fase 2 |
| Assistente com ou sem IA? | Sem IA | Fase 5 |
