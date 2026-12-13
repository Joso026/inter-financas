-- A Pluggy também envia "Mutual funds" (fundos de investimento). Mapeia para Investimentos se ninguém mapeou ainda.
set search_path = financas;

update categorias
set categorias_pluggy = array_append(categorias_pluggy, 'mutual funds')
where nome = 'Investimentos'
  and not exists (select 1 from categorias where 'mutual funds' = any(categorias_pluggy));
