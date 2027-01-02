-- Dívidas cadastradas à mão, para o plano de quitação. O painel só calcula: não paga nem negocia nada.
set search_path = financas;

create table dividas (
  id             serial primary key,
  nome           text not null,
  saldo          numeric(14,2) not null check (saldo >= 0),          -- valor para quitar hoje
  juros_mes      numeric(7,4) check (juros_mes between 0 and 100),   -- % ao mês; null = ainda não sabe
  parcela        numeric(14,2) not null default 0 check (parcela >= 0), -- pagamento mensal combinado
  atrasada       boolean not null default false,
  recorrente_id  int references recorrentes(id) on delete set null,  -- fixo que já representa a parcela
  observacao     text,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now()
);

alter table dividas enable row level security;
