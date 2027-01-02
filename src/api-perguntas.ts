// Perguntas prontas: junta os lançamentos do período e deixa a conta para calculo-perguntas.ts. Nada sai do painel.
import { sql } from "./db.js";
import { api } from "./api.js";
import { PERGUNTAS, responder, type Lancamento } from "./calculo-perguntas.js";
import { categoriaConta, contaNosTotais } from "./filtros.js";
import { hojeISO, inicioMes } from "./datas.js";
import { ErroHttp } from "./http.js";

api.get("/api/perguntas", () => Object.entries(PERGUNTAS).map(([id, p]) => ({ id, ...p })));

api.get("/api/perguntas/:id", async ({ params, url }) => {
  const pergunta = Object.hasOwn(PERGUNTAS, params.id) ? PERGUNTAS[params.id] : null;
  if (!pergunta) throw new ErroHttp(404, "Pergunta não encontrada");
  const hoje = hojeISO();
  const v = url.searchParams.get("mes") || hoje.slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) throw new ErroHttp(400, "mes deve ser AAAA-MM");
  const mes = `${v}-01`;
  if (mes > hoje) throw new ErroHttp(400, "Escolha um mês que já começou");

  const categoria = pergunta.categoria === "nao" ? undefined : url.searchParams.get("categoria") || undefined;
  if (categoria && !/^(sem|\d{1,9})$/.test(categoria)) throw new ErroHttp(400, "Categoria inválida");
  if (pergunta.categoria === "obrigatoria" && !categoria) throw new ErroHttp(400, "Escolha uma categoria");

  const conta = url.searchParams.get("conta") || "dia_a_dia";
  const [lancamentos, existe] = await Promise.all([
    sql<Lancamento[]>`
      select t.data, t.descricao, t.valor, t.categoria_id, c.nome as categoria, c.icone
      from transacoes t left join categorias c on c.id = t.categoria_id
      where t.data >= ${inicioMes(mes, -5)} and t.data < ${inicioMes(mes, 1)}
        and ${conta === "dia_a_dia" ? contaNosTotais() : sql`(t.conta_id = ${conta} and ${categoriaConta()})`}
      order by t.data desc, t.id`,
    conta === "dia_a_dia" ? [1] : sql`select 1 from contas where id = ${conta}`,
  ]);
  if (!existe.length) throw new ErroHttp(404, "Conta não encontrada");
  return { id: params.id, titulo: pergunta.titulo, ...responder(params.id, { lancamentos, mes, hoje, conta, categoria }) };
});
