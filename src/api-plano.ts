// Endpoints da Fase 4: diagnóstico, orçamentos, metas e fechamentos.
import { sql } from "./db.js";
import { api } from "./api.js";
import { situacaoOrcamentos } from "./inteligencia.js";
import { contaNosTotais } from "./filtros.js";
import { diagnostico, fecharMes, gastoMensalMedio, situacaoMetas } from "./diagnostico.js";
import { hojeISO, inicioMes } from "./datas.js";
import { ErroHttp, dataISO, numero, texto } from "./http.js";

function competencia(v: string | null): string {
  if (!v) return inicioMes(hojeISO());
  if (!/^\d{4}-\d{2}$/.test(v)) throw new ErroHttp(400, "competencia deve ser AAAA-MM");
  return `${v}-01`;
}

api.get("/api/plano/diagnostico", () => diagnostico());

// ───────────────────────── Orçamentos ─────────────────────────

api.get("/api/orcamentos", async ({ url }) => {
  const comp = competencia(url.searchParams.get("competencia"));
  const orcamentos = await situacaoOrcamentos(comp);
  // Sugestões: categorias de gasto relevantes que ainda não têm orçamento, com a média como ponto de partida.
  const sugestoes = await sql<{ id: number; nome: string; icone: string | null; cor: string; media3: number }[]>`
    select c.id, c.nome, c.icone, c.cor,
           coalesce(-sum(t.valor), 0) / 3 as media3
    from categorias c join transacoes t on t.categoria_id = c.id
    where t.valor < 0 and t.data >= ${inicioMes(comp, -3)} and t.data < ${comp}
      and ${contaNosTotais()} and c.tipo <> 'ganho'
      and not exists (select 1 from orcamentos o where o.categoria_id = c.id)
    group by c.id having coalesce(-sum(t.valor), 0) / 3 >= 30
    order by media3 desc limit 8`;
  return {
    competencia: comp,
    orcamentos,
    sugestoes: sugestoes.map((s) => ({ ...s, media3: Math.round(s.media3 * 100) / 100, sugerido: Math.ceil(s.media3 / 10) * 10 })),
  };
});

api.put("/api/orcamentos/:categoria", async ({ params, corpo }) => {
  const b = await corpo();
  const valor = numero(b.valor, "valor", true)!;
  if (valor <= 0) throw new ErroHttp(400, "O limite deve ser maior que zero");
  const categoriaId = Number(params.categoria);
  const [c] = await sql`select id from categorias where id = ${categoriaId}`;
  if (!c) throw new ErroHttp(404, "Categoria não encontrada");
  const ativo = b.ativo === undefined ? true : Boolean(b.ativo);
  await sql`
    insert into orcamentos (categoria_id, valor, ativo) values (${categoriaId}, ${valor}, ${ativo})
    on conflict (categoria_id) do update set valor = excluded.valor, ativo = excluded.ativo`;
  return { ok: true };
});

api.delete("/api/orcamentos/:categoria", async ({ params }) => {
  await sql`delete from orcamentos where categoria_id = ${Number(params.categoria)}`;
  return { ok: true };
});

// ───────────────────────── Metas ─────────────────────────

api.get("/api/metas", async () => {
  const gasto = await gastoMensalMedio();
  return { metas: await situacaoMetas(), gastoMensalMedio: gasto, reservaSugerida: Math.ceil((gasto * 6) / 100) * 100 };
});

function dadosMeta(b: any) {
  const valor = numero(b.valor_alvo, "valor_alvo", true)!;
  if (valor <= 0) throw new ErroHttp(400, "O valor da meta deve ser maior que zero");
  const tipo = b.tipo === "reserva" ? "reserva" : "outra";
  return {
    nome: texto(b.nome, "nome", { max: 80 })!,
    valor_alvo: valor,
    prazo: dataISO(b.prazo, "prazo"),
    tipo,
    ativo: b.ativo === undefined ? true : Boolean(b.ativo),
    observacao: texto(b.observacao, "observacao", { obrigatorio: false, max: 300 }),
  };
}

api.post("/api/metas", async ({ corpo }) => {
  const b = await corpo();
  const [m] = await sql`insert into metas ${sql(dadosMeta(b))} returning *`;
  const inicial = numero(b.valor_inicial, "valor_inicial");
  if (inicial) await sql`insert into metas_aportes (meta_id, valor, observacao) values (${m.id}, ${inicial}, 'Valor inicial')`;
  return m;
});

api.put("/api/metas/:id", async ({ params, corpo }) => {
  const [m] = await sql`update metas set ${sql(dadosMeta(await corpo()))} where id = ${Number(params.id)} returning *`;
  if (!m) throw new ErroHttp(404, "Meta não encontrada");
  return m;
});

api.delete("/api/metas/:id", async ({ params }) => {
  const r = await sql`delete from metas where id = ${Number(params.id)}`;
  if (!r.count) throw new ErroHttp(404, "Meta não encontrada");
  return { ok: true };
});

api.get("/api/metas/:id/aportes", ({ params }) => sql`
  select id, data, valor, observacao from metas_aportes where meta_id = ${Number(params.id)} order by data desc, id desc`);

api.post("/api/metas/:id/aportes", async ({ params, corpo }) => {
  const b = await corpo();
  const valor = numero(b.valor, "valor", true)!;
  if (valor === 0) throw new ErroHttp(400, "Informe um valor diferente de zero");
  const [m] = await sql`select id from metas where id = ${Number(params.id)}`;
  if (!m) throw new ErroHttp(404, "Meta não encontrada");
  const [a] = await sql`
    insert into metas_aportes (meta_id, data, valor, observacao)
    values (${m.id}, ${dataISO(b.data, "data") ?? hojeISO()}, ${valor}, ${texto(b.observacao, "observacao", { obrigatorio: false, max: 200 })})
    returning *`;
  return a;
});

api.delete("/api/aportes/:id", async ({ params }) => {
  await sql`delete from metas_aportes where id = ${Number(params.id)}`;
  return { ok: true };
});

// ───────────────────────── Fechamentos ─────────────────────────

api.get("/api/fechamentos", () => sql`
  select competencia, gerado_em, dados from fechamentos order by competencia desc limit 24`);

api.post("/api/fechamentos", async ({ corpo }) => {
  const b = await corpo();
  const comp = competencia(texto(b.competencia, "competencia", { obrigatorio: false }));
  if (comp >= inicioMes(hojeISO())) throw new ErroHttp(400, "Só é possível fechar meses que já terminaram");
  return fecharMes(comp);
});


