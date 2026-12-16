-- ============================================================================
-- plan_bucket — the dishes you want to plan, before you have planned them
-- ============================================================================
--
-- WHAT THIS IS
--   One new table. A staging area for dishes the household has decided it wants,
--   with no commitment to a date. You pull from it onto days when you get round
--   to it, or you leave it sitting there.
--
-- WHY IT EXISTS — the failure it closes
--   In the app as built, "keep" wrote straight into a day. Choosing what to eat
--   and deciding when to eat it were the same gesture, so the app could only be
--   used by someone who already knew their week. The measured symptom: on
--   2026-12-16 the meals table held NINE recipes and `meal_plans` held ZERO
--   rows. The app had never once held a week, because it asked for a week up
--   front. Asking "what do you want to eat" is a twenty-second question; asking
--   "which day" is a decision that needs a spare twenty minutes and a clear
--   head. Making the easy question impossible to answer on its own is why the
--   planning happened in a chat instead.
--
-- WHAT IT DELIBERATELY DOES NOT DO
--   No `position` column. A bucket ordered by when you added things is enough
--   until someone asks to reorder it, and a position column nothing writes is
--   worse than no column: it looks like an ordering guarantee and is not one.
--   Adding it later is one `alter table ... add column if not exists`.
--
--   No per-day lock here. That is a change to `plan_state`, not a new table,
--   and it is deliberately not folded into this file.
--
-- SAFE TO RUN? Purely additive: one table, its index, one trigger, four
-- policies. Nothing existing is altered or dropped and no data is touched.
-- Additive by direction, so under `.agent/WORKING-AGREEMENT.md` it does not
-- need a separate go-ahead — it ships with the code that needs it.
--
-- SAFE TO RUN TWICE? Yes. `create table if not exists`, `create index if not
-- exists`, `drop trigger if exists` before the trigger, and a matching
-- `drop policy if exists` before every `create policy` (PostgreSQL has no
-- `create policy if not exists`, and the CLI wraps a migration in a transaction,
-- so a bare re-create raises 42710 and rolls the whole file back).
-- scripts/migration_reapply_check.mjs asserts all four of those.
--
-- NO TRANSACTION WRAPPER, and that is a decision, not an omission: this file
-- contains no `delete from`, no `truncate` and no `drop table`, and the repo's
-- own check only demands `begin;` for those — a statement that destroys existing
-- rows cannot be made safe by re-running the file around it.
-- ============================================================================

create table if not exists public.plan_bucket (
  household_id      uuid        not null references public.households(id) on delete cascade,

  -- Client-generated, and the primary key alongside the household — the same
  -- choice `essentials.item_id` makes, for the same reason: the item's identity
  -- has to survive a round trip so a second phone removes the row it means to
  -- remove rather than one it guessed at. It also means an add is an upsert with
  -- no read-back, which matters on a phone with one bar of signal in a shop.
  item_id           text        not null,

  -- Present when the dish is one of the household's own recipes. Null for a dish
  -- the model invented, which has no library row to point at.
  recipe_id         uuid        references public.recipes(id) on delete set null,

  -- NOT NULL, unlike meal_plans.recipe_snapshot, and the difference is
  -- deliberate. This is the only thing that makes a bucket row renderable: the
  -- bucket is a list of pictures and titles, and every writer here holds the
  -- whole dish already. A join back to `recipes` would also make the bucket go
  -- blank whenever the recipes table is unreachable — which is exactly the state
  -- the free tier put us in on 2026-12-16.
  recipe_snapshot   jsonb       not null,

  -- Carried so a dish moved onto a day arrives with the servings it was chosen
  -- with, rather than the default.
  servings          integer     not null default 2 check (servings > 0),

  added_at          timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  primary key (household_id, item_id)
);

comment on table public.plan_bucket is
  'A dish the household wants to plan, with no date attached. Pulled onto days from here; see the Plan tab''s bucket view.';

comment on column public.plan_bucket.recipe_snapshot is
  'The whole dish object. Required, so a bucket row always renders without a join to recipes.';

create index if not exists plan_bucket_household_added_idx
  on public.plan_bucket (household_id, added_at desc);

drop trigger if exists plan_bucket_touch on public.plan_bucket;
create trigger plan_bucket_touch
  before update on public.plan_bucket
  for each row execute function public.touch_updated_at();

alter table public.plan_bucket enable row level security;

-- Same shape as every other household table in this schema: the client presents
-- its household id in `x-household-id`, request_household_id() reads it, and a
-- missing or malformed header is NULL, which denies rather than errors. See the
-- security note at the top of 20260926_task07_household_planning.sql for what
-- that is and is not worth — it is a bearer token, and TASK_12 replaces it.

drop policy if exists "household reads its own bucket" on public.plan_bucket;
create policy "household reads its own bucket"
  on public.plan_bucket for select
  to anon, authenticated
  using (household_id = public.request_household_id());

drop policy if exists "household adds to its own bucket" on public.plan_bucket;
create policy "household adds to its own bucket"
  on public.plan_bucket for insert
  to anon, authenticated
  with check (household_id = public.request_household_id());

drop policy if exists "household updates its own bucket" on public.plan_bucket;
create policy "household updates its own bucket"
  on public.plan_bucket for update
  to anon, authenticated
  using (household_id = public.request_household_id())
  with check (household_id = public.request_household_id());

-- Delete, not "set a deleted flag": unlike a planned day, a dish you removed from
-- the bucket has no history worth keeping and nothing references it. Moving a
-- dish onto a day deletes the bucket row and inserts a meal_plans row, which is
-- why the delete policy matters as much as the insert one.
drop policy if exists "household empties its own bucket" on public.plan_bucket;
create policy "household empties its own bucket"
  on public.plan_bucket for delete
  to anon, authenticated
  using (household_id = public.request_household_id());
