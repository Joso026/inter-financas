-- Tentativas de login no painel hospedado (para bloquear força bruta).
set search_path = financas;

create table tentativas_login (
  id         bigserial primary key,
  ip         text not null,
  sucesso    boolean not null,
  criado_em  timestamptz not null default now()
);
create index tentativas_login_ip_idx on tentativas_login (ip, criado_em desc);

alter table tentativas_login enable row level security;
