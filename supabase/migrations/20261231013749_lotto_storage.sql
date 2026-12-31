create table public.lotto_draws (
  draw integer primary key check (draw > 0),
  draw_date date,
  numbers smallint[] not null check (
    array_ndims(numbers) = 1 and cardinality(numbers) = 6
    and 1 <= all(numbers) and 45 >= all(numbers)
    and numbers[1] < numbers[2] and numbers[2] < numbers[3]
    and numbers[3] < numbers[4] and numbers[4] < numbers[5]
    and numbers[5] < numbers[6]
  ),
  bonus smallint not null check (bonus between 1 and 45 and not (bonus = any(numbers))),
  check (array_position(numbers, null) is null)
);

create table public.lotto_records (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (id ~ '^(new|legacy):[a-f0-9-]{32,64}$'),
  method text not null check (method in ('general', 'fixed_excluded', 'reduction', 'manual', 'legacy_unknown')),
  target_draw integer check (target_draw > 0),
  base_draw integer check (base_draw > 0),
  saved_at timestamptz,
  received_at timestamptz not null default now(),
  settings jsonb,
  weights jsonb,
  appearances jsonb,
  sets jsonb not null check (
    jsonb_typeof(sets) = 'array' and jsonb_array_length(sets) <= 1000
    and not jsonb_path_exists(sets, 'strict $[*] ? (@.type() != "object" || !exists(@.numbers))')
  ),
  archived_result jsonb,
  primary key (user_id, id)
);

create table public.lotto_deletions (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 150),
  deleted_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.lotto_draws enable row level security;
alter table public.lotto_records enable row level security;
alter table public.lotto_deletions enable row level security;

revoke all on public.lotto_draws, public.lotto_records, public.lotto_deletions from public, anon, authenticated;

grant select on public.lotto_draws to authenticated;
grant select, insert on public.lotto_records, public.lotto_deletions to authenticated;
grant select, insert, update on public.lotto_draws to service_role;
grant select on public.lotto_records, public.lotto_deletions to service_role;

create policy lotto_draws_read on public.lotto_draws for select to authenticated using (true);
create policy lotto_records_read on public.lotto_records for select to authenticated
  using ((select auth.uid()) = user_id);
create policy lotto_records_add on public.lotto_records for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy lotto_deletions_read on public.lotto_deletions for select to authenticated
  using ((select auth.uid()) = user_id);
create policy lotto_deletions_add on public.lotto_deletions for insert to authenticated
  with check ((select auth.uid()) = user_id);

create index lotto_records_user_draw on public.lotto_records (user_id, target_draw);

create view public.lotto_live_records with (security_invoker = true) as
select record.*
from public.lotto_records record
where not exists (
  select 1 from public.lotto_deletions deletion
  where deletion.user_id = record.user_id and deletion.id = record.id
);

create view public.lotto_set_results with (security_invoker = true) as
select record.user_id, record.id, record.method, record.target_draw, set_item.ordinality as set_number,
  set_item.value as saved_set, draw.numbers as winning, draw.bonus,
  case when draw.draw is not null then comparison.hits end as hits,
  case when draw.draw is not null then comparison.bonus_hit end as bonus_hit,
  case when draw.draw is null then null
    when comparison.hits = 6 then 1
    when comparison.hits = 5 and comparison.bonus_hit then 2
    when comparison.hits = 5 then 3
    when comparison.hits = 4 then 4
    when comparison.hits = 3 then 5
    else 0 end as prize
from public.lotto_live_records record
cross join lateral jsonb_array_elements(record.sets) with ordinality as set_item(value, ordinality)
left join public.lotto_draws draw on draw.draw = record.target_draw
cross join lateral (
  select count(distinct number)::integer as hits
  from unnest(draw.numbers) as wins(number)
  where (set_item.value -> 'numbers') @> jsonb_build_array(number)
) matches
cross join lateral (
  select matches.hits, (set_item.value -> 'numbers') @> jsonb_build_array(draw.bonus) as bonus_hit
) comparison;

create view public.lotto_method_totals with (security_invoker = true) as
select user_id, method, count(distinct id) as records, count(*) as sets,
  count(hits) as checked_sets, count(*) filter (where prize > 0) as winning_sets,
  avg(hits) as average_hits
from public.lotto_set_results
group by user_id, method;

revoke all on public.lotto_live_records, public.lotto_set_results, public.lotto_method_totals from public, anon, authenticated;
grant select on public.lotto_live_records, public.lotto_set_results, public.lotto_method_totals to authenticated, service_role;
