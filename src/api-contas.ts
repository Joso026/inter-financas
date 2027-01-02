// Endpoints das contas: papel e apelido, importação de extrato em arquivo e transferências entre contas.
import { randomUUID } from "node:crypto";
import { sql } from "./db.js";
import { api } from "./api.js";
import { Categorizador } from "./categorizacao.js";
import { conciliar } from "./fixos.js";
import { idsEstaveis, lerExtrato, type ExtratoArquivo } from "./extrato-arquivo.js";
import { parear, type Movimento } from "./transferencias.js";
import { hojeISO, somarDias } from "./datas.js";
import { ErroHttp, numero, texto } from "./http.js";

const PAPEIS = ["dia_a_dia", "reserva", "acompanhar"];
const DIAS_TRANSFERENCIAS = 400;

function papelValido(v: unknown): string {
  if (!PAPEIS.includes(String(v))) throw new ErroHttp(400, "Papel da conta inválido");
  return String(v);
}

api.get("/api/contas", () => sql`
  select c.id, coalesce(c.apelido, c.nome) as nome, c.nome as nome_banco, c.apelido, c.numero, c.tipo, c.papel, c.origem,
         c.saldo, c.extrato_ate, c.atualizado_em,
         (select count(*)::int from transacoes t where t.conta_id = c.id) as lancamentos
  from contas c order by c.tipo, array_position(array['dia_a_dia', 'reserva', 'acompanhar'], c.papel), 2`);

api.put("/api/contas/:id", async ({ params, corpo }) => {
  const b = await corpo();
  const [c] = await sql`
    update contas set papel = ${papelValido(b.papel)}, apelido = ${texto(b.apelido, "apelido", { obrigatorio: false, max: 60 })}
    where id = ${params.id} returning id`;
  if (!c) throw new ErroHttp(404, "Conta não encontrada");
  return { ok: true };
});

api.delete("/api/contas/:id", async ({ params }) => {
  // Só contas de arquivo: uma conta da Pluggy voltaria na próxima sincronização.
  const r = await sql`delete from contas where id = ${params.id} and origem = 'arquivo'`;
  if (!r.count) throw new ErroHttp(404, "Conta não encontrada ou conectada pela Pluggy (essa só sai tirando o ID de PLUGGY_ITEM_IDS)");
  return { ok: true };
});

// ───────────────────────── Importação ─────────────────────────

function ler(b: any): ExtratoArquivo {
  if (typeof b.conteudo !== "string" || !b.conteudo.trim()) throw new ErroHttp(400, "Escolha um arquivo de extrato");
  let e: ExtratoArquivo;
  try {
    e = lerExtrato(b.conteudo);
  } catch (erro) {
    throw new ErroHttp(400, erro instanceof Error ? erro.message : "Não consegui ler o arquivo");
  }
  if (e.tipo === "CREDIT") throw new ErroHttp(400, "Por enquanto só dá para importar extrato de conta, não fatura de cartão.");
  if (e.ate > somarDias(hojeISO(), 366)) throw new ErroHttp(400, "O arquivo tem datas muito no futuro. Confira o período exportado.");
  return e;
}

api.post("/api/importar/previa", async ({ corpo }) => {
  const e = ler(await corpo());
  const [conhecida] = e.numero
    ? await sql<{ id: string }[]>`select id from contas where origem = 'arquivo' and numero = ${e.numero} limit 1` : [];
  return {
    formato: e.formato, banco: e.banco, numero: e.numero, saldo: e.saldo, saldoEm: e.saldoEm, de: e.de, ate: e.ate,
    quantidade: e.lancamentos.length, ignoradas: e.ignoradas,
    entradas: Math.round(e.lancamentos.filter((l) => l.valor > 0).reduce((s, l) => s + l.valor, 0) * 100) / 100,
    saidas: Math.round(-e.lancamentos.filter((l) => l.valor < 0).reduce((s, l) => s + l.valor, 0) * 100) / 100,
    exemplos: [...e.lancamentos].sort((a, b) => b.data.localeCompare(a.data)).slice(0, 5),
    contaConhecida: conhecida?.id ?? null,
  };
});

api.post("/api/importar", async ({ corpo }) => {
  const b = await corpo();
  const e = ler(b);
  const saldo = numero(b.saldo, "saldo") ?? e.saldo;
  const cat = await Categorizador.carregar();

  const r = await sql.begin(async (tx) => {
    let contaId = texto(b.conta_id, "conta_id", { obrigatorio: false });
    if (contaId) {
      const [c] = await tx<{ origem: string; extrato_ate: string | null }[]>`select origem, extrato_ate from contas where id = ${contaId} for update`;
      if (!c) throw new ErroHttp(404, "Conta não encontrada");
      if (c.origem !== "arquivo") throw new ErroHttp(400, "Essa conta já é atualizada pela Pluggy. Importar o arquivo duplicaria os lançamentos.");
      // Extrato antigo completa o histórico, mas não troca o saldo por um mais velho.
      const maisNovo = !c.extrato_ate || e.ate >= c.extrato_ate;
      await tx`
        update contas set atualizado_em = now(), numero = coalesce(numero, ${e.numero}),
          saldo = ${maisNovo && saldo != null ? saldo : tx`saldo`},
          extrato_ate = greatest(extrato_ate, ${e.ate}::date)
        where id = ${contaId}`;
    } else {
      if (saldo == null) throw new ErroHttp(400, "Informe o saldo da conta: esse arquivo não traz.");
      contaId = `arquivo-${randomUUID()}`;
      const nome = texto(b.nome, "nome", { max: 60 })!;
      await tx`
        insert into contas (id, item_id, tipo, nome, numero, saldo, papel, origem, extrato_ate)
        values (${contaId}, 'arquivo', 'BANK', ${nome}, ${e.numero}, ${saldo}, ${papelValido(b.papel)}, 'arquivo', ${e.ate})`;
    }

    const ids = idsEstaveis(contaId, e.lancamentos);
    const linhas = e.lancamentos.map((l, i) => {
      const base = { id: ids[i], conta_id: contaId!, data: l.data, descricao: l.descricao, valor: l.valor, tipo: l.valor < 0 ? "DEBIT" : "CREDIT" };
      return { ...base, categoria_id: cat.categoria({ ...base, categoria_pluggy: null }) };
    });
    let novas = 0;
    for (let i = 0; i < linhas.length; i += 500) {
      const res = await tx`
        insert into transacoes ${tx(linhas.slice(i, i + 500), "id", "conta_id", "data", "descricao", "valor", "tipo", "categoria_id")}
        on conflict (id) do nothing returning id`;
      novas += res.length;
    }
    return { contaId, novas, repetidas: linhas.length - novas };
  });
  await conciliar(); // um fixo pode ter sido pago por esta conta, se ela for do dia a dia
  return r;
});

// ───────────────────────── Transferências entre contas ─────────────────────────

type MovimentoConta = Movimento & { descricao: string; conta_nome: string; propria: boolean };

async function categoriaPropria(): Promise<number> {
  const [c] = await sql<{ id: number }[]>`
    select id from categorias where ignorar_em_totais and 'same person transfer' = any(categorias_pluggy) order by id limit 1`;
  if (!c) throw new ErroHttp(409, "Não achei a categoria “Entre contas próprias”. Confira em Categorias e regras.");
  return c.id;
}

async function paresPendentes() {
  // Contas só acompanhadas ficam de fora: mandar dinheiro para elas é saída de verdade do seu dia a dia.
  const [lista, ignorados] = await Promise.all([
    sql<MovimentoConta[]>`
      select t.id, t.conta_id, t.data, t.valor, t.descricao, coalesce(ct.apelido, ct.nome) as conta_nome,
             coalesce(c.ignorar_em_totais, false) as propria
      from transacoes t join contas ct on ct.id = t.conta_id left join categorias c on c.id = t.categoria_id
      where ct.tipo = 'BANK' and ct.papel <> 'acompanhar' and t.recorrente_id is null
        and t.data >= ${somarDias(hojeISO(), -DIAS_TRANSFERENCIAS)}`,
    sql<{ k: string }[]>`select saida_id || '|' || entrada_id as k from transferencias_ignoradas`,
  ]);
  return parear(lista, new Set(ignorados.map((x) => x.k))).filter((p) => !(p.saida.propria && p.entrada.propria));
}

api.get("/api/transferencias", () => paresPendentes());

api.post("/api/transferencias/confirmar", async ({ corpo }) => {
  const pedidos = (await corpo()).pares;
  if (!Array.isArray(pedidos) || !pedidos.length) throw new ErroHttp(400, "Escolha ao menos uma transferência");
  const chaves = new Set(pedidos.map((p: any) => `${p?.saida}|${p?.entrada}`));
  const validos = (await paresPendentes()).filter((p) => chaves.has(`${p.saida.id}|${p.entrada.id}`));
  if (!validos.length) throw new ErroHttp(409, "Essas transferências já foram tratadas. Atualize a tela.");
  const ids = validos.flatMap((p) => [p.saida.id, p.entrada.id]);
  await sql`
    update transacoes set categoria_id = ${await categoriaPropria()}, categoria_manual = true, atualizado_em = now()
    where id = any(${ids}::text[])`;
  return { confirmadas: validos.length };
});

api.post("/api/transferencias/ignorar", async ({ corpo }) => {
  const b = await corpo();
  const saida = texto(b.saida, "saida")!, entrada = texto(b.entrada, "entrada")!;
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from transacoes where id in (${saida}, ${entrada})`;
  if (n !== 2) throw new ErroHttp(404, "Lançamento não encontrado");
  await sql`insert into transferencias_ignoradas (saida_id, entrada_id) values (${saida}, ${entrada}) on conflict do nothing`;
  return { ok: true };
});
