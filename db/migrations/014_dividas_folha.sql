-- Consignado: a parcela sai do salário antes de ele cair na conta, então não tem fixo nem pesa no limite por dia.
set search_path = financas;

alter table dividas add column desconto_folha boolean not null default false;
alter table dividas add constraint dividas_folha_sem_fixo check (not (desconto_folha and recorrente_id is not null));
