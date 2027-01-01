// Endpoints do desafio dos depósitos: valores sem data marcada, meta mensal e análise do ritmo.
// É um controle manual: o painel só lê o banco, não move dinheiro.
import { sql } from "./db.js";
import { api } from "./api.js";
import { hojeISO, inicioMes } from "./datas.js";
import { ErroHttp, numero } from "./http.js";

type Deposito = { id: number; numero: number; valor: number; feito_em: string | null };

const arred = (v: number) => Math.round(v * 100) / 100;
const soma = (l: Deposito[]) => arred(l.reduce((s, d) => s + d.valor, 0));

/** Mês em que o desafio termina guardando `porMes`, contando o que ainda cabe no mês atual. */
function conclusao(falta: number, porMes: number | null, guardadoNoMes: number, mesAtual: string) {
  if (!porMes || falta <= 0) return null;
  const depoisDesteMes = falta - Math.max(0, porMes - guardadoNoMes);
  const meses = Math.max(0, Math.ceil(arred(depoisDesteMes) / porMes));
  // Ritmo muito baixo daria uma data sem sentido: a tela mostra só que passa de 50 anos.
  return { meses, mes: meses <= 600 ? inicioMes(mesAtual, meses) : null };
}

api.get("/api/desafio", async () => {
  const [desafio] = await sql<{ id: number; nome: string; meta_mensal: number | null }[]>`
    select id, nome, meta_mensal from desafios order by id limit 1`;
  if (!desafio) throw new ErroHttp(404, "Nenhum desafio cadastrado");
  const depositos = await sql<Deposito[]>`
    select id, numero, valor, feito_em from desafios_depositos
    where desafio_id = ${desafio.id} order by numero`;

  const mesAtual = inicioMes(hojeISO());
  const feitos = depositos.filter((d) => d.feito_em);
  const total = soma(depositos);
  const guardado = soma(feitos);
  const falta = arred(total - guardado);

  // Guardado por mês, do primeiro depósito até o mês atual (meses sem depósito entram com zero).
  const porMes = new Map<string, { total: number; qtd: number }>();
  for (const d of feitos) {
    const m = inicioMes(d.feito_em!);
    const atual = porMes.get(m) ?? { total: 0, qtd: 0 };
    porMes.set(m, { total: arred(atual.total + d.valor), qtd: atual.qtd + 1 });
  }
  const primeiro = [...porMes.keys()].sort()[0] ?? mesAtual;
  const historico: { mes: string; total: number; qtd: number }[] = [];
  for (let m = primeiro; m <= mesAtual; m = inicioMes(m, 1)) historico.push({ mes: m, ...(porMes.get(m) ?? { total: 0, qtd: 0 }) });

  const guardadoNoMes = porMes.get(mesAtual)?.total ?? 0;
  const completos = historico.filter((h) => h.mes < mesAtual);
  const media = completos.length ? arred(completos.reduce((s, h) => s + h.total, 0) / completos.length) : null;
  const meta = desafio.meta_mensal;

  return {
    nome: desafio.nome, total, guardado, falta,
    pct: total ? Math.round((guardado / total) * 1000) / 10 : 0,
    feitos: feitos.length,
    proximo: depositos.find((d) => !d.feito_em) ?? null,
    meta: {
      valor: meta,
      mes: mesAtual,
      guardadoNoMes,
      depositosNoMes: porMes.get(mesAtual)?.qtd ?? 0,
      faltaNoMes: meta ? arred(Math.max(0, Math.min(meta - guardadoNoMes, falta))) : null,
      conclusao: conclusao(falta, meta, guardadoNoMes, mesAtual),
    },
    ritmo: { media, meses: completos.length, conclusao: conclusao(falta, media, guardadoNoMes, mesAtual) },
    historico: historico.slice(-12),
    depositos,
  };
});

api.put("/api/desafio/meta", async ({ corpo }) => {
  const valor = numero((await corpo()).valor, "valor"); // vazio = tirar a meta
  if (valor != null && valor <= 0) throw new ErroHttp(400, "A meta deve ser maior que zero");
  const [d] = await sql`
    update desafios set meta_mensal = ${valor ?? null} where id = (select min(id) from desafios) returning meta_mensal`;
  if (!d) throw new ErroHttp(404, "Nenhum desafio cadastrado");
  return d;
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
