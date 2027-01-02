// Limite por dia e contas a vencer, com os dados do banco. Painel e widget usam esta mesma função.
import { sql } from "./db.js";
import { parcelasFuturas } from "./analise.js";
import { garantirOcorrencias } from "./fixos.js";
import { calcularLimite, contasAVencer, fimDoMes, type Compromisso, type EntradaLimite } from "./calculo-limite.js";
import { hojeISO, inicioMes, somarDias } from "./datas.js";

const JANELA_VENCER = 7;      // dias mostrados em "contas a vencer"
const DIAS_ATRASO_ANTERIOR = 10; // conta do mês passado ainda sem pagamento: depois disso deve ser só falha de conciliação

const arred = (v: number) => Math.round(v * 100) / 100;

export async function dadosLimite(): Promise<EntradaLimite> {
  const hoje = hojeISO();
  const mes = inicioMes(hoje);
  const ate = [fimDoMes(hoje), somarDias(hoje, JANELA_VENCER)].sort()[1];
  await garantirOcorrencias();
  const [contas, compromissos, { porMes }, [desafio]] = await Promise.all([
    sql<{ tipo: string; saldo: number }[]>`select tipo, saldo from contas where papel = 'dia_a_dia'`,
    sql<Compromisso[]>`
      select o.id::int as id, r.nome, r.tipo, o.vencimento, o.valor_previsto as valor
      from ocorrencias o join recorrentes r on r.id = o.recorrente_id
      where o.status = 'pendente' and o.vencimento <= ${ate}
        and (o.competencia >= ${mes} or o.vencimento >= ${somarDias(hoje, -DIAS_ATRASO_ANTERIOR)})
      order by o.vencimento, o.id`,
    parcelasFuturas(),
    // Mesma conta da tela do Desafio: meta − guardado no mês, sem passar do que falta no desafio inteiro.
    sql<{ falta: number }[]>`
      select greatest(0, least(
        d.meta_mensal - coalesce(sum(p.valor) filter (where p.feito_em >= ${mes} and p.feito_em < ${inicioMes(hoje, 1)}), 0),
        coalesce(sum(p.valor) filter (where p.feito_em is null), 0))) as falta
      from desafios d left join desafios_depositos p on p.desafio_id = d.id
      where d.id = (select min(id) from desafios) and d.meta_mensal is not null
      group by d.id`,
  ]);
  const somaTipo = (tipo: string) => arred(contas.filter((c) => c.tipo === tipo).reduce((s, c) => s + c.saldo, 0));
  return {
    hoje,
    saldo: somaTipo("BANK"),
    compromissos,
    parcelas: porMes.find((p) => p.competencia === mes)?.total ?? 0,
    fatura: Math.max(0, somaTipo("CREDIT")),
    faltaDesafio: desafio?.falta ?? 0,
  };
}

export async function situacaoLimite() {
  const dados = await dadosLimite();
  return {
    hoje: dados.hoje,
    limite: calcularLimite(dados),
    proximas: contasAVencer(dados.hoje, dados.saldo, dados.compromissos, JANELA_VENCER),
  };
}
