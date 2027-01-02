# Widget no celular (Android)

O painel tem um endereço só para o widget: `/api/widget/<token>`. Ele devolve um resumo pequeno, com os valores já formatados. O widget é montado no app **KWGT** (Kustom Widget Maker, na Play Store).

## 1. Gerar o token (no computador)

```powershell
cd C:\inter-financas; npm run gerar-token-widget
```

O comando imprime `WIDGET_TOKEN=...` e o endereço completo do widget. Não cole isso em chats nem em lugar público: quem tiver o endereço vê o resumo.

## 2. Colocar o token na Vercel

1. Na Vercel, abra o projeto e vá em **Settings → Environment Variables**.
2. Adicione `WIDGET_TOKEN` com o valor gerado.
3. Faça **Redeploy**. Sem esse passo, a variável nova não vale.
4. Teste abrindo no navegador do celular o endereço `https://SEU-PAINEL.vercel.app/api/widget/<token>`. Deve aparecer um texto com `"saldoTxt"`.

Sem `WIDGET_TOKEN` configurado, o endereço responde sempre "Não autorizado".

**Para revogar** (celular perdido, endereço vazado): gere outro token, troque na Vercel e faça Redeploy. O antigo para de funcionar na hora.

## 3. Caminho rápido: arquivo pronto

1. Copie a linha `WIDGET_TOKEN=...` (do passo 1) para o `.env` do projeto.
2. Gere o arquivo do widget:

   ```powershell
   cd C:\inter-financas; npm run gerar-widget -- https://SEU-PAINEL.vercel.app
   ```

   Ele cria `widget\inter-financas.kwgt`, que fica fora do git porque contém o token.
3. Passe o arquivo para o celular por cabo USB ou pelo seu Google Drive. Não use chat nem e-mail.
4. No celular, coloque um widget **KWGT 4×2** na tela inicial e toque nele para abrir o editor. Toque no ícone de **importar** (pasta) e escolha o arquivo.
5. Opcional: selecione o fundo e configure **Toque → Abrir link** com o endereço do painel.
6. Salve (ícone de disquete).

O arquivo segue o formato de presets que outros projetos geram por script, mas não foi testado num celular. Se o KWGT recusar o arquivo ou algum texto aparecer vazio, use a montagem manual abaixo. Dependendo da versão, importar arquivos pode exigir o **KWGT Pro**.

## 4. Montagem manual no KWGT

1. Instale o **KWGT** na Play Store.
2. Na tela inicial, segure um espaço vazio e escolha **Widgets → KWGT**. Coloque um widget 2×2 ou 4×2.
3. Toque no widget vazio para abrir o editor e escolha **criar um widget vazio**.
4. Adicione itens de **Texto** (botão **+ → Texto**). No campo de texto de cada um, toque em **fórmula** e cole a fórmula correspondente:

| O que mostrar | Fórmula |
|---|---|
| Saldo | `$wg("https://SEU-PAINEL.vercel.app/api/widget/TOKEN", json, .saldoTxt)$` |
| Previsto fim do mês | `$wg("https://SEU-PAINEL.vercel.app/api/widget/TOKEN", json, .previstoFimMesTxt)$` |
| Quanto posso gastar por dia | `$wg("https://SEU-PAINEL.vercel.app/api/widget/TOKEN", json, .limiteDiaTxt)$` |
| Próxima conta | `$wg("https://SEU-PAINEL.vercel.app/api/widget/TOKEN", json, .proximaContaTxt)$` |
| Gasto no mês | `$wg("https://SEU-PAINEL.vercel.app/api/widget/TOKEN", json, .gastoMesTxt)$` |
| Gasto hoje | `$wg("https://SEU-PAINEL.vercel.app/api/widget/TOKEN", json, .gastoHojeTxt)$` |
| Último gasto | `$wg("https://SEU-PAINEL.vercel.app/api/widget/TOKEN", json, .ultimoGastoTxt)$` |
| Atualizado em | `Banco: $wg("https://SEU-PAINEL.vercel.app/api/widget/TOKEN", json, .sincronizadoTxt)$` |

Troque `SEU-PAINEL` pelo domínio do painel e `TOKEN` pelo token gerado.

**Dica:** para não repetir o endereço em toda fórmula, crie uma variável global. No editor, abra a aba **Globais**, toque em **+ → Texto**, dê o nome `url` e cole o endereço. Depois use `$wg(gv(url), json, .saldoTxt)$`.

5. Para abrir o painel ao tocar no widget, selecione o fundo do widget e vá em **Toque → Abrir link**, com `https://SEU-PAINEL.vercel.app`.
6. Salve (ícone de disquete).

### Destaques opcionais (cor do texto por fórmula)

- **Resultado do mês em vermelho quando negativo:** `$if(wg(gv(url), json, .resultadoMes) < 0, #EC4647, #0AAC23)$`
- **Aviso de fixos atrasados:** `$if(wg(gv(url), json, .fixosAtrasados) > 0, "⚠ " + wg(gv(url), json, .fixosAtrasados) + " fixo(s) atrasado(s)", "")$`

## Campos disponíveis

| Campo | Exemplo |
|---|---|
| `saldoTxt` / `saldo` | R$ 916,18 / 916.18 |
| `previstoFimMesTxt` / `previstoFimMes` | R$ 3.083,79 |
| `limiteDiaTxt` / `limiteDia` | R$ 42,50 / 42.5 (ou "faltam R$ 120,00" quando as contas passam do saldo) |
| `limiteAteTxt` | 31/12 (até quando vale o limite) |
| `proximaContaTxt` | Internet · R$ 99,90 · vence 23/12 |
| `gastoMesTxt` / `gastoMes` | R$ 5.159,14 |
| `entradasMesTxt` | R$ 4.100,73 |
| `resultadoMesTxt` / `resultadoMes` | -R$ 1.058,41 / -1058.41 |
| `gastoHojeTxt` | R$ 0,00 |
| `ultimoGastoTxt` | R$ 40,00 · Pix enviado - Fulano |
| `fixosAtrasados` | 2 |
| `alertasNaoLidos` | 29 |
| `sincronizadoTxt` | 21/12, 08:22 (última vez que os dados vieram do banco) |
| `erroSincronizacao` | true / false |
| `geradoTxt` | hora em que o resumo foi montado |

## Atualização

- O KWGT busca o endereço de tempos em tempos, quando o sistema deixa. Se o widget demorar a atualizar, faça os dois ajustes abaixo:
  - no KWGT, abra **Configurações → Opções avançadas → Modo de atualização** e escolha **Rápido**;
  - tire o KWGT da **otimização de bateria** do Android.
- Os números refletem o que já está no banco do painel. O Meu Pluggy sincroniza com o Inter a cada 24 h, e o painel roda a sincronização diária às 08h. O botão **Sincronizar** do painel puxa na hora.

## Segurança

- O token só lê este resumo. Ele não abre o painel, não altera nada e não dá acesso ao extrato.
- O token aparece no endereço. Por isso ele fica nos logs de requisição da Vercel, que são só seus. Se quiser, troque o token de vez em quando.
