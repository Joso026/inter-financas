// Endpoints do desafio dos depósitos: lista com totais e marcar/desmarcar cada depósito.
// É um controle manual: o painel só lê o banco, não move dinheiro.
import { sql } from "./db.js";
import { api } from "./api.js";
import { hojeISO } from "./datas.js";
import { ErroHttp } from "./http.js";

type Deposito = { id: number; numero: number; data: string; valor: number; feito_em: string | null };

api.get("/api/desafio", async () => {
  const [desafio] = await sql<{ id: number; nome: string }[]>`select id, nome from desafios order by id limit 1`;
  if (!desafio) throw new ErroHttp(404, "Nenhum desafio cadastrado");
  const depositos = await sql<Deposito[]>`
    select id, numero, data, valor, feito_em from desafios_depositos
    where desafio_id = ${desafio.id} order by numero`;
  const hoje = hojeISO();
  const soma = (l: Deposito[]) => l.reduce((s, d) => s + d.valor, 0);
  const feitos = depositos.filter((d) => d.feito_em);
  const atrasados = depositos.filter((d) => !d.feito_em && d.data < hoje);
  const total = soma(depositos);
  const guardado = soma(feitos);
  return {
    nome: desafio.nome, hoje, total, guardado,
    falta: total - guardado,
    pct: total ? Math.round((guardado / total) * 1000) / 10 : 0,
    feitos: feitos.length,
    atrasados: atrasados.length,
    valorAtrasado: soma(atrasados),
    proximo: depositos.find((d) => !d.feito_em) ?? null,
    depositos,
  };
});

api.put("/api/desafio/depositos/:id", async ({ params, corpo }) => {
  const { feito } = await corpo();
  if (typeof feito !== "boolean") throw new ErroHttp(400, "feito deve ser true ou false");
  const id = Number(params.id);
  if (!Number.isInteger(id)) throw new ErroHttp(400, "Depósito inválido");
  const [d] = await sql`
    update desafios_depositos set feito_em = ${feito ? hojeISO() : null} where id = ${id} returning id, feito_em`;
  if (!d) throw new ErroHttp(404, "Depósito não encontrado");
  return d;
});
