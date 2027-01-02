// Endpoints da Fase 2: fixos (recorrentes), ocorrências do mês, sugestões e parcelas.
import { sql } from "./db.js";
import { api } from "./api.js";
import { candidatas, conciliar, gerarOcorrencias, ignorarOcorrencia, marcarPago, reabrirOcorrencia } from "./fixos.js";
import { parcelasFuturas, sugerirFixos } from "./analise.js";
import { hojeISO, inicioMes } from "./datas.js";
import { ErroHttp, dataISO, inteiro, numero, texto } from "./http.js";

function competenciaDe(v: string | null): string {
  if (!v) return inicioMes(hojeISO());
  if (!/^\d{4}-\d{2}$/.test(v)) throw new ErroHttp(400, "competencia deve ser AAAA-MM");
  return `${v}-01`;
}

// ───────────────────────── Mês ─────────────────────────

api.get("/api/fixos", async ({ url }) => {
  const competencia = competenciaDe(url.searchParams.get("competencia"));
  const hoje = hojeISO();
  const linhas = await sql<any[]>`
    select o.id, o.recorrente_id, o.competencia, o.vencimento, o.valor_previsto, o.valor_real, o.status, o.manual,
           o.transacao_id, r.nome, r.tipo, r.padrao_descricao, r.tolerancia_pct,
           c.nome as categoria_nome, c.cor as categoria_cor, c.icone as categoria_icone,
           t.descricao as transacao_descricao, t.data as transacao_data
    from ocorrencias o
    join recorrentes r on r.id = o.recorrente_id
    left join categorias c on c.id = r.categoria_id
    left join transacoes t on t.id = o.transacao_id
    where o.competencia = ${competencia}
    order by r.tipo desc, o.vencimento, r.nome`;

  const ocorrencias = linhas.map((o) => ({
    ...o,
    situacao: o.status !== "pendente" ? o.status : o.vencimento < hoje ? "atrasado" : "a_vencer",
  }));

  const soma = (f: (o: any) => boolean, campo: "valor_previsto" | "valor_real") =>
    Math.round(ocorrencias.filter(f).reduce((s, o) => s + Number(o[campo] ?? 0), 0) * 100) / 100;
  const valido = (o: any) => o.status !== "ignorado";

  const { porMes } = await parcelasFuturas();
  const parcelas = porMes.find((p) => p.competencia === competencia)?.total ?? 0;

  return {
    competencia,
    ocorrencias,
    resumo: {
      ganhosPrevistos: soma((o) => o.tipo === "ganho" && valido(o), "valor_previsto"),
      ganhosRecebidos: soma((o) => o.tipo === "ganho" && o.status === "pago", "valor_real"),
      gastosPrevistos: soma((o) => o.tipo === "gasto" && valido(o), "valor_previsto"),
      gastosPagos: soma((o) => o.tipo === "gasto" && o.status === "pago", "valor_real"),
      gastosPendentes: soma((o) => o.tipo === "gasto" && o.status === "pendente", "valor_previsto"),
      qtdPendentes: ocorrencias.filter((o) => o.status === "pendente").length,
      qtdAtrasados: ocorrencias.filter((o) => o.situacao === "atrasado").length,
      parcelasCartao: parcelas,
    },
  };
});

api.post("/api/fixos/conciliar", () => conciliar());

// ───────────────────────── Cadastro ─────────────────────────

api.get("/api/recorrentes", () => sql`
  select r.*, c.nome as categoria_nome, c.cor as categoria_cor, c.icone as categoria_icone, coalesce(ct.apelido, ct.nome) as conta_nome,
         (select count(*)::int from ocorrencias o where o.recorrente_id = r.id and o.status = 'pago') as pagos
  from recorrentes r
  left join categorias c on c.id = r.categoria_id
  left join contas ct on ct.id = r.conta_id
  order by r.ativo desc, r.tipo desc, r.nome`);

function dadosRecorrente(b: any) {
  const tipo = texto(b.tipo, "tipo")!;
  if (!["gasto", "ganho"].includes(tipo)) throw new ErroHttp(400, "Tipo deve ser gasto ou ganho");
  const frequencia = texto(b.frequencia, "frequencia", { obrigatorio: false }) ?? "mensal";
  if (!["mensal", "anual"].includes(frequencia)) throw new ErroHttp(400, "Frequência deve ser mensal ou anual");
  const valor = numero(b.valor_previsto, "valor_previsto", true)!;
  if (valor <= 0) throw new ErroHttp(400, "O valor previsto deve ser maior que zero");
  const dia = inteiro(b.dia, "dia", true)!;
  if (dia < 1 || dia > 31) throw new ErroHttp(400, "Dia deve estar entre 1 e 31");
  const mes = inteiro(b.mes, "mes");
  if (frequencia === "anual" && (mes == null || mes < 1 || mes > 12)) throw new ErroHttp(400, "Informe o mês (1 a 12) para fixos anuais");
  const tolerancia = inteiro(b.tolerancia_pct, "tolerancia_pct") ?? 15;
  if (tolerancia < 0 || tolerancia > 100) throw new ErroHttp(400, "Tolerância deve estar entre 0 e 100%");
  const inicio = dataISO(b.inicio, "inicio") ?? inicioMes(hojeISO());
  const fim = dataISO(b.fim, "fim");
  if (fim && fim < inicio) throw new ErroHttp(400, "O fim não pode ser antes do início");
  return {
    tipo,
    nome: texto(b.nome, "nome", { max: 80 })!,
    valor_previsto: valor,
    frequencia,
    dia,
    mes: frequencia === "anual" ? mes : null,
    categoria_id: inteiro(b.categoria_id, "categoria_id"),
    padrao_descricao: texto(b.padrao_descricao, "padrao_descricao", { obrigatorio: false, max: 120 }),
    tolerancia_pct: tolerancia,
    conta_id: texto(b.conta_id, "conta_id", { obrigatorio: false }),
    inicio,
    fim,
    ativo: b.ativo === undefined ? true : Boolean(b.ativo),
    observacao: texto(b.observacao, "observacao", { obrigatorio: false, max: 300 }),
  };
}

api.post("/api/recorrentes", async ({ corpo }) => {
  const d = dadosRecorrente(await corpo());
  const [r] = await sql`insert into recorrentes ${sql(d)} returning *`;
  await gerarOcorrencias(r.id);
  const conc = await conciliar();
  return { ...r, conciliadas: conc.conciliadas };
});

api.put("/api/recorrentes/:id", async ({ params, corpo }) => {
  const d = dadosRecorrente(await corpo());
  const [r] = await sql`update recorrentes set ${sql(d)} where id = ${Number(params.id)} returning *`;
  if (!r) throw new ErroHttp(404, "Fixo não encontrado");
  await gerarOcorrencias(r.id);
  const conc = await conciliar();
  return { ...r, conciliadas: conc.conciliadas };
});

api.delete("/api/recorrentes/:id", async ({ params }) => {
  const r = await sql`delete from recorrentes where id = ${Number(params.id)}`;
  if (!r.count) throw new ErroHttp(404, "Fixo não encontrado");
  return { ok: true };
});

// ───────────────────────── Ocorrências ─────────────────────────

api.get("/api/ocorrencias/:id/candidatas", ({ params }) => candidatas(Number(params.id)));

api.post("/api/ocorrencias/:id/pagar", async ({ params, corpo }) => {
  const b = await corpo();
  await marcarPago(Number(params.id), texto(b.transacao_id, "transacao_id", { obrigatorio: false }), true);
  return { ok: true };
});

api.post("/api/ocorrencias/:id/ignorar", async ({ params }) => {
  await ignorarOcorrencia(Number(params.id));
  return { ok: true };
});

api.post("/api/ocorrencias/:id/reabrir", async ({ params }) => {
  await reabrirOcorrencia(Number(params.id));
  await conciliar();
  return { ok: true };
});

// ───────────────────────── Sugestões e parcelas ─────────────────────────

api.get("/api/sugestoes-fixos", () => sugerirFixos());

api.post("/api/sugestoes-fixos/ignorar", async ({ corpo }) => {
  const chave = texto((await corpo()).chave, "chave", { max: 200 })!;
  await sql`insert into sugestoes_ignoradas (chave) values (${chave}) on conflict do nothing`;
  return { ok: true };
});

api.get("/api/parcelas", () => parcelasFuturas());
