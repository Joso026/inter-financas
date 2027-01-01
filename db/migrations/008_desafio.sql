-- Desafio dos depósitos (planilha "Desafio dos depósitos 2027"): 140 depósitos de R$ 1 a R$ 140,
-- às segundas, quartas e sextas, a partir de 01/01/2027. Total: R$ 9.870.
set search_path = financas;

create table desafios (
  id         serial primary key,
  nome       text not null,
  criado_em  timestamptz not null default now()
);

create table desafios_depositos (
  id          serial primary key,
  desafio_id  int not null references desafios(id) on delete cascade,
  numero      int not null,
  data        date not null,                              -- dia previsto
  valor       numeric(14,2) not null check (valor > 0),
  feito_em    date,                                       -- null = ainda não depositado
  unique (desafio_id, numero)
);

alter table desafios            enable row level security;
alter table desafios_depositos  enable row level security;

with recursive novo as (
  insert into desafios (nome) values ('Desafio dos 140 depósitos') returning id
), dias (numero, data) as (
  select 1, date '2027-01-01'
  union all
  select numero + 1, data + case when extract(isodow from data) = 5 then 3 else 2 end   -- sexta pula para segunda
  from dias where numero < 140
)
insert into desafios_depositos (desafio_id, numero, data, valor)
select novo.id, dias.numero, dias.data, dias.numero from novo cross join dias order by dias.numero;
