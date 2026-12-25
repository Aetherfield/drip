-- Tests may be megabytes now, so what every page view needs of them is worked out once, when they are stored.
-- An open test longer than 2000 characters is cut on the page; the whole of it can be downloaded.
create function contest_samples(tests jsonb) returns jsonb language sql immutable parallel safe set search_path = pg_catalog as $$
  select coalesce(jsonb_agg(jsonb_build_object('n', n, 'in', left(t ->> 'in', 2000), 'out', left(t ->> 'out', 2000), 'cut', length(t ->> 'in') > 2000 or length(t ->> 'out') > 2000) order by n), '[]')
  from jsonb_array_elements(tests) with ordinality x(t, n) where t -> 'show' = 'true'
$$;
alter table contests add column total int generated always as (jsonb_array_length(tests)) stored;
alter table contests add column samples jsonb generated always as (contest_samples(tests)) stored;
