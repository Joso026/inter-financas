// Endpoints da reserva em meses, do salário nivelado e das assinaturas. O painel não cancela nada: só lembra a decisão e avisa.
import { sql } from "./db.js";
import { api } from "./api.js";
import { listarAssinaturas, situacaoReserva } from "./guardar.js";
import { situacaoRenda } from "./renda.js";
import { hojeISO } from "./datas.js";
import { ErroHttp, texto } from "./http.js";

api.get("/api/reserva", () => situacaoReserva());

api.get("/api/renda", () => situacaoRenda());

api.put("/api/categorias/:id/essencial", async ({ params, corpo }) => {
  const { essencial } = await corpo();
  if (typeof essencial !== "boolean") throw new ErroHttp(400, "Informe se a categoria é essencial");
  const id = Number(params.id);
  const r = Number.isInteger(id) ? await sql`update categorias set essencial = ${essencial} where id = ${id}` : null;
  if (!r?.count) throw new ErroHttp(404, "Categoria não encontrada");
  return { ok: true };
});

api.get("/api/assinaturas", () => listarAssinaturas());

api.put("/api/assinaturas", async ({ corpo }) => {
  const b = await corpo();
  const chave = texto(b.chave, "chave", { max: 200 })!;
  if (b.decisao == null) {
    await sql`delete from assinaturas where chave = ${chave}`;
    return { ok: true };
  }
  if (!["manter", "cancelar", "nao_e"].includes(b.decisao)) throw new ErroHttp(400, "Decisão inválida");
  // Repetir a mesma decisão não muda a data: ela separa as cobranças de antes e de depois.
  await sql`
    insert into assinaturas (chave, decisao, decidido_em) values (${chave}, ${b.decisao}, ${hojeISO()})
    on conflict (chave) do update set decisao = excluded.decisao,
      decidido_em = case when assinaturas.decisao = excluded.decisao then assinaturas.decidido_em else excluded.decidido_em end`;
  return { ok: true };
});
