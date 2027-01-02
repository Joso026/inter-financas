// Condições SQL compartilhadas: o que entra nos totais de entradas, saídas e médias.
// Um lugar só, para painel, projeção, widget e fechamento nunca discordarem.
import { sql } from "./db.js";

/** Lançamento de uma conta do dia a dia. Exige o alias `t` (transacoes). */
export const noDiaADia = () => sql`t.conta_id in (select id from contas where papel = 'dia_a_dia')`;

/**
 * A categoria do lançamento conta como gasto ou ganho? Exige os aliases `t` e `c` (categorias, left join).
 * Pagar a fatura só fica de fora quando o cartão está conectado: aí as compras já contam uma a uma.
 * Sem cartão conectado, o pagamento da fatura é o único registro desse gasto.
 */
export const categoriaConta = () => sql`(
  not coalesce(c.ignorar_em_totais, false)
  or (t.valor < 0 and 'credit card payment' = any(c.categorias_pluggy)
      and not exists (select 1 from contas where tipo = 'CREDIT' and papel = 'dia_a_dia')))`;

/** Entra nos totais: conta do dia a dia e categoria que conta. Aliases `t` e `c`. */
export const contaNosTotais = () => sql`(${noDiaADia()} and ${categoriaConta()})`;
