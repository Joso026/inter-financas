Quero que você crie um widget para a tela inicial do meu celular Android e me ajude a instalá-lo. Siga as regras e as instruções abaixo.

## Contexto

- Tenho um painel financeiro pessoal hospedado na Vercel. Ele lê meu Banco Inter pelo Meu Pluggy e só consulta dados, sem fazer transações.
- O painel tem um endereço só para o widget: `https://<meu-painel>.vercel.app/api/widget/<token>`.
- Esse endereço devolve um JSON pequeno, com os valores já formatados em reais.
- Vou montar o widget no app **KWGT (Kustom Widget Maker)**, que já está instalado ou que vou instalar pela Play Store.

## Regra de segurança (obrigatória)

- **Nunca me peça o token nem o endereço completo, e não aceite se eu mandar por engano.** Se ele aparecer na conversa ou num print, me avise para gerar outro token.
- O endereço completo vai num único lugar: numa **variável global do KWGT chamada `url`**, que eu mesmo preencho no celular.
- Todas as fórmulas usam `gv(url)`, nunca o endereço escrito.
- Quando eu mandar prints, lembre-me de esconder a variável `url`.

## Campos do JSON

Exemplo de resposta (dados fictícios):

```json
{
  "saldo": 916.18, "saldoTxt": "R$ 916,18",
  "previstoFimMes": 3083.79, "previstoFimMesTxt": "R$ 3.083,79",
  "limiteDia": 42.5, "limiteDiaTxt": "R$ 42,50", "limiteAteTxt": "31/12",
  "proximaContaTxt": "Internet · R$ 99,90 · vence 23/12",
  "gastoMes": 5159.14, "gastoMesTxt": "R$ 5.159,14",
  "entradasMesTxt": "R$ 4.100,73",
  "resultadoMes": -1058.41, "resultadoMesTxt": "-R$ 1.058,41",
  "gastoHojeTxt": "R$ 0,00",
  "ultimoGastoTxt": "R$ 40,00 · Pix enviado - Fulano",
  "fixosAtrasados": 2,
  "alertasNaoLidos": 29,
  "sincronizadoTxt": "21/12, 08:22",
  "erroSincronizacao": false,
  "geradoTxt": "21/12, 21:49"
}
```

- Os campos `...Txt` são texto pronto para exibir.
- Os campos sem `Txt` são números, para comparações.
- `sincronizadoTxt` é a última vez que os dados vieram do banco.

Fórmula do KWGT para ler um campo: `$wg(gv(url), json, .saldoTxt)$`

## Layout que eu quero (widget 4×2)

| Posição | Conteúdo | Tamanho | Cor |
|---|---|---|---|
| Fundo | Retângulo com cantos arredondados (raio 40), 700 × 340 | — | `#FF1C1C1E` |
| No alto, à esquerda | `Inter · saldo hoje` | 22 | laranja `#FFFF7A00` |
| No alto, à direita | `banco $wg(gv(url), json, .sincronizadoTxt)$` | 18 | cinza claro `#FFB0B0B5` |
| Abaixo, grande | `$wg(gv(url), json, .saldoTxt)$` | 60 | branco `#FFFFFFFF` |
| Meio, à esquerda | `Fim do mês: $wg(gv(url), json, .previstoFimMesTxt)$` | 22 | branco |
| Meio, à direita | `Por dia: $wg(gv(url), json, .limiteDiaTxt)$` | 22 | branco |
| Embaixo, linha 1 | `Conta: $wg(gv(url), json, .proximaContaTxt)$` | 19 | cinza claro |
| Embaixo, linha 2 | `$if(wg(gv(url), json, .fixosAtrasados) > 0, "⚠ " + wg(gv(url), json, .fixosAtrasados) + " fixo(s) atrasado(s)", "✓ Fixos em dia")$` | 19 | amarelo `#FFFBB315` |
| Toque no widget | Abrir link: o endereço do painel (sem `/api/...`) | — | — |

## O que fazer

### Passo 1: gerar o arquivo `.kwgt` para eu baixar

- Se você puder criar arquivos, gere `inter-financas.kwgt`.
- O arquivo é um ZIP com um único `preset.json`, compactado com deflate.
- Use o modelo abaixo.
- Mantenha `COLE_AQUI_O_ENDERECO_DO_WIDGET` como valor da variável global: eu troco no celular.

```json
{
  "preset_info": { "version": 11, "title": "Inter Finanças", "description": "Saldo e previsão do mês",
    "width": 720, "height": 360, "xscreens": 1, "yscreens": 1, "features": "" },
  "preset_root": {
    "internal_type": "RootLayerModule",
    "internal_toggles": {},
    "globals": { "url": { "type": "TEXT", "title": "Endereço do widget", "value": "COLE_AQUI_O_ENDERECO_DO_WIDGET" } },
    "internal_events": [ { "action": "KUSTOM_ACTION", "kustom_action": "TEXT_UPDATE" } ],
    "viewgroup_items": [ {
      "internal_type": "OverlapLayerModule", "internal_title": "Cartão", "position_anchor": "CENTER",
      "viewgroup_items": [
        { "internal_type": "ShapeModule", "internal_title": "Fundo", "shape_type": "RECT", "shape_width": 700, "shape_height": 340, "shape_corners": 40, "paint_color": "#FF1C1C1E", "position_anchor": "CENTER" },
        { "internal_type": "TextModule", "internal_title": "Rótulo", "text_expression": "Inter · saldo hoje", "text_size": 22, "paint_color": "#FFFF7A00", "position_anchor": "TOPLEFT", "position_padding_left": 36, "position_padding_top": 28 },
        { "internal_type": "TextModule", "internal_title": "Atualizado", "text_expression": "banco $wg(gv(url), json, .sincronizadoTxt)$", "text_size": 18, "paint_color": "#FFB0B0B5", "position_anchor": "TOPRIGHT", "position_padding_right": 36, "position_padding_top": 30 },
        { "internal_type": "TextModule", "internal_title": "Saldo", "text_expression": "$wg(gv(url), json, .saldoTxt)$", "text_size": 60, "paint_color": "#FFFFFFFF", "position_anchor": "TOPLEFT", "position_padding_left": 36, "position_padding_top": 62 },
        { "internal_type": "TextModule", "internal_title": "Previsto", "text_expression": "Fim do mês: $wg(gv(url), json, .previstoFimMesTxt)$", "text_size": 22, "paint_color": "#FFFFFFFF", "position_anchor": "CENTERLEFT", "position_padding_left": 36, "position_padding_top": 70 },
        { "internal_type": "TextModule", "internal_title": "Limite por dia", "text_expression": "Por dia: $wg(gv(url), json, .limiteDiaTxt)$", "text_size": 22, "paint_color": "#FFFFFFFF", "position_anchor": "CENTERRIGHT", "position_padding_right": 36, "position_padding_top": 70 },
        { "internal_type": "TextModule", "internal_title": "Próxima conta", "text_expression": "Conta: $wg(gv(url), json, .proximaContaTxt)$", "text_size": 19, "paint_color": "#FFB0B0B5", "position_anchor": "BOTTOMLEFT", "position_padding_left": 36, "position_padding_bottom": 52 },
        { "internal_type": "TextModule", "internal_title": "Avisos", "text_expression": "$if(wg(gv(url), json, .fixosAtrasados) > 0, \"⚠ \" + wg(gv(url), json, .fixosAtrasados) + \" fixo(s) atrasado(s)\", \"✓ Fixos em dia\")$", "text_size": 19, "paint_color": "#FFFBB315", "position_anchor": "BOTTOMLEFT", "position_padding_left": 36, "position_padding_bottom": 22 }
      ]
    } ]
  }
}
```

- Se não puder criar arquivos, pule direto para o passo 3.

### Passo 2: importar e preencher o endereço

Me guie, um passo de cada vez e esperando eu confirmar cada um:

1. Baixar o arquivo no celular.
2. Colocar um widget KWGT 4×2 na tela inicial.
3. Tocar no widget para abrir o editor e usar o ícone de importar (pasta) para escolher o arquivo.
4. Abrir a aba **Globais** e trocar o valor de `url` pelo endereço do widget, que eu copio das minhas anotações.
   - Se a variável `url` não existir depois de importar, me ensine a criá-la: **+ → Texto**, com o nome `url`.
5. Configurar o toque no fundo: **Toque → Abrir link**, com o endereço do painel.
6. Salvar.

Avisos:
- O formato `.kwgt` acima não tem documentação oficial.
- Se o KWGT recusar o arquivo, mostrar o widget vazio ou exigir a versão Pro para importar, vá para o passo 3.

### Passo 3 (alternativa): montar à mão no editor do KWGT

- Me guie pelo editor do KWGT para recriar o layout da tabela, item por item:
  - criar a global `url`;
  - adicionar a forma do fundo;
  - adicionar cada texto com sua fórmula, tamanho, cor e posição.
- Passe uma fórmula por vez, num bloco de código fácil de copiar.
- Use meus prints para dizer onde tocar.

### Se algo der errado

- **Texto vazio ou "error"**: peça para eu abrir o endereço do widget no navegador do celular.
  - Se aparecer `{"erro":"Não autorizado"}`, o token está errado ou o `WIDGET_TOKEN` não está na Vercel. Nesse caso, falta fazer o Redeploy depois de criar a variável.
  - Se aparecer o JSON, o problema está na fórmula ou na variável `url`.
- **Não atualiza**: no KWGT, **Configurações → Opções avançadas → Modo de atualização → Rápido**. Também tire o KWGT da otimização de bateria do Android.

Comece me perguntando se o KWGT já está instalado e se você consegue gerar arquivos para download nesta conversa.
