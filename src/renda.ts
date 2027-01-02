// Salário nivelado com os dados do banco.
import { sql } from "./db.js";
import { contaNosTotais, noDiaADia } from "./filtros.js";
import { MINIMO_MESES, mesAtual, nivelarRenda, type MesRenda } from "./calculo-renda.js";
import { hojeISO, inicioMes } from "./datas.js";

const MESES_HISTORICO = 12;

export async function situacaoRenda() {
  const mes = inicioMes(hojeISO());
  const de = inicioMes(mes, -MESES_HISTORICO);
  const [linhas, [hist], [dividas]] = await Promise.all([
    // Estorno e Pix devolvido desfazem um gasto: diminuem as saídas em vez de virar renda.
    // Empréstimo recebido não é renda: contaria como ganho um dinheiro que precisa ser devolvido.
    sql<MesRenda[]>`
      select to_char(m, 'YYYY-MM-DD') as competencia,
             coalesce(sum(x.valor) filter (where x.valor > 0 and not x.emprestimo and not x.devolucao), 0) as entradas,
             coalesce(-sum(x.valor) filter (where x.valor < 0 or x.devolucao), 0) as saidas
      from generate_series(${de}::date, ${mes}::date, interval '1 month') m
      left join (
        select t.data, t.valor, coalesce(c.nome = 'Empréstimos' or 'loans' = any(c.categorias_pluggy), false) as emprestimo,
               (t.valor > 0 and t.descricao ~* '^(estorno|pix enviado devolvido)') as devolucao -- mesma regra de ehDevolucao
        from transacoes t left join categorias c on c.id = t.categoria_id
        where t.data >= ${de} and ${contaNosTotais()}) x on x.data >= m and x.data < m + interval '1 month'
      group by m order by m`,
    sql<{ primeira: string | null }[]>`select min(t.data) as primeira from transacoes t where ${noDiaADia()}`,
    sql<{ n: number }[]>`select count(*)::int as n from dividas where saldo > 0`,
  ]);
  // O mês em que o histórico começa costuma vir pela metade e pareceria um mês fraco.
  const primeira = hist.primeira;
  const comeco = !primeira ? mes : Number(primeira.slice(8, 10)) <= 3 ? inicioMes(primeira) : inicioMes(primeira, 1);
  const completos = linhas.filter((l) => l.competencia < mes && l.competencia >= comeco);
  const nivel = nivelarRenda(completos);
  return {
    mesesCompletos: completos.length, minimo: MINIMO_MESES, temDivida: dividas.n > 0, nivel,
    atual: nivel ? { competencia: mes, ...mesAtual(nivel.segura, linhas.find((l) => l.competencia === mes)?.entradas ?? 0) } : null,
  };
}
