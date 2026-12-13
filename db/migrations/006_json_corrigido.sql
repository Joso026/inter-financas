-- Corrige campos jsonb gravados como texto dentro do JSON (ex.: "{\"a\":1}" em vez de {"a":1}).
-- Acontecia ao passar JSON.stringify(...) para o driver, que já serializa objetos para jsonb.
set search_path = financas;

update transacoes  set bruto    = (bruto    #>> '{}')::jsonb where jsonb_typeof(bruto)    = 'string';
update alertas     set detalhes = (detalhes #>> '{}')::jsonb where jsonb_typeof(detalhes) = 'string';
update fechamentos set dados    = (dados    #>> '{}')::jsonb where jsonb_typeof(dados)    = 'string';
