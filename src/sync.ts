// Sincroniza contas e transações da Pluggy para o banco e gera alertas de gastos novos.
import { sql } from "./db.js";
import { PluggyClient, nomeConta, type Transacao } from "./pluggy.js";
import { Categorizador } from "./categorizacao.js";
import { alertarVarios, conciliar } from "./fixos.js";
import { verificarAlertasInteligentes } from "./inteligencia.js";
import { fecharMesAnteriorSeNecessario } from "./diagnostico.js";
import { hojeISO, somarDias } from "./datas.js";

const DIAS_HISTORICO_INICIAL = 365;
const DIAS_JANELA = 10; // as execuções seguintes relêem só os últimos N dias

const diasAtras = (n: number) => somarDias(hojeISO(), -n);

function linhaTransacao(t: Transacao, cat: Categorizador) {
  // Normaliza o sinal: saída sempre negativa, entrada sempre positiva (vale para conta e cartão).
  const valor = t.type === "DEBIT" ? -Math.abs(t.amount) : Math.abs(t.amount);
  const base = {
    id: t.id,
    conta_id: t.accountId,
    data: t.date.slice(0, 10),
    descricao: (t.description || "(sem descrição)").trim(),
    valor,
    tipo: t.type,
    status: t.status ?? null,
    categoria_pluggy: t.category ?? null,
    categoria_pluggy_id: t.categoryId ?? null,
    parcela_atual: t.creditCardMetadata?.installmentNumber ?? null,
    parcelas_total: t.creditCardMetadata?.totalInstallments ?? null,
    bruto: t, // objeto: o driver serializa para jsonb (stringify aqui gravaria texto dentro do JSON)
  };
  return { ...base, categoria_id: cat.categoria(base) };
}

let rodando: Promise<ResultadoSync> | null = null;

export interface ResultadoSync {
  novas: number;
  atualizadas: number;
  alertas: number;
  historicoInicial: boolean;
  avisos: string[]; // conexões que falharam enquanto outras funcionaram
}

/** Evita duas sincronizações simultâneas: quem chamar durante uma execução recebe o mesmo resultado. */
export function sincronizar(pluggy: PluggyClient, itemIds: string[]): Promise<ResultadoSync> {
  rodando ??= executar(pluggy, itemIds).finally(() => (rodando = null));
  return rodando;
}

/** Contas e lançamentos de uma conexão (um banco). */
async function sincronizarItem(pluggy: PluggyClient, itemId: string, cat: Categorizador, r: ResultadoSync): Promise<void> {
  // Banco novo num painel que já tem contas: entra só para acompanhar, para não inflar o saldo e o limite por dia.
  const [{ bancoNovo }] = await sql<{ bancoNovo: boolean }[]>`
    select exists (select 1 from contas) and not exists (select 1 from contas where item_id = ${itemId} and papel = 'dia_a_dia') as "bancoNovo"`;
  for (const c of await pluggy.contas(itemId)) {
    const papel = c.subtype === "SAVINGS_ACCOUNT" ? "reserva" : bancoNovo ? "acompanhar" : "dia_a_dia"; // só vale na criação
    const [conta] = await sql<{ papel: string; nova: boolean }[]>`
      insert into contas (id, item_id, tipo, subtipo, nome, numero, moeda, saldo, limite, limite_disponivel, papel, atualizado_em)
      values (${c.id}, ${itemId}, ${c.type}, ${c.subtype ?? null}, ${nomeConta(c)}, ${c.number ?? null},
              ${c.currencyCode || "BRL"}, ${c.balance ?? 0}, ${c.creditData?.creditLimit ?? null},
              ${c.creditData?.availableCreditLimit ?? null}, ${papel}, now())
      on conflict (id) do update set
        nome = excluded.nome, numero = excluded.numero, saldo = excluded.saldo, limite = excluded.limite,
        limite_disponivel = excluded.limite_disponivel, subtipo = excluded.subtipo, atualizado_em = now()
      returning papel, (xmax = 0) as nova`;
    if (conta.nova && papel !== "dia_a_dia") {
      r.alertas += await alertarVarios([{ chave: `conta:${c.id}`, tipo: "conta_nova", titulo: `Conta nova: ${nomeConta(c)}. Escolha como ela entra nas contas`,
        valor: c.balance ?? 0, detalhes: { papel } }]);
    }

    const [{ existe }] = await sql<{ existe: boolean }[]>`
      select exists (select 1 from transacoes where conta_id = ${c.id}) as existe`;
    const inicial = !existe;
    if (inicial) r.historicoInicial = true;

    const transacoes = await pluggy.transacoes(c.id, {
      dateFrom: diasAtras(inicial ? DIAS_HISTORICO_INICIAL : DIAS_JANELA),
    });
    if (!transacoes.length) continue;

    const linhas = transacoes.map((t) => linhaTransacao(t, cat));
    for (let i = 0; i < linhas.length; i += 500) {
      const lote = linhas.slice(i, i + 500);
      // xmax = 0 identifica linhas recém-inseridas (as atualizadas têm xmax preenchido).
      // Numa atualização, a categoria só é recalculada se nunca foi definida e não é manual.
      const res = await sql<{ id: string; inserida: boolean; valor: number; descricao: string; data: string; tipo: string }[]>`
        insert into transacoes ${sql(lote,
          "id", "conta_id", "data", "descricao", "valor", "tipo", "status", "categoria_pluggy",
          "categoria_pluggy_id", "categoria_id", "parcela_atual", "parcelas_total", "bruto")}
        on conflict (id) do update set
          data = excluded.data, descricao = excluded.descricao, valor = excluded.valor, tipo = excluded.tipo,
          status = excluded.status, categoria_pluggy = excluded.categoria_pluggy,
          categoria_pluggy_id = excluded.categoria_pluggy_id, parcela_atual = excluded.parcela_atual,
          parcelas_total = excluded.parcelas_total, bruto = excluded.bruto, atualizado_em = now(),
          categoria_id = case when transacoes.categoria_manual or transacoes.categoria_id is not null
                              then transacoes.categoria_id else excluded.categoria_id end
        returning id, (xmax = 0) as inserida, valor, descricao, data, tipo`;

      const novas = res.filter((x) => x.inserida);
      r.novas += novas.length;
      r.atualizadas += res.length - novas.length;

      if (!inicial && conta.papel === "dia_a_dia") {
        const gastos = novas.filter((x) => x.tipo === "DEBIT");
        // Um alerta por gasto novo, gravados todos de uma vez.
        r.alertas += await alertarVarios(gastos.map((g) => ({
          chave: null, tipo: "gasto_novo", transacao_id: g.id, titulo: g.descricao, valor: Math.abs(g.valor),
          detalhes: { conta: nomeConta(c), data: g.data },
        })));
      }
    }
  }
}

async function executar(pluggy: PluggyClient, itemIds: string[]): Promise<ResultadoSync> {
  const [{ id: syncId }] = await sql<{ id: number }[]>`insert into sincronizacoes default values returning id`;
  const r: ResultadoSync = { novas: 0, atualizadas: 0, alertas: 0, historicoInicial: false, avisos: [] };
  try {
    const cat = await Categorizador.carregar();

    // Cada conexão é independente: se um banco falhar, os outros continuam.
    const falhas: string[] = [];
    for (const [i, itemId] of itemIds.entries()) {
      try {
        await sincronizarItem(pluggy, itemId, cat, r);
      } catch (e) {
        const contas = await sql<{ nome: string }[]>`select coalesce(apelido, nome) as nome from contas where item_id = ${itemId}`;
        falhas.push(`${contas.map((c) => c.nome).join(", ") || `conexão ${i + 1}`}: ${e instanceof Error ? e.message : e}`);
      }
    }
    if (falhas.length === itemIds.length) throw new Error(falhas.join(" | "));
    r.avisos = falhas;

    // Fixos: associa os lançamentos novos às ocorrências do mês e gera alertas de atraso/valor.
    const conc = await conciliar();
    r.alertas += conc.alertas;
    // Fase 4: alertas inteligentes (duplicidade, assinatura nova, aumento, atípico, orçamento) e fechamento do mês anterior.
    r.alertas += await verificarAlertasInteligentes();
    await fecharMesAnteriorSeNecessario();

    await sql`update sincronizacoes set fim = now(), novas = ${r.novas}, atualizadas = ${r.atualizadas},
      avisos = ${r.avisos.join(" | ") || null} where id = ${syncId}`;
    return r;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await sql`update sincronizacoes set fim = now(), erro = ${msg} where id = ${syncId}`.catch(() => undefined);
    throw e;
  }
}
