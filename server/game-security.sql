-- Apply after cloud-save-protection.sql and friends.sql. No Auth configuration changes.
begin;
set local lock_timeout = '3s';
create schema if not exists ro_guard;
revoke all on schema ro_guard from public, anon, authenticated;

-- Only positive gains and new invitations write quota state. A gain outlier
-- is advisory. An invitation quota still prevents the invitation.
create table if not exists ro_guard.budgets (
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  remaining numeric not null,
  sampled timestamptz not null,
  primary key (owner_id, kind)
);
revoke all on ro_guard.budgets from public, anon, authenticated;

create or replace function ro_guard.charge(player uuid, bucket text, cost bigint,
  capacity integer, per_minute integer, starting integer default null)
returns void language plpgsql set search_path = '' as $$
declare
  moment timestamptz := clock_timestamp();
  available numeric;
begin
  if cost is null or cost <= 0 then return; end if;
  -- Serialised by the cloud row for saves, and the unique index for invitations.
  insert into ro_guard.budgets values (player, bucket, coalesce(starting, capacity), moment)
    on conflict do nothing;
  select least(capacity, remaining + greatest(0,extract(epoch from moment - sampled)) * per_minute / 60)
    into available from ro_guard.budgets where owner_id=player and kind=bucket for update;
  if cost > available then
    if bucket = 'invite' then raise sqlstate 'PT429' using message='Too many invitations'; end if;
    raise sqlstate 'PT422' using message='Unexpected asset gain';
  end if;
  update ro_guard.budgets set remaining=round(available-cost,4), sampled=moment
    where owner_id=player and kind=bucket;
end;
$$;

create or replace function ro_guard.invite() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform ro_guard.charge(new.requested_by, 'invite', 1, 10, 2);
  return new;
end;
$$;
create or replace trigger ro_new_invite after insert on public.ro_game_friendships
  for each row execute function ro_guard.invite();

create or replace function ro_guard.amount(v jsonb, maximum integer, minimum integer default 0)
returns integer immutable language plpgsql as $$
begin
  if v is null then return minimum; end if;
  if jsonb_typeof(v) <> 'number' or v::numeric not between minimum and maximum
      or trunc(v::numeric) <> v::numeric then
    raise sqlstate 'PT422' using message='Invalid asset amount';
  end if;
  return v::integer;
end;
$$;

-- Registry from the released gear and card definitions. Keep in sync with
-- the catalog check in tests/game-guard.test.mjs before publishing new items.
create or replace function ro_guard.registry(gear boolean) returns integer[]
language plpgsql immutable set search_path = '' as $$
declare
  items constant integer[] := '{1101,1104,1105,1107,1108,1110,1117,1118,1124,1125,1126,1127,1128,1131,1133,1135,1138,1152,1158,1163,1166,1189,1201,1202,1207,1208,1209,1210,1213,1214,1216,1217,1218,1219,1220,1221,1222,1228,1234,1250,1252,1253,1254,1256,1258,1261,1262,1265,1277,1301,1302,1304,1309,1351,1352,1355,1370,1377,1402,1405,1407,1408,1409,1413,1416,1452,1460,1461,1466,1477,1479,1501,1502,1504,1505,1506,1508,1511,1513,1517,1518,1519,1524,1525,1528,1530,1550,1553,1555,1557,1558,1601,1602,1604,1607,1610,1612,1613,1648,1663,1701,1702,1704,1707,1708,1710,1711,1718,1722,1724,1734,1801,1803,1805,1806,1809,1812,1813,1901,1905,1909,1913,1950,1954,1958,1964,2101,2102,2103,2104,2107,2108,2110,2114,2115,2116,2124,2201,2205,2207,2209,2211,2212,2213,2214,2220,2221,2226,2227,2234,2235,2244,2245,2246,2247,2248,2250,2251,2252,2253,2254,2255,2256,2257,2260,2262,2263,2264,2265,2268,2272,2274,2275,2276,2277,2280,2282,2285,2286,2287,2288,2289,2291,2292,2296,2297,2298,2299,2301,2302,2303,2304,2305,2306,2307,2308,2311,2314,2316,2320,2321,2322,2323,2324,2328,2329,2330,2333,2335,2336,2337,2353,2355,2357,2359,2367,2399,2402,2403,2404,2405,2406,2410,2411,2418,2419,2420,2424,2502,2503,2504,2505,2506,2507,2509,2511,2515,2526,2527,2553,2603,2604,2605,2607,2608,2609,2610,2614,2615,2616,2617,2619,2620,2623,2625,2626,2627,2629,2630,2666,2678,2679,2700,2708,2715,2986,5008,5010,5012,5013,5017,5019,5035,5038,5046,5087,5088,5089,5090,5113,5167,13001,13006,13007,13011,13030,13046,13101,13104,13150,13151,13152,13156,13160,13301,13303,13420,13435,18677,18713,18725,18753,18893,20813,22847,28560}';
  cards constant integer[] := '{4001,4002,4003,4004,4006,4007,4008,4009,4010,4012,4014,4015,4016,4017,4019,4020,4021,4022,4023,4024,4025,4026,4027,4028,4029,4030,4033,4034,4035,4037,4038,4040,4041,4044,4047,4048,4049,4052,4054,4055,4060,4061,4066,4069,4073,4074,4075,4077,4079,4080,4084,4085,4086,4089,4090,4091,4093,4094,4095,4098,4100,4102,4103,4109,4110,4111,4113,4114,4115,4117,4118,4120,4122,4123,4125,4127,4128,4129,4131,4133,4136,4137,4140,4142,4143,4144,4146,4147,4155,4156,4157,4159,4166,4168,4169,4172,4174,4178,4179,4183,4185,4187,4190,4194,4195,4196,4197,4199,4204,4206,4210,4211,4212,4217,4221,4222,4224,4225,4227,4229,4235,4239,4243,4244,4251,4253,4255,4256,4259,4266,4268,4275,4277,4283,4287,4290,4291,4292,4293,4296,4297,4299,4301,4303,4306,4313,4314,4318,4322,4323,4324,4328,4329,4330,4372,4375,4378,4379,4380,4381,4382,4383,4384,4385,4386,4415,4417,4524,4525,4625,4626,94147,94148,95061,95062,95063,95064,95065,95092,95093,95101,95102,300297}';
begin
  return case when gear then items else cards end;
end;
$$;

-- Unsettled loot is checked before it can be restored on another device.
-- The actual credit to the stash is still subject to the gain limits.
create or replace function ro_guard.check_run(run jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare
  items constant integer[] := ro_guard.registry(true);
  cards constant integer[] := ro_guard.registry(false);
begin
  if jsonb_typeof(run) <> 'object' or jsonb_array_length(run->'runLoot') > 1000
      or jsonb_array_length(run->'runCards') > 1000
      or jsonb_array_length(run->'runEggs') > 1000 or jsonb_array_length(run->'runJewels') > 1000
      or exists(select from jsonb_array_elements(run->'runLoot') g
        where not ro_guard.amount(g->'id',9999999)=any(items)
          or ro_guard.amount(g->'quality',5)>5 or ro_guard.amount(g->'ilvl',99)>99
          or ro_guard.amount(g->'tier',99)>99)
      or exists(select from jsonb_array_elements_text(run->'runCards') c
        where c is null or c !~ '^[1-9][0-9]{0,6}$' or not c::integer=any(cards)) then
    raise sqlstate 'PT422' using message='Invalid run rewards';
  end if;
end;
$$;

-- Preserve the existing key set and include the exact mixed-case stat
-- and basic-attack recipes emitted by the game's jewel encoder.
create or replace function ro_guard.jewel_pattern() returns text
language sql immutable set search_path = '' as $$
  select '^([a-z]\.[a-z0-9_]{1,64}(\.[a-z0-9_]{1,32})?|o\.critDmg'
      || '|r\.basic-(swordsman|mage|archer|acolyte|thief|merchant)'
      || '|y\.basic-((swordsman|thief|merchant)\.(haste|reach)|(mage|archer)\.(haste|pierce)|acolyte\.(haste|reach|pierce)))\.[0-4]$'
$$;

create or replace function ro_guard.inventory(doc jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  items constant integer[] := ro_guard.registry(true);
  cards constant integer[] := ro_guard.registry(false);
  rare_items constant integer[] := '{1124,1131,1133,1138,1222,1261,1262,1265,1304,1370,1413,1466,1528,1530,1557,1558,1613,1722,1734,1812,1813,1913,1964,2107,2108,2115,2254,2255,2256,2282,2311,2353,2357,2367,2410,2418,2419,2507,2515,2614,2629,2630,2678,2679,5013,5038,13001,13156,13160,13303,13435}';
  rare_cards constant integer[] := '{4109,4113,4122,4127,4133,4142,4146,4166,4169,4185,4187,4194,4196,4204,4206,4222,4229,4235,4243,4244,4251,4253,4268,4275,4277,4293,4297,4299,4303,4313,4318,4323,4324,4329,4378,4379,4380,4381,4382,4383,4384,4385,4386,4415,4417,4625,4626,95101,95102}';
  jewel constant text := ro_guard.jewel_pattern();
  account jsonb;
  gear jsonb := '[]';
  stock jsonb := '{}';
  entry record;
  kind text;
  id integer;
  amount integer;
  rare integer := 0;
  gear_ids jsonb;
  upgrades bigint;
  n bigint;
  entries integer := 0;
  invalid boolean;
begin
  -- Include older per-character stashes as well as the shared stash.
  for account in select coalesce(doc->'ro-survivors.account.v1','{}')
    union all select c from jsonb_array_elements(doc->'ro-survivors.characters.v1') c
        where c ?| array['inventory','kafra','dust','cards','materials','jewels']
  loop
    if jsonb_typeof(account) <> 'object' then raise sqlstate 'PT422' using message='Invalid stash'; end if;
    gear := gear || coalesce(account->'inventory','[]');
    if jsonb_typeof(coalesce(account->'inventory','[]')) <> 'array' or jsonb_array_length(gear)>5000 then
      raise sqlstate 'PT422' using message='Invalid inventory';
    end if;
    foreach kind in array array['kafra','dust'] loop
      amount := ro_guard.amount(account->kind,100000000);
      stock := stock || jsonb_build_object(kind,coalesce((stock->>kind)::integer,0)+amount);
    end loop;
    foreach kind in array array['cards','jewels','materials'] loop
      for entry in select * from jsonb_each(account->kind) loop
        entries := entries+1;
        if entries > 1500 then raise sqlstate 'PT422' using message='Too many stash entries'; end if;
        amount := ro_guard.amount(entry.value,100000);
        if kind='jewels' then
          if entry.key !~ jewel then raise sqlstate 'PT422' using message='Invalid jewel'; end if;
        else
          if entry.key !~ '^[1-9][0-9]{0,6}$' then raise sqlstate 'PT422' using message='Invalid item'; end if;
          id := entry.key::integer;
          if kind='cards' then
            if not id=any(cards) then raise sqlstate 'PT422' using message='Unknown card'; end if;
            if id=any(rare_cards) then rare:=rare+amount; end if;
          end if;
        end if;
        entry.key := kind||'.'||entry.key;
        stock := stock || jsonb_build_object(entry.key,coalesce((stock->>entry.key)::integer,0)+amount);
      end loop;
    end loop;
  end loop;
  select count(*), jsonb_object_agg(g->>'uid',g->'itemId'),
    coalesce(sum(ro_guard.amount(g->'refine',10)),0),
    count(*) filter (where (g->>'itemId')::integer=any(rare_items) or ro_guard.amount(g->'quality',5)>=4),
    bool_or(jsonb_typeof(g->'uid') is distinct from 'string' or length(g->>'uid') not between 1 and 96
      or not ro_guard.amount(g->'itemId',9999999)=any(items)
      or ro_guard.amount(g->'quality',5)>5 or ro_guard.amount(g->'tier',99)>99 or ro_guard.amount(g->'ilvl',99)>99
      or jsonb_typeof(g->'cards') is distinct from 'array' or jsonb_array_length(g->'cards')>4
      or exists(select from jsonb_array_elements(g->'cards') x where x <> 'null' and not ro_guard.amount(x,9999999)=any(cards))
      or jsonb_array_length(g->'jewels')>4
      or exists(select from jsonb_array_elements_text(g->'jewels') x where x !~ jewel)
      or jsonb_array_length(g->'affixes')>8
      or exists(select from jsonb_array_elements(g->'affixes') x where jsonb_typeof(x->'value') is distinct from 'number'
           or abs((x->>'value')::numeric)>1000))
    into n,gear_ids,upgrades,amount,invalid from jsonb_array_elements(gear) g;
  if invalid or n <> (select count(*) from jsonb_object_keys(gear_ids)) then
    raise sqlstate 'PT422' using message='Invalid or duplicated gear';
  end if;
  -- Count socketed cards too, so moving cards between gear and the stash
  -- cannot create fresh allowance or consume the player's gain budget.
  for entry in select card, count(*) as qty from jsonb_array_elements(gear) g,
     jsonb_array_elements_text(g->'cards') card where card is not null group by card
  loop
    kind := 'cards.'||entry.card;
    stock := stock || jsonb_build_object(kind,coalesce((stock->>kind)::integer,0)+entry.qty);
    if entry.card::integer=any(rare_cards) then rare:=rare+entry.qty; end if;
  end loop;
  return jsonb_build_object('stock',stock,'ids',coalesce(gear_ids,'{}'),'rare',rare+amount,'refine',upgrades);
exception when data_exception then
  raise sqlstate 'PT422' using message='Invalid asset format';
end;
$$;

-- A replacement ticket exists only inside one RPC transaction. Other sessions
-- cannot see an uncommitted ticket and no ticket survives a commit or rollback.
create table if not exists ro_guard.replacements (
  owner_id uuid not null,
  revision uuid not null,
  primary key (owner_id, revision)
);
revoke all on ro_guard.replacements from public, anon, authenticated;

create table if not exists ro_guard.save_rejections (
  id bigint generated always as identity primary key,
  rejected_at timestamptz not null default clock_timestamp(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  player_id text,
  operation text not null,
  reason text not null,
  equipment jsonb not null default '[]'::jsonb
);
-- Rows written before the policy change really were rejected.
alter table ro_guard.save_rejections add column if not exists outcome text not null default 'rejected'
  check (outcome in ('warning','rejected'));
create index if not exists save_rejections_owner_recent on ro_guard.save_rejections(owner_id,id desc);
alter table ro_guard.save_rejections enable row level security;
revoke all on ro_guard.save_rejections, ro_guard.save_rejections_id_seq from public,anon,authenticated;

create or replace function ro_guard.record_save_event(actor uuid, operation text, reason text, candidate jsonb, outcome text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  previous jsonb;
  evidence jsonb := '[]';
  player text;
begin
  select handle into player from public.ro_player_profiles where owner_id=actor;
  if to_regprocedure('ro_guard.rejection_equipment(jsonb,jsonb,text)') is not null and reason in ('Invalid or duplicated gear','Gear identity changed','Invalid asset amount',
                'Invalid asset format','Invalid run rewards','Invalid save format') then
    begin
      select save->'data' into previous from public.ro_cloud_saves where owner_id=actor;
      evidence := ro_guard.rejection_equipment(candidate->'data',previous,reason);
    exception when others then
      -- Failure to describe a particular item must not change the decision.
      raise warning 'RO save diagnostic unavailable (%)',sqlstate;
    end;
  end if;

  begin
    insert into ro_guard.save_rejections(owner_id,player_id,operation,reason,equipment,outcome)
      values(actor,player,operation,reason,evidence,outcome);
    delete from ro_guard.save_rejections where id in (
      select id from ro_guard.save_rejections where owner_id=actor order by id desc offset 100
    );
  exception when others then
    raise warning 'RO save audit unavailable (%)',sqlstate;
  end;
end;
$$;

-- Gameplay ranges are advisory. A structurally unusable backup must never
-- replace the last good revision. Validate the candidate, not its predecessor.
create or replace function ro_guard.check_backup_shape(candidate jsonb)
returns void language plpgsql immutable set search_path = '' as $$
declare
  doc jsonb := candidate->'data';
  chars jsonb := doc->'ro-survivors.characters.v1';
  stash jsonb;
  field text;
  run jsonb;
begin
  if (candidate->>'format'='ro-survivors-save' and candidate->'version'='1'::jsonb
      and jsonb_typeof(doc)='object' and jsonb_typeof(chars)='array') is not true
      or octet_length(candidate::text)>16777216 then
    raise sqlstate 'PT422' using message='Invalid save format';
  end if;
  -- Match the client's JSON reviver, including nested map keys. Numeric
  -- diagnostics must not let a previously rejected unsafe key through.
  if candidate::text ~ '"(__proto__|constructor|prototype)":' then
    raise sqlstate 'PT422' using message='Invalid save format';
  end if;
  if jsonb_array_length(chars)>15 then
    raise sqlstate 'PT422' using message='Invalid character count';
  end if;
  if exists(select from jsonb_array_elements(chars) c
    where jsonb_typeof(c->'id') is distinct from 'string' or c->>'id' !~ '^[a-zA-Z0-9_-]{1,40}$'
      or jsonb_typeof(c->'slot') is distinct from 'number' or c->>'slot' !~ '^([0-9]|1[0-4])$'
      or jsonb_typeof(c->'level')<>'number' or jsonb_typeof(c->'jobLevel')<>'number'
      or jsonb_typeof(c->'look')<>'object' or jsonb_typeof(c->'record')<>'object'
      or jsonb_typeof(c->'equipped')<>'object' or jsonb_typeof(c->'stagesCleared')<>'array')
    or (select count(*)<>count(distinct c->>'id') or count(*)<>count(distinct c->>'slot')
        from jsonb_array_elements(chars) c) then
    raise sqlstate 'PT422' using message='Invalid character';
  end if;
  for stash in select coalesce(doc->'ro-survivors.account.v1','{}')
    union all select c from jsonb_array_elements(chars) c
      where c ?| array['inventory','kafra','dust','cards','materials','jewels','unlocks']
  loop
    if jsonb_typeof(stash)<>'object' or jsonb_typeof(stash->'inventory')<>'array'
        or jsonb_typeof(stash->'unlocks')<>'array' or jsonb_typeof(stash->'kafra')<>'number'
        or jsonb_typeof(stash->'dust')<>'number' then
      raise sqlstate 'PT422' using message='Invalid stash';
    end if;
    foreach field in array array['cards','jewels','materials'] loop
      if jsonb_typeof(stash->field)<>'object' or exists(
          select from jsonb_each(stash->field) where jsonb_typeof(value)<>'number') then
        raise sqlstate 'PT422' using message='Invalid stash';
      end if;
    end loop;
    if exists(select from jsonb_array_elements(stash->'inventory') g
      where jsonb_typeof(g->'uid') is distinct from 'string' or length(g->>'uid') not between 1 and 96
        or jsonb_typeof(g->'itemId') is distinct from 'number'
        or jsonb_typeof(g->'cards') is distinct from 'array'
        or jsonb_typeof(g->'jewels')<>'array' or jsonb_typeof(g->'affixes')<>'array'
        or jsonb_typeof(g->'quality')<>'number' or jsonb_typeof(g->'refine')<>'number'
        or jsonb_typeof(g->'tier')<>'number' or jsonb_typeof(g->'ilvl')<>'number'
        or exists(select from jsonb_array_elements(g->'cards') c where jsonb_typeof(c) not in ('number','null'))
        or exists(select from jsonb_array_elements(g->'jewels') j where jsonb_typeof(j) not in ('string','null'))
        or exists(select from jsonb_array_elements(g->'affixes') a where jsonb_typeof(a->'value') is distinct from 'number'))
    then raise sqlstate 'PT422' using message='Invalid inventory'; end if;
  end loop;
  for run in select value from jsonb_each(doc) where key like 'ro-survivors.run.v1.%' loop
    if jsonb_typeof(run)<>'object' or jsonb_typeof(run->'runLoot') is distinct from 'array'
        or jsonb_typeof(run->'runCards') is distinct from 'array'
        or jsonb_typeof(run->'runEggs')<>'array' or jsonb_typeof(run->'runJewels')<>'array'
        or exists(select from jsonb_array_elements(run->'runLoot') g
          where jsonb_typeof(g->'id') is distinct from 'number' or jsonb_typeof(g->'quality')<>'number'
          or jsonb_typeof(g->'ilvl')<>'number' or jsonb_typeof(g->'tier')<>'number')
        or exists(select from jsonb_array_elements(run->'runCards') c where jsonb_typeof(c)<>'number')
    then raise sqlstate 'PT422' using message='Invalid save format'; end if;
  end loop;
exception when data_exception then
  raise sqlstate 'PT422' using message='Invalid save format';
end;
$$;

create or replace function ro_guard.previous_level(v jsonb) returns integer
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(v)='number' and v::text ~ '^[0-9]{1,3}$' then v::integer else 1 end
$$;

-- Retain the old range and growth checks as diagnostics only.
create or replace function ro_guard.audit_assets(actor uuid, doc jsonb, previous jsonb, replacing boolean)
returns void language plpgsql set search_path = '' as $$
declare
  chars jsonb := doc->'ro-survivors.characters.v1';
  prior jsonb := previous->'ro-survivors.characters.v1';
  before_assets jsonb;
  after_assets jsonb;
  invalid boolean;
  added bigint;
  gain bigint;
  currency bigint;
  dust bigint;
  levels bigint;
  run_key text;
begin
  for run_key in select k from jsonb_object_keys(doc) k where k like 'ro-survivors.run.v1.%' loop
    if doc->run_key is distinct from previous->run_key then perform ro_guard.check_run(doc->run_key); end if;
  end loop;
  if chars is distinct from prior then
    select sum(greatest(0,ro_guard.amount(c->'level',99,1)-ro_guard.previous_level(o->'level'))
         +greatest(0,ro_guard.amount(c->'jobLevel',100,1)-ro_guard.previous_level(o->'jobLevel')))
      into levels from jsonb_array_elements(chars) c
      left join jsonb_array_elements(prior) o on c->>'id'=o->>'id';
  end if;
  if not replacing and doc->'ro-survivors.account.v1' is not distinct from previous->'ro-survivors.account.v1'
     and not exists(select from jsonb_array_elements(chars || coalesce(prior,'[]')) c
        where c ?| array['inventory','kafra','dust','cards','materials','jewels']) then
    if previous is not null and levels>0 then perform ro_guard.charge(actor,'levels',levels,3000,5,120); end if;
    return;
  end if;
  after_assets := ro_guard.inventory(doc);
  -- A complete replacement uses the same warning thresholds as a first upload.
  -- It neither spends nor resets the budgets for subsequent gameplay.
  if previous is null or replacing then
    if (after_assets->'stock'->>'kafra')::bigint > 10000000 or (after_assets->'stock'->>'dust')::bigint > 1000000
       or (after_assets->>'rare')::integer>2000
       or (select sum(value::bigint) from jsonb_each_text(after_assets->'stock') where key not in ('kafra','dust'))>200000
    then raise sqlstate 'PT422' using message='Invalid full save assets'; end if;
    return;
  end if;
  -- A prior warning must not make the next clean save look suspicious.
  begin
    before_assets := ro_guard.inventory(previous);
  exception when sqlstate 'PT422' or data_exception then
    return;
  end;
  select count(*) filter (where old_id.value is null), bool_or(old_id.value<>cur.value)
    into added,invalid from jsonb_each(after_assets->'ids') cur
    left join jsonb_each(before_assets->'ids') old_id using(key);
  if invalid then raise sqlstate 'PT422' using message='Gear identity changed'; end if;
  select coalesce(sum(diff) filter (where k not in ('kafra','dust')),0),
    max(diff) filter (where k='kafra'), max(diff) filter (where k='dust')
    into gain,currency,dust from (
      select key k, greatest(0,value::bigint-coalesce((before_assets->'stock'->>key)::bigint,0)) diff
        from jsonb_each_text(after_assets->'stock')
    ) delta;
  if levels>0 then perform ro_guard.charge(actor,'levels',levels,3000,5,120); end if;
  perform ro_guard.charge(actor,'gear',added,5000,6,250);
  perform ro_guard.charge(actor,'stock',gain,100000,60,1000);
  perform ro_guard.charge(actor,'kafra',currency,5000000,3000,150000);
  perform ro_guard.charge(actor,'dust',dust,1000000,500,50000);
  perform ro_guard.charge(actor,'rare',(after_assets->>'rare')::integer-(before_assets->>'rare')::integer,2000,1,50);
  perform ro_guard.charge(actor,'refine',(after_assets->>'refine')::bigint-(before_assets->>'refine')::bigint,1000,2,40);
end;
$$;

create or replace function ro_guard.validate_save() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  replacing boolean := false;
  operation text;
  problem text;
begin
  perform ro_guard.check_backup_shape(new.save);
  if tg_op='UPDATE' then
    replacing := exists(select from ro_guard.replacements
      where owner_id=new.owner_id and revision=old.revision);
    if replacing and not exists(select from public.ro_cloud_history
       where owner_id=new.owner_id and revision=old.revision) then
      raise exception 'Original cloud version was not archived';
    end if;
  end if;

  -- Only the advisory checks are inside this subtransaction. If one fails,
  -- discard partial quota charges and retain the original payload unchanged.
  begin
    perform ro_guard.audit_assets(new.owner_id,new.save->'data',old.save->'data',replacing);
  exception
    when sqlstate 'PT422' then problem := sqlerrm;
    when data_exception then problem := 'Invalid asset format';
  end;
  if problem is not null then
    operation := case when tg_op='INSERT' then 'initial' when replacing then 'replace'
      when current_setting('ro_guard.save_operation',true)='restore' then 'restore'
      when current_setting('ro_guard.save_operation',true)='manual' then 'manual' else 'sync' end;
    perform ro_guard.record_save_event(new.owner_id,operation,problem,new.save,'warning');
  end if;
  return new;
end;
$$;
revoke all on all functions in schema ro_guard from public, anon, authenticated;
create or replace trigger ro_asset_check before insert or update of save on public.ro_cloud_saves
  for each row execute function ro_guard.validate_save();

-- Normal and replacement writes use the same structural checks. The
-- replacement path reuses the lease, revision, archival and retention logic.
create or replace function public.ro_cloud_replace(p_lease uuid, p_revision uuid, p_save jsonb)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  actor uuid := public.ro_cloud_actor();
  result jsonb;
begin
  if p_revision is null or p_save is null then
    raise sqlstate 'PT422' using message='An existing revision and full save are required';
  end if;
  insert into ro_guard.replacements(owner_id,revision) values(actor,p_revision);
  result := public.ro_cloud_commit(p_lease,p_revision,p_save,null,true);
  delete from ro_guard.replacements where owner_id=actor and revision=p_revision;
  return result;
end;
$$;
revoke all on function public.ro_cloud_replace(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.ro_cloud_replace(uuid,uuid,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
