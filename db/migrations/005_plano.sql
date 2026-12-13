-- Fase 4: orçamentos por categoria, metas com aportes e fechamentos mensais.
set search_path = financas;

create table orcamentos (
  categoria_id  int primary key references categorias(id) on delete cascade,
  valor         numeric(14,2) not null check (valor > 0),   -- limite mensal
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now()
);

create table metas (
  id           serial primary key,
  nome         text not null,
  valor_alvo   numeric(14,2) not null check (valor_alvo > 0),
  prazo        date,
  tipo         text not null default 'outra' check (tipo in ('reserva', 'outra')),
  ativo        boolean not null default true,
  observacao   text,
  criado_em    timestamptz not null default now()
);

create table metas_aportes (
  id          bigserial primary key,
  meta_id     int not null references metas(id) on delete cascade,
  data        date not null default current_date,
  valor       numeric(14,2) not null,                       -- negativo = retirada
  observacao  text,
  criado_em   timestamptz not null default now()
);
create index metas_aportes_meta_idx on metas_aportes (meta_id, data);

create table fechamentos (
  competencia  date primary key,                            -- 1º dia do mês fechado
  gerado_em    timestamptz not null default now(),
  dados        jsonb not null
);

alter table orcamentos     enable row level security;
alter table metas          enable row level security;
alter table metas_aportes  enable row level security;
alter table fechamentos    enable row level security;
