-- Fase 2: gastos e ganhos fixos, ocorrências mensais (conciliação) e sugestões ignoradas.
set search_path = financas;

create table recorrentes (
  id                serial primary key,
  tipo              text not null check (tipo in ('gasto', 'ganho')),
  nome              text not null,
  valor_previsto    numeric(14,2) not null check (valor_previsto > 0),
  frequencia        text not null default 'mensal' check (frequencia in ('mensal', 'anual')),
  dia               int not null check (dia between 1 and 31),
  mes               int check (mes between 1 and 12),          -- obrigatório quando anual
  categoria_id      int references categorias(id) on delete set null,
  padrao_descricao  text,                                       -- texto para achar o lançamento no extrato
  tolerancia_pct    int not null default 15 check (tolerancia_pct between 0 and 100),
  conta_id          text references contas(id) on delete set null,
  inicio            date not null default date_trunc('month', current_date)::date,
  fim               date,
  ativo             boolean not null default true,
  observacao        text,
  criado_em         timestamptz not null default now(),
  check (frequencia = 'mensal' or mes is not null)
);

create table ocorrencias (
  id               bigserial primary key,
  recorrente_id    int not null references recorrentes(id) on delete cascade,
  competencia      date not null,                                -- 1º dia do mês
  vencimento       date not null,
  valor_previsto   numeric(14,2) not null,
  transacao_id     text references transacoes(id) on delete set null,
  valor_real       numeric(14,2),
  status           text not null default 'pendente' check (status in ('pendente', 'pago', 'ignorado')),
  manual           boolean not null default false,               -- definido pelo usuário: a conciliação automática não mexe
  atualizado_em    timestamptz not null default now(),
  unique (recorrente_id, competencia)
);
create unique index ocorrencias_transacao_uq on ocorrencias (transacao_id) where transacao_id is not null;
create index ocorrencias_competencia_idx on ocorrencias (competencia);

alter table transacoes
  add constraint transacoes_recorrente_fk foreign key (recorrente_id) references recorrentes(id) on delete set null;

create table sugestoes_ignoradas (
  chave      text primary key,
  criado_em  timestamptz not null default now()
);

-- Chave de deduplicação para alertas que não dependem de uma transação (ex.: fixo atrasado).
alter table alertas add column chave text;
create unique index alertas_chave_uq on alertas (chave) where chave is not null;

alter table recorrentes          enable row level security;
alter table ocorrencias          enable row level security;
alter table sugestoes_ignoradas  enable row level security;
