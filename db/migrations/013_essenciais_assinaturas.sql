-- Reserva em meses (gastos essenciais) e decisões sobre assinaturas.
set search_path = financas;

alter table categorias add column essencial boolean not null default false;
update categorias set essencial = true
  where nome in ('Mercado', 'Moradia', 'Contas da casa', 'Saúde', 'Transporte');

-- Só a decisão fica gravada; a lista de assinaturas sai do extrato. `chave` = início da descrição (chaveDescricao).
create table assinaturas (
  chave        text primary key,
  decisao      text not null check (decisao in ('manter', 'cancelar', 'nao_e')),
  decidido_em  date not null
);
alter table assinaturas enable row level security;
