// Endpoints /api/*. Todos leem/escrevem no Supabase; só /api/sincronizar fala com a Pluggy.
import { sql } from "./db.js";
import { hojeISO, inicioMes } from "./datas.js";
import { config } from "./config.js";
import { PluggyClient } from "./pluggy.js";
import { sincronizar } from "./sync.js";
import { recategorizar, regraCasa, Categorizador } from "./categorizacao.js";
import { categoriaConta, contaNosTotais, noDiaADia } from "./filtros.js";
import { ErroHttp, Roteador, dataISO, inteiro, numero, texto, type Contexto } from "./http.js";

export const pluggy = new PluggyClient(config.clientId, config.clientSecret);
export const api = new Roteador();

const MODOS = ["contem", "comeca", "regex"];
const TIPOS_CAT = ["gasto", "ganho", "ambos"];

// ───────────────────────── Filtros do extrato ─────────────────────────

function filtrosTransacoes(p: URLSearchParams) {
  const conta = p.get("conta");
  const de = dataISO(p.get("de"), "de");
  const ate = dataISO(p.get("ate"), "ate");
  const q = p.get("q")?.trim();
  const categoria = p.get("categoria");
  const tipo = p.get("tipo"); // entrada | saida
  const classe = p.get("classe"); // fixos | nao_fixos | parcelados | manual
  const min = numero(p.get("min"), "min");
  const max = numero(p.get("max"), "max");
  const like = q ? `%${q.replace(/[\\%_]/g, (c) => "\\" + c)}%` : null;

  return sql`
    ${conta === "dia_a_dia" ? sql`and ${noDiaADia()}` : conta ? sql`and t.conta_id = ${conta}` : sql``}
    ${de ? sql`and t.data >= ${de}` : sql``}
    ${ate ? sql`and t.data <= ${ate}` : sql``}
    ${like ? sql`and t.descricao ilike ${like}` : sql``}
    ${categoria === "sem" ? sql`and t.categoria_id is null` : categoria ? sql`and t.categoria_id = ${Number(categoria)}` : sql``}
    ${tipo === "entrada" ? sql`and t.valor > 0` : tipo === "saida" ? sql`and t.valor < 0` : sql``}
    ${classe === "fixos" ? sql`and t.recorrente_id is not null`
      : classe === "nao_fixos" ? sql`and t.recorrente_id is null`
      : classe === "parcelados" ? sql`and t.parcelas_total > 1`
      : classe === "totais"
        // Mesma regra dos totais do painel. O `c` de dentro é a categoria (o de fora é a conta).
        ? sql`and exists (select 1 from (select 1) um left join categorias c on c.id = t.categoria_id where ${categoriaConta()})`
      : classe === "manual" ? sql`and t.categoria_manual` : sql``}
    ${min != null ? sql`and abs(t.valor) >= ${min}` : sql``}
    ${max != null ? sql`and abs(t.valor) <= ${max}` : sql``}`;
}

async function listarTransacoes(p: URLSearchParams, limite: number, offset: number) {
  const filtros = filtrosTransacoes(p);
  const itens = await sql`
    select t.id, t.conta_id, coalesce(c.apelido, c.nome) as conta_nome, c.tipo as conta_tipo, t.data, t.descricao, t.valor, t.tipo,
           t.status, t.categoria_id, t.categoria_manual, t.categoria_pluggy, t.parcela_atual, t.parcelas_total,
           cat.nome as categoria_nome, cat.cor as categoria_cor, cat.icone as categoria_icone
    from transacoes t
    join contas c on c.id = t.conta_id
    left join categorias cat on cat.id = t.categoria_id
    where true ${filtros}
    order by t.data desc, t.criado_em desc, t.id
    limit ${limite} offset ${offset}`;
  return itens;
}

// ───────────────────────── Resumo e alertas ─────────────────────────

api.get("/api/resumo", async ({ url }) => {
  // ?competencia=AAAA-MM escolhe o mês (padrão: mês atual). Saldos das contas são sempre os de hoje.
  const v = url.searchParams.get("competencia");
  if (v && !/^\d{4}-\d{2}$/.test(v)) throw new ErroHttp(400, "competencia deve ser AAAA-MM");
  const mesAtual = inicioMes(hojeISO());
  const comp = v ? `${v}-01` : mesAtual;
  const prox = inicioMes(comp, 1);

  const [contas, [mes], categoriasMes, [sync], [saldoFim]] = await Promise.all([
    sql`
      select id, coalesce(apelido, nome) as nome, numero, tipo, subtipo, papel, origem, extrato_ate, saldo, moeda, limite, limite_disponivel, atualizado_em
      from contas order by tipo, nome`,
    sql`
      select coalesce(sum(t.valor) filter (where t.valor > 0), 0) as entradas,
             coalesce(-sum(t.valor) filter (where t.valor < 0), 0) as saidas
      from transacoes t left join categorias c on c.id = t.categoria_id
      where t.data >= ${comp} and t.data < ${prox} and ${contaNosTotais()}`,
    sql`
      select c.id, coalesce(c.nome, 'Sem categoria') as nome, coalesce(c.cor, '#bdbdbd') as cor, c.icone,
             -sum(t.valor) as total
      from transacoes t left join categorias c on c.id = t.categoria_id
      where t.data >= ${comp} and t.data < ${prox} and t.valor < 0 and ${contaNosTotais()}
      group by c.id order by total desc limit 8`,
    sql`select inicio, fim, novas, erro from sincronizacoes order by id desc limit 1`,
    // Saldo das contas correntes no fim do mês escolhido = saldo de hoje − movimentos posteriores.
    sql<{ saldo: number }[]>`
      select (select coalesce(sum(saldo), 0) from contas where tipo = 'BANK' and papel = 'dia_a_dia')
           - (select coalesce(sum(t.valor), 0) from transacoes t join contas c on c.id = t.conta_id
              where c.tipo = 'BANK' and c.papel = 'dia_a_dia' and t.data >= ${prox}) as saldo`,
  ]);
  return {
    competencia: comp,
    mesAtual: comp === mesAtual,
    futuro: comp > mesAtual,
    contas, mes, categoriasMes,
    saldoFimMes: comp < mesAtual ? Math.round(saldoFim.saldo * 100) / 100 : null,
    ultimaSincronizacao: sync ?? null,
  };
});

async function estadoAlertas() {
  const alertas = await sql`
    select a.id, a.tipo, a.transacao_id, a.titulo, a.valor, a.detalhes, a.lido, a.criado_em
    from alertas a order by a.criado_em desc, a.id desc limit 100`;
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from alertas where not lido`;
  const [sync] = await sql`select inicio, fim, erro, avisos from sincronizacoes order by id desc limit 1`;
  return { naoLidos: n, alertas, ultimaSincronizacao: sync ?? null, intervaloMinutos: config.intervaloMinutos };
}

api.get("/api/alertas", estadoAlertas);
api.post("/api/alertas/lidos", async () => {
  await sql`update alertas set lido = true where not lido`;
  return estadoAlertas();
});

api.post("/api/sincronizar", async () => {
  const r = await sincronizar(pluggy, config.itemIds);
  const { alertas: alertasNovos, ...resto } = r;
  return { ...resto, alertasNovos, ...(await estadoAlertas()) };
});

// ───────────────────────── Transações ─────────────────────────

api.get("/api/transacoes", async ({ url }) => {
  const p = url.searchParams;
  const limite = Math.min(500, Math.max(1, Number(p.get("limite")) || 100));
  const offset = Math.max(0, Number(p.get("offset")) || 0);
  const filtros = filtrosTransacoes(p);
  const [totais] = await sql`
    select count(*)::int as total,
           coalesce(sum(t.valor) filter (where t.valor > 0 and ${categoriaConta()}), 0) as entradas,
           coalesce(-sum(t.valor) filter (where t.valor < 0 and ${categoriaConta()}), 0) as saidas
    from transacoes t left join categorias c on c.id = t.categoria_id
    where true ${filtros}`;
  return { ...totais, itens: await listarTransacoes(p, limite, offset) };
});

api.get("/api/transacoes.csv", async ({ url, res }) => {
  const itens = await listarTransacoes(url.searchParams, 50000, 0);
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const linhas = [
    ["Data", "Conta", "Descrição", "Categoria", "Valor", "Parcela"].join(";"),
    ...itens.map((t) =>
      [
        t.data.split("-").reverse().join("/"),
        t.conta_nome,
        t.descricao,
        t.categoria_nome ?? "Sem categoria",
        Number(t.valor).toFixed(2).replace(".", ","),
        t.parcelas_total ? `${t.parcela_atual}/${t.parcelas_total}` : "",
      ].map(esc).join(";"),
    ),
  ];
  res.writeHead(200, {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="extrato-${new Date().toISOString().slice(0, 10)}.csv"`,
  });
  res.end("﻿" + linhas.join("\r\n")); // BOM para o Excel reconhecer UTF-8
  return undefined;
});

api.patch("/api/transacoes/:id", async ({ params, corpo }) => {
  const b = await corpo();
  if (!("categoria_id" in b)) throw new ErroHttp(400, "Informe categoria_id (ou null para voltar ao automático)");
  const categoriaId = inteiro(b.categoria_id, "categoria_id");
  const [t] = await sql`select id, descricao, conta_id, valor, categoria_pluggy from transacoes where id = ${params.id}`;
  if (!t) throw new ErroHttp(404, "Transação não encontrada");

  if (categoriaId == null) {
    const auto = (await Categorizador.carregar()).categoria(t as any);
    await sql`update transacoes set categoria_id = ${auto}, categoria_manual = false, atualizado_em = now() where id = ${params.id}`;
  } else {
    await sql`update transacoes set categoria_id = ${categoriaId}, categoria_manual = true, atualizado_em = now() where id = ${params.id}`;
  }
  const [atual] = await sql`
    select t.id, t.categoria_id, t.categoria_manual, c.nome as categoria_nome, c.cor as categoria_cor, c.icone as categoria_icone
    from transacoes t left join categorias c on c.id = t.categoria_id where t.id = ${params.id}`;
  return atual;
});

// ───────────────────────── Categorias ─────────────────────────

api.get("/api/categorias", () => sql`
  select c.id, c.nome, c.tipo, c.cor, c.icone, c.ignorar_em_totais, c.sistema, c.categorias_pluggy,
         (select count(*)::int from transacoes t where t.categoria_id = c.id) as qtd
  from categorias c order by c.nome`);

function dadosCategoria(b: any) {
  const tipo = texto(b.tipo, "tipo")!;
  if (!TIPOS_CAT.includes(tipo)) throw new ErroHttp(400, "Tipo deve ser gasto, ganho ou ambos");
  const cor = texto(b.cor, "cor", { obrigatorio: false, max: 9 }) ?? "#8a8a8a";
  if (!/^#[0-9a-fA-F]{6}$/.test(cor)) throw new ErroHttp(400, "Cor inválida");
  return {
    nome: texto(b.nome, "nome", { max: 60 })!,
    tipo,
    cor,
    icone: texto(b.icone, "icone", { obrigatorio: false, max: 8 }),
    ignorar_em_totais: Boolean(b.ignorar_em_totais),
  };
}

function nomeDuplicado(e: unknown): never {
  if ((e as { code?: string }).code === "23505") throw new ErroHttp(409, "Já existe uma categoria com esse nome");
  throw e;
}

api.post("/api/categorias", async ({ corpo }) => {
  const d = dadosCategoria(await corpo());
  const [c] = await sql`insert into categorias ${sql(d)} returning *`.catch(nomeDuplicado);
  return c;
});

api.put("/api/categorias/:id", async ({ params, corpo }) => {
  const d = dadosCategoria(await corpo());
  const [c] = await sql`update categorias set ${sql(d)} where id = ${Number(params.id)} returning *`.catch(nomeDuplicado);
  if (!c) throw new ErroHttp(404, "Categoria não encontrada");
  return c;
});

api.delete("/api/categorias/:id", async ({ params }) => {
  const id = Number(params.id);
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from regras where categoria_id = ${id}`;
  const r = await sql`delete from categorias where id = ${id}`;
  if (!r.count) throw new ErroHttp(404, "Categoria não encontrada");
  await sql`update transacoes set categoria_manual = false where categoria_id is null and categoria_manual`;
  const recategorizadas = await recategorizar();
  return { ok: true, regrasRemovidas: n, recategorizadas };
});

/** Categorias que a Pluggy enviou, com a categoria local para onde cada uma está mapeada. */
api.get("/api/categorias-pluggy", () => sql`
  select t.categoria_pluggy as nome, count(*)::int as qtd,
         (select c.id from categorias c where lower(t.categoria_pluggy) = any(c.categorias_pluggy) limit 1) as categoria_id
  from transacoes t where t.categoria_pluggy is not null
  group by t.categoria_pluggy order by qtd desc`);

api.post("/api/categorias-pluggy/mapear", async ({ corpo }) => {
  const b = await corpo();
  const nome = texto(b.categoria_pluggy, "categoria_pluggy")!.toLowerCase();
  const categoriaId = inteiro(b.categoria_id, "categoria_id");
  await sql.begin(async (tx) => {
    await tx`update categorias set categorias_pluggy = array_remove(categorias_pluggy, ${nome})`;
    if (categoriaId != null) {
      await tx`update categorias set categorias_pluggy = array_append(categorias_pluggy, ${nome}) where id = ${categoriaId}`;
    }
  });
  return { recategorizadas: await recategorizar() };
});

api.post("/api/recategorizar", async () => ({ recategorizadas: await recategorizar() }));

// ───────────────────────── Regras ─────────────────────────

api.get("/api/regras", () => sql`
  select r.*, c.nome as categoria_nome, c.cor as categoria_cor, c.icone as categoria_icone, coalesce(ct.apelido, ct.nome) as conta_nome
  from regras r join categorias c on c.id = r.categoria_id left join contas ct on ct.id = r.conta_id
  order by r.prioridade, r.id`);

function dadosRegra(b: any) {
  const modo = texto(b.modo, "modo", { obrigatorio: false }) ?? "contem";
  if (!MODOS.includes(modo)) throw new ErroHttp(400, "Modo deve ser contem, comeca ou regex");
  const padrao = texto(b.padrao, "padrao", { max: 200 })!;
  if (modo === "regex") {
    try {
      new RegExp(padrao, "i");
    } catch {
      throw new ErroHttp(400, "Expressão regular inválida");
    }
  }
  return {
    padrao,
    modo: modo as "contem" | "comeca" | "regex",
    conta_id: texto(b.conta_id, "conta_id", { obrigatorio: false }),
    valor_min: numero(b.valor_min, "valor_min"),
    valor_max: numero(b.valor_max, "valor_max"),
    categoria_id: inteiro(b.categoria_id, "categoria_id", true)!,
    prioridade: inteiro(b.prioridade, "prioridade") ?? 100,
    ativo: b.ativo === undefined ? true : Boolean(b.ativo),
  };
}

api.post("/api/regras/testar", async ({ corpo }) => {
  const b = await corpo();
  const r = { ...dadosRegra({ ...b, categoria_id: b.categoria_id ?? 0 }) };
  const lista = await sql<any[]>`
    select t.id, t.data, t.descricao, t.valor, t.conta_id, t.categoria_pluggy, t.categoria_manual, c.nome as categoria_nome
    from transacoes t left join categorias c on c.id = t.categoria_id order by t.data desc`;
  const casam = lista.filter((t) => regraCasa(r, t));
  return {
    total: casam.length,
    manuais: casam.filter((t) => t.categoria_manual).length,
    exemplos: casam.slice(0, 15),
  };
});

api.post("/api/regras", async ({ corpo }) => {
  const b = await corpo();
  const [r] = await sql`insert into regras ${sql(dadosRegra(b))} returning *`;
  const recategorizadas = b.aplicar ? await recategorizar(r.id) : 0;
  return { ...r, recategorizadas };
});

api.put("/api/regras/:id", async ({ params, corpo }) => {
  const b = await corpo();
  const [r] = await sql`update regras set ${sql(dadosRegra(b))} where id = ${Number(params.id)} returning *`;
  if (!r) throw new ErroHttp(404, "Regra não encontrada");
  const recategorizadas = b.aplicar ? await recategorizar(r.id) : 0;
  return { ...r, recategorizadas };
});

api.delete("/api/regras/:id", async ({ params }) => {
  const r = await sql`delete from regras where id = ${Number(params.id)}`;
  if (!r.count) throw new ErroHttp(404, "Regra não encontrada");
  return { ok: true };
});

api.post("/api/regras/:id/aplicar", async ({ params }) => ({ recategorizadas: await recategorizar(Number(params.id)) }));

export type { Contexto };
