-- Papel de cada conta: só as do dia a dia entram no saldo disponível, nos totais, na projeção e no limite por dia.
--   dia_a_dia  = conta usada para receber e pagar (padrão)
--   reserva    = dinheiro guardado: aparece, mas não conta como disponível para gastar
--   acompanhar = só para consulta (ex.: conta de outra pessoa da família)
set search_path = financas;

alter table contas add column papel text not null default 'dia_a_dia'
  check (papel in ('dia_a_dia', 'reserva', 'acompanhar'));
