-- Schema próprio, fora da Data API do Supabase. Só o servidor local (usuário postgres) acessa.
create schema if not exists financas;
revoke all on schema financas from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on schema financas from anon, authenticated';
  end if;
end $$;

set search_path = financas;

create table contas (
  id                text primary key,            -- id da conta na Pluggy
  item_id           text not null,
  tipo              text not null check (tipo in ('BANK', 'CREDIT')),
  subtipo           text,
  nome              text not null,
  numero            text,
  moeda             text not null default 'BRL',
  saldo             numeric(14,2) not null default 0,
  limite            numeric(14,2),
  limite_disponivel numeric(14,2),
  atualizado_em     timestamptz not null default now()
);

create table categorias (
  id                 serial primary key,
  nome               text not null unique,
  tipo               text not null check (tipo in ('gasto', 'ganho', 'ambos')),
  cor                text not null default '#8a8a8a',
  icone              text,
  pai_id             int references categorias(id) on delete set null,
  categorias_pluggy  text[] not null default '{}',  -- nomes de categoria Pluggy (minúsculos) mapeados aqui
  ignorar_em_totais  boolean not null default false, -- ex.: pagamento de fatura, transferência entre contas próprias
  sistema            boolean not null default false,
  criado_em          timestamptz not null default now()
);

create table transacoes (
  id                  text primary key,            -- id da transação na Pluggy
  conta_id            text not null references contas(id) on delete cascade,
  data                date not null,
  descricao           text not null,
  valor               numeric(14,2) not null,      -- negativo = saída, positivo = entrada
  tipo                text not null check (tipo in ('DEBIT', 'CREDIT')),
  status              text,
  categoria_pluggy    text,
  categoria_pluggy_id text,
  categoria_id        int references categorias(id) on delete set null,
  categoria_manual    boolean not null default false,
  parcela_atual       int,
  parcelas_total      int,
  recorrente_id       int,                         -- FK criada na fase 2
  bruto               jsonb,
  criado_em           timestamptz not null default now(),
  atualizado_em       timestamptz not null default now()
);
create index transacoes_conta_data_idx on transacoes (conta_id, data desc);
create index transacoes_data_idx on transacoes (data desc);
create index transacoes_categoria_idx on transacoes (categoria_id);

create table regras (
  id            serial primary key,
  padrao        text not null,
  modo          text not null default 'contem' check (modo in ('contem', 'comeca', 'regex')),
  conta_id      text references contas(id) on delete cascade,
  valor_min     numeric(14,2),                      -- compara com o valor absoluto
  valor_max     numeric(14,2),
  categoria_id  int not null references categorias(id) on delete cascade,
  prioridade    int not null default 100,           -- menor = avaliada primeiro
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now()
);

create table alertas (
  id            bigserial primary key,
  tipo          text not null default 'gasto_novo',
  transacao_id  text references transacoes(id) on delete cascade,
  titulo        text not null,
  valor         numeric(14,2),
  detalhes      jsonb not null default '{}',
  lido          boolean not null default false,
  criado_em     timestamptz not null default now()
);
create index alertas_criado_idx on alertas (criado_em desc);
create unique index alertas_tipo_transacao_uq on alertas (tipo, transacao_id) where transacao_id is not null;

create table sincronizacoes (
  id           bigserial primary key,
  inicio       timestamptz not null default now(),
  fim          timestamptz,
  novas        int not null default 0,
  atualizadas  int not null default 0,
  erro         text
);

-- RLS ligado e sem policies: ninguém além do dono (postgres) lê ou escreve.
alter table contas          enable row level security;
alter table categorias      enable row level security;
alter table transacoes      enable row level security;
alter table regras          enable row level security;
alter table alertas         enable row level security;
alter table sincronizacoes  enable row level security;
