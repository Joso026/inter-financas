// Endpoints das dívidas: cadastro manual e comparação dos planos de quitação.
import { sql } from "./db.js";
import { api } from "./api.js";
import { parcelaNaoCobreJuros, simularQuitacao, type Divida, type Plano } from "./calculo-dividas.js";
import { hojeISO, inicioMes } from "./datas.js";
import { ErroHttp, inteiro, numero, texto } from "./http.js";

const arred = (v: number) => Math.round(v * 100) / 100;

api.get("/api/dividas", async ({ url }) => {
  const extra = numero(url.searchParams.get("extra"), "extra") ?? 0;
  if (extra < 0 || extra > 1_000_000) throw new ErroHttp(400, "O valor extra deve ser zero ou maior");
  const dividas = await sql<(Divida & { atrasada: boolean; recorrente_id: number | null; observacao: string | null; fixo_nome: string | null })[]>`
    select d.*, r.nome as fixo_nome from dividas d left join recorrentes r on r.id = d.recorrente_id and r.ativo
    order by d.saldo = 0, d.atrasada desc, d.juros_mes desc nulls last, d.id`;
  const abertas = dividas.filter((d) => d.saldo > 0);
  const mes = inicioMes(hojeISO());
  // Primeiro pagamento no mês que vem: pagamento 1 = mês atual + 1.
  const comDatas = (p: Plano) => ({
    ...p,
    termina: p.meses ? inicioMes(mes, p.meses) : null,
    quitacoes: p.quitacoes.map((q) => ({ ...q, competencia: inicioMes(mes, q.mes) })),
  });
  return {
    dividas: dividas.map((d) => ({ ...d, naoCobreJuros: parcelaNaoCobreJuros(d) })),
    resumo: {
      abertas: abertas.length,
      total: arred(abertas.reduce((s, d) => s + d.saldo, 0)),
      parcelas: arred(abertas.reduce((s, d) => s + d.parcela, 0)),
      semJuros: abertas.filter((d) => d.juros_mes == null).length,
      semFixo: abertas.filter((d) => d.parcela > 0 && !d.fixo_nome).length,
    },
    planos: abertas.length ? {
      extra,
      comoEsta: comDatas(simularQuitacao(abertas, 0, "juros", { repassar: false })),
      juros: comDatas(simularQuitacao(abertas, extra, "juros")),
      saldo: comDatas(simularQuitacao(abertas, extra, "saldo")),
    } : null,
  };
});

function dadosDivida(b: any) {
  const saldo = numero(b.saldo, "saldo", true)!;
  const juros = numero(b.juros_mes, "juros_mes");
  const parcela = numero(b.parcela, "parcela") ?? 0;
  if (saldo < 0 || saldo > 1e9) throw new ErroHttp(400, "O valor da dívida deve ser zero ou maior");
  if (juros != null && (juros < 0 || juros > 100)) throw new ErroHttp(400, "Os juros devem ficar entre 0 e 100% ao mês");
  if (parcela < 0 || parcela > 1e9) throw new ErroHttp(400, "A parcela deve ser zero ou maior");
  return {
    nome: texto(b.nome, "nome", { max: 80 })!,
    saldo, juros_mes: juros, parcela,
    atrasada: Boolean(b.atrasada),
    recorrente_id: inteiro(b.recorrente_id, "recorrente_id"),
    observacao: texto(b.observacao, "observacao", { obrigatorio: false, max: 300 }),
  };
}

const idDe = (v: string) => {
  const id = Number(v);
  if (!Number.isInteger(id)) throw new ErroHttp(400, "Dívida inválida");
  return id;
};

api.post("/api/dividas", async ({ corpo }) => {
  const [d] = await sql`insert into dividas ${sql(dadosDivida(await corpo()))} returning *`;
  return d;
});

api.put("/api/dividas/:id", async ({ params, corpo }) => {
  const [d] = await sql`update dividas set ${sql(dadosDivida(await corpo()))}, atualizado_em = now() where id = ${idDe(params.id)} returning *`;
  if (!d) throw new ErroHttp(404, "Dívida não encontrada");
  return d;
});

api.delete("/api/dividas/:id", async ({ params }) => {
  const r = await sql`delete from dividas where id = ${idDe(params.id)}`;
  if (!r.count) throw new ErroHttp(404, "Dívida não encontrada");
  return { ok: true };
});
