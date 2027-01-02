-- Vários bancos: contas vindas da Pluggy ou de extrato em arquivo, apelido, e avisos de conexões que falharam.
set search_path = financas;

alter table contas add column origem text not null default 'pluggy' check (origem in ('pluggy', 'arquivo'));
alter table contas add column apelido text;        -- nome escolhido na tela; a sincronização não mexe
alter table contas add column extrato_ate date;    -- último dia coberto pelos extratos importados

alter table sincronizacoes add column avisos text; -- sincronização parcial: o que ficou de fora

-- Pares que parecem transferência entre contas e a pessoa disse que não são.
create table transferencias_ignoradas (
  saida_id    text not null references transacoes(id) on delete cascade,
  entrada_id  text not null references transacoes(id) on delete cascade,
  primary key (saida_id, entrada_id)
);
alter table transferencias_ignoradas enable row level security;
