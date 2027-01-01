-- Desafio sem calendário: os depósitos podem ser feitos em qualquer dia e em qualquer ordem.
-- feito_em continua: é o dia em que o depósito foi marcado, usado na meta e na análise por mês.
set search_path = financas;

alter table desafios_depositos drop column data;
alter table desafios add column meta_mensal numeric(14,2) check (meta_mensal > 0);   -- null = sem meta
