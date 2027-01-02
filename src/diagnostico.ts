// Diagnóstico do mês e plano de ação, gerados por regras a partir dos dados. Também o fechamento mensal.
// Não faz recomendação de investimentos: só organização do orçamento.
import { sql } from "./db.js";
import { projetar } from "./projecao.js";
import { situacaoOrcamentos } from "./inteligencia.js";
import { sugerirFixos } from "./analise.js";
import { parcelaNaoCobreJuros, type Divida } from "./calculo-dividas.js";
import { contaNosTotais, noDiaADia } from "./filtros.js";
import { diferencaDias, hojeISO, inicioMes, somarDias } from "./datas.js";

export type Nivel = "critico" | "atencao" | "ok" | "dica";
export interface Item {
  id: string;
  nivel: Nivel;
  titulo: string;
  texto: string;
  acao?: { rotulo: string; href: string };
}

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const arred = (v: number) => Math.round(v * 100) / 100;

/** Gasto por categoria no mês contra a média dos 3 meses anteriores (sem categorias fora dos totais). */
async function categoriasDoMes(comp: string) {
  return sql<{ id: number | null; nome: string; cor: string; atual: number; media3: number }[]>`
    select c.id, coalesce(c.nome, 'Sem categoria') as nome, coalesce(c.cor, '#bdbdbd') as cor,
           coalesce(-sum(t.valor) filter (where t.data >= ${comp} and t.data < ${inicioMes(comp, 1)}), 0) as atual,
           coalesce(-sum(t.valor) filter (where t.data >= ${inicioMes(comp, -3)} and t.data < ${comp}), 0) / 3 as media3
    from transacoes t left join categorias c on c.id = t.categoria_id
    where t.valor < 0 and t.data >= ${inicioMes(comp, -3)} and t.data < ${inicioMes(comp, 1)}
      and ${contaNosTotais()}
    group by c.id, c.nome, c.cor`;
}

async function totaisMes(comp: string) {
  const [r] = await sql<{ entradas: number; saidas: number }[]>`
    select coalesce(sum(t.valor) filter (where t.valor > 0), 0) as entradas,
           coalesce(-sum(t.valor) filter (where t.valor < 0), 0) as saidas
    from transacoes t left join categorias c on c.id = t.categoria_id
    where t.data >= ${comp} and t.data < ${inicioMes(comp, 1)} and ${contaNosTotais()}`;
  return r;
}

export async function situacaoMetas() {
  const metas = await sql<{ id: number; nome: string; tipo: string; valor_alvo: number; prazo: string | null; ativo: boolean; observacao: string | null; atual: number; ultimo_aporte: string | null }[]>`
    select m.*, coalesce((select sum(a.valor) from metas_aportes a where a.meta_id = m.id), 0) as atual,
           (select max(a.data) from metas_aportes a where a.meta_id = m.id) as ultimo_aporte
    from metas m order by m.ativo desc, m.tipo = 'reserva' desc, m.criado_em`;
  const hoje = hojeISO();
  return metas.map((m) => {
    const falta = Math.max(0, m.valor_alvo - m.atual);
    const meses = m.prazo ? Math.max(1, Math.ceil(diferencaDias(m.prazo, hoje) / 30.44)) : null;
    return {
      ...m,
      atual: arred(m.atual),
      falta: arred(falta),
      pct: Math.min(100, Math.round((m.atual / m.valor_alvo) * 100)),
      mesesAtePrazo: meses,
      porMes: meses ? arred(falta / meses) : null,
      prazoVencido: Boolean(m.prazo && m.prazo < hoje && falta > 0),
    };
  });
}

/** Gasto mensal médio (3 meses completos), base para sugerir a reserva de emergência. */
export async function gastoMensalMedio(): Promise<number> {
  const mesAtual = inicioMes(hojeISO());
  const [r] = await sql<{ total: number; meses: number }[]>`
    select coalesce(-sum(t.valor), 0) as total, count(distinct date_trunc('month', t.data))::int as meses
    from transacoes t left join categorias c on c.id = t.categoria_id
    where t.valor < 0 and t.data >= ${inicioMes(mesAtual, -3)} and t.data < ${mesAtual}
      and ${contaNosTotais()}`;
  return arred(r.total / Math.max(1, r.meses));
}

export async function diagnostico(): Promise<Item[]> {
  const hoje = hojeISO();
  const comp = inicioMes(hoje);
  const itens: Item[] = [];

  // Todas as leituras são independentes: dispara tudo de uma vez (o pool tem 5 conexões).
  const [p, cats, orcTodos, atrasadosRes, sugestoes, fixosRes, poupancaRes, extrasRes, metas, dividas] = await Promise.all([
    projetar({ meses: 1, ganhosVariaveis: true }),
    categoriasDoMes(comp),
    situacaoOrcamentos(comp),
    sql<{ atrasados: number }[]>`
      select count(*)::int as atrasados from ocorrencias
      where status = 'pendente' and competencia = ${comp} and vencimento < ${hoje}`,
    sugerirFixos(),
    sql<{ fixos: number }[]>`select count(*)::int as fixos from recorrentes where ativo`,
    // Entradas e saídas dos 3 meses completos anteriores, numa consulta só.
    sql<{ entradas: number; saidas: number; meses: number }[]>`
      select coalesce(sum(t.valor) filter (where t.valor > 0), 0) as entradas,
             coalesce(-sum(t.valor) filter (where t.valor < 0), 0) as saidas,
             count(distinct date_trunc('month', t.data))::int as meses
      from transacoes t left join categorias c on c.id = t.categoria_id
      where t.data >= ${inicioMes(comp, -3)} and t.data < ${comp} and ${contaNosTotais()}`,
    // Assinaturas (30 dias), tarifas e juros (90 dias) e lançamentos sem categoria (90 dias), numa consulta só.
    sql<{ ass_total: number; ass_qtd: number; tar_total: number; sem: number }[]>`
      select coalesce(-sum(t.valor) filter (where c.nome = 'Assinaturas' and t.valor < 0 and t.data >= ${somarDias(hoje, -31)}), 0) as ass_total,
             (count(distinct t.descricao) filter (where c.nome = 'Assinaturas' and t.valor < 0 and t.data >= ${somarDias(hoje, -31)}))::int as ass_qtd,
             coalesce(-sum(t.valor) filter (where c.nome = 'Tarifas e juros' and t.valor < 0), 0) as tar_total,
             (count(*) filter (where t.categoria_id is null))::int as sem
      from transacoes t left join categorias c on c.id = t.categoria_id
      where t.data >= ${somarDias(hoje, -90)} and ${noDiaADia()}`,
    situacaoMetas(),
    sql<(Divida & { atrasada: boolean })[]>`select id, nome, saldo, juros_mes, parcela, atrasada from dividas where saldo > 0`,
  ]);

  // ── Projeção do mês ──
  const m = p.mes;
  if (m.saldoFimMes < 0) {
    const porDia = m.diasRestantes > 0 ? -m.saldoFimMes / m.diasRestantes : -m.saldoFimMes;
    itens.push({
      id: "saldo-negativo", nivel: "critico",
      titulo: `O mês deve fechar negativo em ${brl(-m.saldoFimMes)}`,
      texto: `Para fechar no zero, os gastos variáveis precisam cair cerca de ${brl(porDia)} por dia até o fim do mês.`,
      acao: { rotulo: "Ver projeção", href: "#/projecoes" },
    });
  }
  const media = p.premissas.gastoVariavelMedio;
  if (media > 0 && m.ritmoVariavel > media * 1.1) {
    itens.push({
      id: "ritmo", nivel: "atencao",
      titulo: `Gastos variáveis ${Math.round((m.ritmoVariavel / media - 1) * 100)}% acima da média`,
      texto: `Nesse ritmo o mês fecha com ${brl(m.ritmoVariavel)} em variáveis, contra a média de ${brl(media)}.`,
      acao: { rotulo: "Ver análises", href: "#/analises" },
    });
  }

  // ── Dívidas ──
  const crescendo = dividas.filter(parcelaNaoCobreJuros);
  if (crescendo.length) {
    itens.push({ id: "dividas-crescendo", nivel: "critico",
      titulo: `${crescendo.length} dívida(s) crescem mesmo com a parcela em dia`,
      texto: `Os juros passam da parcela em: ${crescendo.map((d) => d.nome).join(", ")}. Renegociar a taxa vem antes de pagar mais.`,
      acao: { rotulo: "Ver dívidas", href: "#/plano" } });
  }
  const emAtraso = dividas.filter((d) => d.atrasada && !crescendo.includes(d));
  if (emAtraso.length) {
    itens.push({ id: "dividas-atrasadas", nivel: "atencao", titulo: `${emAtraso.length} dívida(s) em atraso`,
      texto: `Peça o valor atualizado e uma proposta que caiba no mês: ${emAtraso.map((d) => d.nome).join(", ")}.`,
      acao: { rotulo: "Ver dívidas", href: "#/plano" } });
  }

  // ── Categorias que já passaram da média do mês inteiro ──
  // (sem extrapolar: categorias com um pagamento grande, como aluguel, distorceriam o "ritmo")
  const comOrcamento = new Set(orcTodos.filter((o) => o.ativo).map((o) => o.categoria_id));
  const acima = cats
    .filter((c) => c.media3 >= 50 && c.atual > c.media3 * 1.2 && !(c.id != null && comOrcamento.has(c.id))) // as com orçamento têm item próprio
    .sort((a, b) => (b.atual - b.media3) - (a.atual - a.media3))
    .slice(0, 3);
  for (const c of acima) {
    itens.push({
      id: `cat-${c.id ?? "sem"}`, nivel: "atencao",
      titulo: `${c.nome}: ${brl(c.atual)}, ${Math.round((c.atual / c.media3 - 1) * 100)}% acima da média`,
      texto: `O mês ainda não acabou e já passou a média de ${brl(c.media3)} em ${brl(c.atual - c.media3)}. Um orçamento ajuda a segurar o resto do mês.`,
      acao: { rotulo: "Ver lançamentos", href: `#/extrato/categoria=${c.id ?? "sem"}&periodo=mes` },
    });
  }

  // ── Orçamentos ──
  const orc = orcTodos.filter((o) => o.ativo);
  for (const o of orc.filter((x) => x.situacao === "estourado")) {
    itens.push({ id: `orc-${o.categoria_id}`, nivel: "critico", titulo: `Orçamento de ${o.nome} estourado`,
      texto: `${brl(o.gasto)} de ${brl(o.valor)} (${o.pct}%).`, acao: { rotulo: "Ver plano", href: "#/plano" } });
  }
  for (const o of orc.filter((x) => x.situacao === "atencao" || x.situacao === "ritmo")) {
    itens.push({ id: `orc-${o.categoria_id}`, nivel: "atencao",
      titulo: o.situacao === "atencao" ? `Orçamento de ${o.nome} em ${o.pct}%` : `${o.nome} vai passar do orçamento`,
      texto: `Restam ${brl(Math.max(0, o.restante))}; nesse ritmo o mês fecha em ${brl(o.projecao)} (limite ${brl(o.valor)}).`,
      acao: { rotulo: "Ver plano", href: "#/plano" } });
  }
  if (!orc.length) {
    itens.push({ id: "sem-orcamento", nivel: "dica", titulo: "Defina orçamentos para as categorias que mais pesam",
      texto: "Com um limite por categoria, o painel avisa em 80% e 100% e mostra se o ritmo vai estourar.",
      acao: { rotulo: "Criar orçamento", href: "#/plano" } });
  }

  // ── Fixos ──
  const [{ atrasados }] = atrasadosRes;
  if (atrasados) {
    itens.push({ id: "fixos-atrasados", nivel: "atencao", titulo: `${atrasados} fixo(s) sem pagamento encontrado`,
      texto: "Confira se foram pagos (e marque) ou se ainda precisam ser pagos.", acao: { rotulo: "Ver fixos", href: "#/fixos" } });
  }
  const [{ fixos }] = fixosRes;
  if (sugestoes.length) {
    itens.push({ id: "sugestoes-fixos", nivel: "dica",
      titulo: `${sugestoes.length} lançamento(s) parecem fixos e não estão cadastrados`,
      texto: fixos ? "Cadastrar deixa a projeção mais precisa e avisa quando algo não for pago." :
        "Você ainda não tem fixos. Cadastrá-los é o que mais melhora a projeção do saldo.",
      acao: { rotulo: "Ver sugestões", href: "#/fixos" } });
  }

  // ── Poupança dos últimos 3 meses ──
  const [{ entradas: ent, saidas: sai, meses: mesesComDados }] = poupancaRes;
  if (ent > 0) {
    const taxa = ((ent - sai) / ent) * 100;
    if (taxa < 0) {
      itens.push({ id: "poupanca", nivel: "critico", titulo: `Nos últimos 3 meses saiu mais do que entrou (${brl(sai - ent)})`,
        texto: "Comece pelos maiores gastos variáveis e pelas assinaturas; um orçamento nas 2 ou 3 maiores categorias costuma resolver.",
        acao: { rotulo: "Ver análises", href: "#/analises" } });
    } else if (taxa < 10) {
      itens.push({ id: "poupanca", nivel: "atencao", titulo: `Taxa de poupança de ${taxa.toFixed(1).replace(".", ",")}% nos últimos 3 meses`,
        texto: `Uma referência comum é guardar de 10% a 20% do que entra. 10% das suas entradas seria ${brl(ent / 3 * 0.1)} por mês.`,
        acao: { rotulo: "Ver análises", href: "#/analises" } });
    } else {
      itens.push({ id: "poupanca", nivel: "ok", titulo: `Taxa de poupança de ${taxa.toFixed(1).replace(".", ",")}% nos últimos 3 meses`,
        texto: taxa > 20 ? "Acima dos 10% a 20% que costumam ser usados como referência." : "Dentro da faixa de 10% a 20% que costuma ser usada como referência." });
    }
  }

  // ── Assinaturas, tarifas e organização ──
  const [extras] = extrasRes;
  const ass = { total: extras.ass_total, qtd: extras.ass_qtd };
  if (ass.total > 0) {
    itens.push({ id: "assinaturas", nivel: "dica", titulo: `${brl(ass.total)} em assinaturas nos últimos 30 dias`,
      texto: `${ass.qtd} cobrança(s) diferentes. Revise se todas ainda são usadas: cancelar uma de ${brl(ass.total / Math.max(1, ass.qtd))} economiza ${brl((ass.total / Math.max(1, ass.qtd)) * 12)} por ano.`,
      acao: { rotulo: "Ver assinaturas", href: "#/fixos/aba=assinaturas" } });
  }
  const tar = { total: extras.tar_total };
  if (tar.total > 0) {
    itens.push({ id: "tarifas", nivel: "atencao", titulo: `${brl(tar.total)} em tarifas e juros nos últimos 90 dias`,
      texto: "É dinheiro que não compra nada. Veja de onde vêm (cheque especial, atraso, tarifa de serviço) e se dá para evitar.",
      acao: { rotulo: "Ver lançamentos", href: "#/extrato/periodo=90" } });
  }
  const sem = extras.sem;
  if (sem > 0) {
    itens.push({ id: "sem-categoria", nivel: "dica", titulo: `${sem} lançamento(s) sem categoria nos últimos 90 dias`,
      texto: "Categorizar deixa as análises e os orçamentos mais certos. Uma regra resolve os parecidos de uma vez.",
      acao: { rotulo: "Categorizar", href: "#/extrato/categoria=sem&periodo=90" } });
  }

  // ── Reserva de emergência ──
  const reserva = metas.find((x) => x.tipo === "reserva" && x.ativo);
  if (!reserva) {
    const g = arred(sai / Math.max(1, mesesComDados)); // mesmo cálculo de gastoMensalMedio(), sem nova consulta
    if (g > 0) {
      itens.push({ id: "reserva", nivel: "dica", titulo: "Crie uma meta de reserva de emergência",
        texto: `A referência usual é ter de 3 a 6 meses de gastos guardados. Pelos seus gastos, 6 meses seriam ${brl(g * 6)}.`,
        acao: { rotulo: "Criar meta", href: "#/plano" } });
    }
  } else if (reserva.pct < 100) {
    itens.push({ id: "reserva", nivel: reserva.prazoVencido ? "atencao" : "ok",
      titulo: `Reserva de emergência em ${reserva.pct}%`,
      texto: reserva.porMes ? `Faltam ${brl(reserva.falta)}; para chegar no prazo, ${brl(reserva.porMes)} por mês.` : `Faltam ${brl(reserva.falta)}.`,
      acao: { rotulo: "Ver metas", href: "#/plano" } });
  } else {
    itens.push({ id: "reserva", nivel: "ok", titulo: "Reserva de emergência completa", texto: `${brl(reserva.atual)} guardados.` });
  }

  const ordem: Record<Nivel, number> = { critico: 0, atencao: 1, dica: 2, ok: 3 };
  return itens.sort((a, b) => ordem[a.nivel] - ordem[b.nivel]);
}

// ───────────────────────── Fechamento mensal ─────────────────────────

export async function fecharMes(comp: string) {
  const prox = inicioMes(comp, 1);
  const t = await totaisMes(comp);
  const resultado = arred(t.entradas - t.saidas);

  // Saldo das contas correntes no fim do mês = saldo atual − movimentos depois dele.
  const [s] = await sql<{ saldo: number; depois: number }[]>`
    select (select coalesce(sum(saldo), 0) from contas where tipo = 'BANK' and papel = 'dia_a_dia') as saldo,
           (select coalesce(sum(t.valor), 0) from transacoes t join contas c on c.id = t.conta_id
             where c.tipo = 'BANK' and c.papel = 'dia_a_dia' and t.data >= ${prox}) as depois`;

  const cats = (await categoriasDoMes(comp)).filter((c) => c.atual > 0).sort((a, b) => b.atual - a.atual);
  const [fx] = await sql<{ pagos: number; ignorados: number; pendentes: number; total_pago: number }[]>`
    select count(*) filter (where status = 'pago')::int as pagos,
           count(*) filter (where status = 'ignorado')::int as ignorados,
           count(*) filter (where status = 'pendente')::int as pendentes,
           coalesce(sum(valor_real) filter (where status = 'pago'), 0) as total_pago
    from ocorrencias where competencia = ${comp}`;
  const orc = await situacaoOrcamentos(comp);
  const metas = await situacaoMetas();
  const [{ aportes }] = await sql<{ aportes: number }[]>`
    select coalesce(sum(valor), 0) as aportes from metas_aportes where data >= ${comp} and data < ${prox}`;

  const destaques: string[] = [];
  if (cats[0]) destaques.push(`Maior gasto: ${cats[0].nome} (${brl(cats[0].atual)}).`);
  const subiu = cats.filter((c) => c.media3 > 0).sort((a, b) => (b.atual - b.media3) - (a.atual - a.media3))[0];
  if (subiu && subiu.atual > subiu.media3 * 1.2) destaques.push(`${subiu.nome} subiu ${brl(subiu.atual - subiu.media3)} acima da média.`);
  const caiu = cats.filter((c) => c.media3 > 0).sort((a, b) => (a.atual - a.media3) - (b.atual - b.media3))[0];
  if (caiu && caiu.atual < caiu.media3 * 0.8) destaques.push(`${caiu.nome} ficou ${brl(caiu.media3 - caiu.atual)} abaixo da média.`);
  const estourados = orc.filter((o) => o.ativo && o.pct >= 100);
  if (estourados.length) destaques.push(`Orçamentos estourados: ${estourados.map((o) => o.nome).join(", ")}.`);
  if (fx.pendentes) destaques.push(`${fx.pendentes} fixo(s) ficaram sem pagamento encontrado.`);

  const dados = {
    competencia: comp,
    entradas: arred(t.entradas),
    saidas: arred(t.saidas),
    resultado,
    taxaPoupanca: t.entradas > 0 ? Math.round((resultado / t.entradas) * 1000) / 10 : null,
    saldoFinal: arred(s.saldo - s.depois),
    categorias: cats.slice(0, 10).map((c) => ({ nome: c.nome, cor: c.cor, total: arred(c.atual), media3: arred(c.media3) })),
    fixos: { pagos: fx.pagos, ignorados: fx.ignorados, pendentes: fx.pendentes, totalPago: arred(fx.total_pago) },
    orcamentos: orc.filter((o) => o.ativo).map((o) => ({ nome: o.nome, limite: o.valor, gasto: o.gasto, pct: o.pct })),
    metas: metas.filter((x) => x.ativo).map((x) => ({ nome: x.nome, atual: x.atual, alvo: x.valor_alvo, pct: x.pct })),
    aportesMetas: arred(aportes),
    destaques,
  };
  await sql`
    insert into fechamentos (competencia, dados) values (${comp}, ${sql.json(dados as never)})
    on conflict (competencia) do update set dados = excluded.dados, gerado_em = now()`;
  return dados;
}

/** No primeiro dia útil de uso de um mês novo, fecha o mês anterior (uma vez). */
export async function fecharMesAnteriorSeNecessario(): Promise<boolean> {
  const anterior = inicioMes(hojeISO(), -1);
  const [{ existe, temDados }] = await sql<{ existe: boolean; temDados: boolean }[]>`
    select exists (select 1 from fechamentos where competencia = ${anterior}) as existe,
           exists (select 1 from transacoes where data >= ${anterior} and data < ${inicioMes(anterior, 1)}) as "temDados"`;
  if (existe || !temDados) return false;
  await fecharMes(anterior);
  return true;
}
