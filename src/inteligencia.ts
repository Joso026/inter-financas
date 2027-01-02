// Alertas inteligentes: cobrança duplicada, assinatura nova, aumento de preço, gasto atípico e orçamento.
import { sql } from "./db.js";
import { normalizar } from "./categorizacao.js";
import { chaveDescricao } from "./analise.js";
import { alertarVarios, type NovoAlerta } from "./fixos.js";
import { chaveLugar } from "./texto.js";
import { decisoesAssinaturas } from "./guardar.js";
import { contaNosTotais, noDiaADia } from "./filtros.js";

/** Junta os alertas de uma verificação para gravar todos numa instrução só. */
function coletor() {
  const fila: NovoAlerta[] = [];
  const alertar = async (chave: string, tipo: string, titulo: string, valor: number, detalhes: Record<string, unknown>) => {
    fila.push({ chave, tipo, titulo, valor, detalhes });
    return 0;
  };
  return { alertar, gravar: () => alertarVarios(fila) };
}
import { diferencaDias, hojeISO, inicioMes, somarDias } from "./datas.js";

const DIAS_VERIFICACAO = 10;   // só olha lançamentos recentes, para não alertar sobre o passado
const ATIPICO_FATOR = 3;       // gasto 3× maior que o normal da categoria
const ATIPICO_MINIMO = 100;    // e de pelo menos R$ 100
const ATIPICO_AMOSTRAS = 8;    // precisa de histórico para comparar
const AUMENTO_MINIMO_PCT = 5;  // assinatura/conta que subiu mais de 5%

const CATEGORIAS_ASSINATURA_PLUGGY = ["video streaming", "music streaming", "digital services", "gaming", "services"];

interface Tx {
  id: string;
  conta_id: string;
  data: string;
  descricao: string;
  valor: number;
  categoria_id: number | null;
  categoria_nome: string | null;
  categoria_pluggy: string | null;
  recorrente_id: number | null;
  parcelas_total: number | null;
}

function mediana(nums: number[]): number {
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export async function verificarAlertasInteligentes(): Promise<number> {
  const hoje = hojeISO();
  const recente = somarDias(hoje, -DIAS_VERIFICACAO);
  const [historico, decisoes] = await Promise.all([sql<Tx[]>`
    select t.id, t.conta_id, t.data, t.descricao, t.valor, t.categoria_id, c.nome as categoria_nome,
           t.categoria_pluggy, t.recorrente_id, t.parcelas_total
    from transacoes t left join categorias c on c.id = t.categoria_id
    where t.valor < 0 and t.data >= ${somarDias(hoje, -400)} and ${contaNosTotais()}
    order by t.data`, decisoesAssinaturas()]);
  const recentes = historico.filter((t) => t.data >= recente);
  const { alertar, gravar } = coletor();
  const anteriores = (t: Tx) => historico.filter((h) => h.data < t.data);
  let n = 0;

  for (const t of recentes) {
    const valor = Math.abs(t.valor);
    const chave = chaveDescricao(t.descricao);

    // 1) Cobrança duplicada: mesma conta, mesmo valor, mesma descrição, até 2 dias de diferença.
    const desc = normalizar(t.descricao);
    const gemea = historico.find((h) => h.id !== t.id && h.id < t.id && h.conta_id === t.conta_id
      && Math.abs(h.valor) === valor && normalizar(h.descricao) === desc && Math.abs(diferencaDias(h.data, t.data)) <= 2);
    if (gemea && !t.parcelas_total) {
      n += await alertar(`dup:${gemea.id}:${t.id}`, "duplicado", `Possível cobrança duplicada: ${t.descricao}`, valor,
        { data: t.data, outra_data: gemea.data, transacao_id: t.id });
    }

    if (!chave || chave.length < 3) continue;
    const mesmos = anteriores(t).filter((h) => chaveDescricao(h.descricao) === chave);

    // 2) Assinatura nova: primeira vez que aparece numa categoria de assinatura.
    const ehAssinatura = t.categoria_nome === "Assinaturas"
      || (t.categoria_pluggy != null && CATEGORIAS_ASSINATURA_PLUGGY.includes(t.categoria_pluggy.toLowerCase()));
    if (ehAssinatura && mesmos.length === 0) {
      n += await alertar(`assin:${chave}`, "assinatura_nova", `Assinatura nova: ${t.descricao}`, valor,
        { data: t.data, transacao_id: t.id });
    }

    // Assinatura que a pessoa decidiu cancelar e foi cobrada depois disso.
    const decisao = decisoes.get(chaveLugar(t.descricao));
    if (decisao?.decisao === "cancelar" && t.data > decisao.decidido_em) {
      n += await alertar(`canc:${t.id}`, "assinatura_cancelada", `Cobrada de novo: ${t.descricao}`, valor,
        { data: t.data, decidido_em: decisao.decidido_em, transacao_id: t.id });
    }

    // 3) Aumento de preço: algo que se repete todo mês com valor estável e veio mais caro.
    //    Fixos cadastrados já têm o próprio alerta de valor, então ficam de fora.
    if (!t.recorrente_id && mesmos.length >= 3) {
      const ultimos = mesmos.slice(-6);
      const meses = new Set(ultimos.map((h) => h.data.slice(0, 7)));
      const valores = ultimos.map((h) => Math.abs(h.valor));
      const med = mediana(valores);
      const estavel = valores.every((v) => Math.abs(v - med) / med <= 0.02); // assinaturas cobram sempre o mesmo valor
      const aumento = ((valor - med) / med) * 100;
      if (meses.size === ultimos.length && estavel && aumento > AUMENTO_MINIMO_PCT && aumento < 100 && valor - med >= 1) {
        n += await alertar(`preco:${t.id}`, "aumento_preco", `${t.descricao} ficou mais caro`, valor,
          { data: t.data, anterior: Math.round(med * 100) / 100, variacao_pct: Math.round(aumento), transacao_id: t.id });
      }
    }

    // 4) Gasto atípico: muito acima do valor normal de um lançamento dessa categoria.
    if (t.categoria_id && !t.recorrente_id && valor >= ATIPICO_MINIMO) {
      const mesmaCat = anteriores(t).filter((h) => h.categoria_id === t.categoria_id).map((h) => Math.abs(h.valor));
      if (mesmaCat.length >= ATIPICO_AMOSTRAS) {
        const normal = mediana(mesmaCat);
        if (valor >= normal * ATIPICO_FATOR) {
          n += await alertar(`atip:${t.id}`, "gasto_atipico", `Gasto fora do comum em ${t.categoria_nome}: ${t.descricao}`, valor,
            { data: t.data, normal: Math.round(normal * 100) / 100, transacao_id: t.id });
        }
      }
    }
  }

  return n + (await gravar()) + (await verificarOrcamentos());
}

/** Situação dos orçamentos no mês: gasto, limite, projeção pelo ritmo e alertas de 80% e 100%. */
export async function situacaoOrcamentos(competencia = inicioMes(hojeISO())) {
  const proximo = inicioMes(competencia, 1);
  const linhas = await sql<{ categoria_id: number; nome: string; cor: string; icone: string | null; valor: number; ativo: boolean; gasto: number; media3: number }[]>`
    select o.categoria_id, c.nome, c.cor, c.icone, o.valor, o.ativo,
           coalesce((select -sum(t.valor) from transacoes t
                     where t.categoria_id = o.categoria_id and t.valor < 0 and ${noDiaADia()} and t.data >= ${competencia} and t.data < ${proximo}), 0) as gasto,
           coalesce((select -sum(t.valor) from transacoes t
                     where t.categoria_id = o.categoria_id and t.valor < 0 and ${noDiaADia()}
                       and t.data >= ${inicioMes(competencia, -3)} and t.data < ${competencia}), 0) / 3 as media3
    from orcamentos o join categorias c on c.id = o.categoria_id
    order by c.nome`;
  const hoje = hojeISO();
  const mesAtual = competencia === inicioMes(hoje);
  const diasMes = diferencaDias(proximo, competencia);
  const diaHoje = mesAtual ? diferencaDias(hoje, competencia) + 1 : diasMes;
  return linhas.map((l) => {
    const pct = (l.gasto / l.valor) * 100;
    const projecao = mesAtual && diaHoje > 3 ? (l.gasto / diaHoje) * diasMes : l.gasto; // ritmo só faz sentido depois de alguns dias
    return {
      ...l,
      gasto: Math.round(l.gasto * 100) / 100,
      media3: Math.round(l.media3 * 100) / 100,
      pct: Math.round(pct),
      restante: Math.round((l.valor - l.gasto) * 100) / 100,
      projecao: Math.round(projecao * 100) / 100,
      situacao: pct >= 100 ? "estourado" : pct >= 80 ? "atencao" : projecao > l.valor ? "ritmo" : "ok",
    };
  });
}

async function verificarOrcamentos(): Promise<number> {
  const comp = inicioMes(hojeISO());
  let n = 0;
  const { alertar, gravar } = coletor();
  for (const o of await situacaoOrcamentos(comp)) {
    if (!o.ativo) continue;
    const mes = comp.slice(0, 7);
    if (o.pct >= 100) {
      n += await alertar(`orc100:${o.categoria_id}:${mes}`, "orcamento", `Orçamento de ${o.nome} estourado`, o.gasto,
        { limite: o.valor, pct: o.pct, categoria_id: o.categoria_id });
    } else if (o.pct >= 80) {
      n += await alertar(`orc80:${o.categoria_id}:${mes}`, "orcamento", `Orçamento de ${o.nome} em ${o.pct}%`, o.gasto,
        { limite: o.valor, pct: o.pct, categoria_id: o.categoria_id });
    }
  }
  return n + (await gravar());
}
