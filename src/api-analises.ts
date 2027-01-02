// Endpoints da Fase 3: projeção, evolução mensal e comparação por categoria.
import { sql } from "./db.js";
import { api } from "./api.js";
import { projetar } from "./projecao.js";
import { categoriaConta, contaNosTotais } from "./filtros.js";
import { hojeISO, inicioMes } from "./datas.js";
import { ErroHttp } from "./http.js";

api.get("/api/projecao", ({ url }) =>
  projetar({
    meses: Number(url.searchParams.get("meses")) || 12,
    ganhosVariaveis: url.searchParams.get("ganhosVariaveis") !== "0", // padrão: conta as entradas variáveis médias
  }));

/** Sem ?conta: totais do dia a dia. Com ?conta=<id>: só aquela conta, qualquer que seja o papel dela. */
const filtroConta = (url: URL) => {
  const conta = url.searchParams.get("conta");
  return conta ? sql`(t.conta_id = ${conta} and ${categoriaConta()})` : contaNosTotais();
};

/** Entradas, saídas e resultado por mês (sem as categorias "fora dos totais"). */
api.get("/api/analises/evolucao", async ({ url }) => {
  const meses = Math.min(36, Math.max(3, Number(url.searchParams.get("meses")) || 12));
  const mesAtual = inicioMes(hojeISO());
  const de = inicioMes(mesAtual, -(meses - 1));
  const linhas = await sql<{ competencia: string; entradas: number; saidas: number }[]>`
    select to_char(m.mes, 'YYYY-MM-DD') as competencia,
           coalesce(sum(t.valor) filter (where t.valor > 0), 0) as entradas,
           coalesce(-sum(t.valor) filter (where t.valor < 0), 0) as saidas
    from generate_series(${de}::date, ${mesAtual}::date, interval '1 month') as m(mes)
    left join (
      select t.data, t.valor from transacoes t left join categorias c on c.id = t.categoria_id
      where t.data >= ${de} and ${filtroConta(url)}
    ) t on date_trunc('month', t.data) = m.mes
    group by m.mes order by m.mes`;
  return linhas.map((l) => {
    const resultado = Math.round((l.entradas - l.saidas) * 100) / 100;
    return {
      ...l,
      resultado,
      taxaPoupanca: l.entradas > 0 ? Math.round((resultado / l.entradas) * 1000) / 10 : null,
      parcial: l.competencia === mesAtual,
    };
  });
});

/** Gasto por categoria no mês, comparado com o mês anterior e com a média dos 3 meses anteriores. */
api.get("/api/analises/categorias", async ({ url }) => {
  const v = url.searchParams.get("competencia");
  if (v && !/^\d{4}-\d{2}$/.test(v)) throw new ErroHttp(400, "competencia deve ser AAAA-MM");
  const comp = v ? `${v}-01` : inicioMes(hojeISO());
  const anterior = inicioMes(comp, -1);
  const de3 = inicioMes(comp, -3);
  const proximo = inicioMes(comp, 1);
  const linhas = await sql<{ id: number | null; nome: string; cor: string; icone: string | null; atual: number; anterior: number; media3: number; qtd: number }[]>`
    select c.id, coalesce(c.nome, 'Sem categoria') as nome, coalesce(c.cor, '#bdbdbd') as cor, c.icone,
           coalesce(-sum(t.valor) filter (where t.data >= ${comp} and t.data < ${proximo}), 0) as atual,
           coalesce(-sum(t.valor) filter (where t.data >= ${anterior} and t.data < ${comp}), 0) as anterior,
           coalesce(-sum(t.valor) filter (where t.data >= ${de3} and t.data < ${comp}), 0) / 3 as media3,
           (count(*) filter (where t.data >= ${comp} and t.data < ${proximo}))::int as qtd
    from transacoes t left join categorias c on c.id = t.categoria_id
    where t.valor < 0 and t.data >= ${de3} and t.data < ${proximo} and ${filtroConta(url)}
    group by c.id, c.nome, c.cor, c.icone
    having coalesce(-sum(t.valor) filter (where t.data >= ${de3}), 0) > 0
    order by atual desc, media3 desc`;
  const arred = (x: number) => Math.round(x * 100) / 100;
  const categorias = linhas.map((l) => ({
    ...l,
    atual: arred(l.atual),
    anterior: arred(l.anterior),
    media3: arred(l.media3),
    variacaoMedia: l.media3 > 0 ? Math.round(((l.atual - l.media3) / l.media3) * 1000) / 10 : null,
  }));
  const soma = (k: "atual" | "anterior" | "media3") => arred(categorias.reduce((s, c) => s + c[k], 0));
  return {
    competencia: comp,
    parcial: comp === inicioMes(hojeISO()),
    totais: { atual: soma("atual"), anterior: soma("anterior"), media3: soma("media3") },
    categorias,
  };
});
