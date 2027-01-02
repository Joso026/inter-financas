// Gera o arquivo do widget para o KWGT (Android), já com o endereço e o token do seu painel.
// Uso: npm run gerar-widget -- https://SEU-PAINEL.vercel.app
//   (ou defina PAINEL_URL no .env). O token vem de WIDGET_TOKEN no .env.
// Saída: widget/inter-financas.kwgt (pasta fora do git: o arquivo contém o token).
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { crc32, deflateRawSync } from "node:zlib";

if (existsSync(".env")) process.loadEnvFile(".env");

const painel = (process.argv[2] ?? process.env.PAINEL_URL ?? "").trim().replace(/\/+$/, "");
const token = process.env.WIDGET_TOKEN?.trim() ?? "";

if (!/^https:\/\/[^/\s]+$/.test(painel)) {
  console.error("Informe o endereço do painel, ex.: npm run gerar-widget -- https://meu-painel.vercel.app");
  process.exit(1);
}
if (token.length < 32) {
  console.error("WIDGET_TOKEN não encontrado no .env. Rode `npm run gerar-token-widget` e copie a linha WIDGET_TOKEN=... para o .env.");
  process.exit(1);
}

const url = `${painel}/api/widget/${encodeURIComponent(token)}`;
/** Fórmula do KWGT que lê um campo do resumo. Todas usam o mesmo endereço: o KWGT baixa uma vez só. */
const campo = (nome: string) => `wg("${url}", json, .${nome})`;
const f = (nome: string) => `$${campo(nome)}$`;

// Cores: fundo escuro, texto claro (contraste alto), laranja do Inter só no rótulo.
const FUNDO = "#FF1C1C1E";
const TEXTO = "#FFFFFFFF";
const SUAVE = "#FFB0B0B5";
const DESTAQUE = "#FFFF7A00";
const ALERTA = "#FFFBB315";

type Item = Record<string, unknown>;
const texto = (titulo: string, expressao: string, tamanho: number, cor: string, posicao: Item): Item => ({
  internal_type: "TextModule",
  internal_title: titulo,
  text_expression: expressao,
  text_size: tamanho,
  paint_color: cor,
  ...posicao,
});

const preset = {
  preset_info: {
    version: 11,
    title: "Inter Finanças",
    description: "Saldo, limite por dia e próxima conta do painel pessoal",
    width: 720,
    height: 360,
    xscreens: 1,
    yscreens: 1,
    features: "",
  },
  preset_root: {
    internal_type: "RootLayerModule",
    internal_toggles: {},
    internal_events: [{ action: "KUSTOM_ACTION", kustom_action: "TEXT_UPDATE" }],
    viewgroup_items: [
      {
        internal_type: "OverlapLayerModule",
        internal_title: "Cartão",
        position_anchor: "CENTER",
        viewgroup_items: [
          {
            internal_type: "ShapeModule",
            internal_title: "Fundo",
            shape_type: "RECT",
            shape_width: 700,
            shape_height: 340,
            shape_corners: 40,
            paint_color: FUNDO,
            position_anchor: "CENTER",
          },
          texto("Rótulo", "Inter · saldo hoje", 22, DESTAQUE,
            { position_anchor: "TOPLEFT", position_padding_left: 36, position_padding_top: 28 }),
          texto("Atualizado", `banco ${f("sincronizadoTxt")}`, 18, SUAVE,
            { position_anchor: "TOPRIGHT", position_padding_right: 36, position_padding_top: 30 }),
          texto("Saldo", f("saldoTxt"), 60, TEXTO,
            { position_anchor: "TOPLEFT", position_padding_left: 36, position_padding_top: 62 }),
          texto("Previsto", `Fim do mês: ${f("previstoFimMesTxt")}`, 22, TEXTO,
            { position_anchor: "CENTERLEFT", position_padding_left: 36, position_padding_top: 70 }),
          texto("Limite por dia", `Por dia: ${f("limiteDiaTxt")}`, 22, TEXTO,
            { position_anchor: "CENTERRIGHT", position_padding_right: 36, position_padding_top: 70 }),
          texto("Próxima conta", `Conta: ${f("proximaContaTxt")}`, 19, SUAVE,
            { position_anchor: "BOTTOMLEFT", position_padding_left: 36, position_padding_bottom: 52 }),
          texto("Avisos",
            `$if(${campo("fixosAtrasados")} > 0, "⚠ " + ${campo("fixosAtrasados")} + " fixo(s) atrasado(s)", "✓ Fixos em dia")$`,
            19, ALERTA, { position_anchor: "BOTTOMLEFT", position_padding_left: 36, position_padding_bottom: 22 }),
        ],
      },
    ],
  },
};

/** ZIP mínimo com um arquivo (deflate), sem dependências. */
function zipUmArquivo(nome: string, conteudo: Buffer): Buffer {
  const dados = deflateRawSync(conteudo);
  const nomeB = Buffer.from(nome, "utf8");
  const crc = crc32(conteudo);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
  local.writeUInt16LE(8, 8); local.writeUInt32LE(0, 10); local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(dados.length, 18); local.writeUInt32LE(conteudo.length, 22);
  local.writeUInt16LE(nomeB.length, 26); local.writeUInt16LE(0, 28);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10); central.writeUInt32LE(0, 12);
  central.writeUInt32LE(crc, 16); central.writeUInt32LE(dados.length, 20); central.writeUInt32LE(conteudo.length, 24);
  central.writeUInt16LE(nomeB.length, 28); // extra, comentário, disco, atributos e offset = 0
  const inicioCentral = local.length + nomeB.length + dados.length;
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(1, 8); fim.writeUInt16LE(1, 10);
  fim.writeUInt32LE(central.length + nomeB.length, 12); fim.writeUInt32LE(inicioCentral, 16);
  return Buffer.concat([local, nomeB, dados, central, nomeB, fim]);
}

const destino = process.env.WIDGET_SAIDA || "widget/inter-financas.kwgt";
mkdirSync(destino.replace(/[\\/][^\\/]*$/, "") || ".", { recursive: true });
writeFileSync(destino, zipUmArquivo("preset.json", Buffer.from(JSON.stringify(preset, null, 2), "utf8")));

console.log(`\nWidget gerado: ${destino}`);
console.log("Passe o arquivo para o celular por cabo USB ou pelo seu Google Drive (não por chat: ele contém o token).");
console.log("No celular: KWGT → toque no widget vazio → ícone de importar (pasta) → escolha o arquivo.\n");
