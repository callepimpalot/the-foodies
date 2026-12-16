# FEATURE BRIEF: Plan-first — the app opens on the food, not the calendar

# Meal Buddy / The Foodies
# Purpose: make the app usable the way the household actually plans, instead of asking for a week up front
# Status: ACTIVE — schema for the bucket is shipped; the rest is ordered below
# Written: 2026-12-16, by Hermes, from the owner's own description of how he plans

---

## WHY THIS EXISTS — the measurement, not the opinion

On 2026-12-16, queried against the live database:

| table | rows |
|---|---|
| `recipes` | **9** |
| `recipes_archive_20260927` | 400 |
| `meal_plans` | **0** |
| `plan_state` | **0** |
| `cook_feedback` | **0** |

Nine recipes, four hundred archived, and **not one plan, ever**. The app has been installed and
working since August. The owner's own account of the weekly routine, verbatim:

> "everyweek when i want to use it, im stalling and just deciding to plan in the 'health profile
> here on hermes..' im just like, give me x recipes for the week and then shopping for it, and
> the app does not really allow for that yet."

So the app is not broken. It is *shaped wrong*. The thing it asks for first is the thing the
household is least ready to decide.

---

## WHAT WE ARE BUILDING

### The target flow, in the owner's words

> "i would maybe browse the recipis, you kinda want to elt the eyes find something interesting,
> or alternatively hav ethe app suggest something for you.. then you create like a bucket of
> dishes you want to plan eventually, then you wanna dump them into the days, sensecheck them
> and lock each individually i think, then when you are ready for shopping go there, pick the
> days you need to shop for + the option to add some household stables that you might also have
> identifyued you need - and then press generate shopping list, and it should analuze everything
> and consolidate"

Restated as a rule for every screen: **choosing what to eat and deciding when to eat it must
never be the same gesture.** Today they are, and that is the whole defect.

### The four beats

1. **Collect** — by eye (a grid of food) or by asking (the app suggests). Either way it lands in
   a bucket with no date on it. Stopping here must feel finished, not abandoned.
2. **Place** — pull from the bucket onto days, whenever, in any amount. Not a ritual that has to
   be completed in one sitting.
3. **Check** — look at the days and lock them **individually**. A day you are sure about can be
   locked while the rest of the week is still undecided.
4. **Shop** — pick the dates you are shopping *for*, add anything else you have noticed you
   need, press **Generate**, get one consolidated list.

---

## WHAT ALREADY EXISTS — verified by reading the code and querying the live database

Two of the four beats are already built and the owner does not know they are. Any plan that
starts by building them is wasted work.

| Beat | State | Where |
|---|---|---|
| Browse by eye | **BUILT** | `RecipeView.jsx` is already a photo grid — `repeat(auto-fill, minmax(160px, 1fr))`, `RecipeCard` with the photo as a 4:5 hero |
| Ask the app to suggest | **BUILT** | Plan tab → **Chat Plan** → `DishCurationFlow`: *"Tell me about your week"*, count picker (3/4/5/6/7 or custom), then one dish at a time with **Keep / Modify / Reject**, reasons (`Too heavy`, `Had this recently`, `Too much effort`), and an escape hatch for something outside the library |
| Consolidate the list | **BUILT** | `consolidateIngredients.js`, 555 lines: merges quantities across meals, categorises, and already reports which dish and which day each line came from |
| Pictures on the suggestion card | **MISSING** | `DishCurationFlow` renders title, tags and one line of reasoning. No image, though the dish object in that component already carries `image_url` |
| The bucket | **MISSING** | "Keep" appends to `acceptedDishes`, an in-memory array that exists only inside one curation session, and then writes onto a day. There is no pool. |
| Lock a day on its own | **MISSING** | `plan_state.confirmed` is a single boolean. One **Lock This Week** for all seven days |
| Shop for chosen dates | **MISSING** | `ShopView` scopes with `planInVisibleWeek()` and gates on `isPlanConfirmed`. No date picker, no Generate button |
| Food-first front door | **MISSING** | `PlanView` opens on `useState('manual')` — the weekly calendar |

---

## THE DELTAS, IN ORDER

Each is one shippable change. Issue numbers are on `callepimpalot/the-foodies`.

### 0. Open on the food, not the calendar — the one-line change

`src/views/PlanView.jsx`: the default mode is `'manual'`, so the first thing the app shows is
seven empty slots demanding a decision. Changing that default is a single line and it is the
single highest-leverage line in this brief — the front door is what the household bounces off.

Do this **last**, not first, and only once the bucket exists: pointing the front door at the
current Chat Plan puts a blank text box in front of a user who has not been told what to type.

### 1. Pictures on the dish suggestion card — **#70, ready**

The data is already in the component. `RecipeCard` already establishes the photo-as-hero
pattern, including what to show when there is no photo. A `generated` dish has no picture and
must get a deliberate placeholder, not a broken image.

### 2. The bucket — **#71, schema shipped, UI open**

`plan_bucket` is live (additive: one table, four RLS policies, verified applied and safe to
re-run) along with `src/lib/bucket.js` and 59 assertions. What remains:

- A bucket surface with **photos**, in the Plan tab beside Manual and Chat Plan. Not a seventh
  nav item — `DESIGN_SYSTEM.md` pins the bar at six and a check enforces it.
- **"Keep" writes to the bucket, not to a day.** This is the change that removes the
  commitment, and it is the point of the whole brief.
- "Add to bucket" from the Recipes tab and the recipe detail sheet, which today only offers
  **Add to plan** (`AddToPlanModal`) — i.e. only the day-committing direction.
- Moving a bucket item onto a day, which leaves the bucket row and writes the `meal_plans` row.

### 3. Lock each day on its own — **#72**

`plan_state.confirmed` has to become per-date. A change to an existing table, not a new one.
`ShopView`'s gate then reads per-day state; "Lock This Week" survives as a convenience that
locks all seven.

### 4. Shop for the dates you choose — **#73**

A date picker defaulting to the next seven days, an optional household-staples add on the same
screen (the `householdSnapshot` and `toggleFlag` plumbing exists; there is just no way to reach
it from Shop), and a **Generate shopping list** button, because today the list appears on its
own and nothing is ever "pressed".

---

## THE ONE THING THAT IS NOT A UI CHANGE

The household plans **by talking**. The weekly planning that never made it into the app is
happening in a chat.

So there is a real, non-obvious lever here: the plan lives in Supabase with a documented
REST surface, and an agent already holds the household id and the anon key. That means
"give me five recipes for the week" said in chat could **land in the bucket** — the same
bucket, visible in the app, ready to place.

Two honest constraints on that:

- **It is an accelerator, not the fix.** The app must be usable entirely on its own. If the
  bridge is the only way in, the app is still broken and now has a second point of failure.
- **It must write through the same shapes** (`src/lib/bucket.js`), not a parallel schema. A
  bridge that invents its own rows is a second source of truth and will drift.

Filed separately, and deliberately **after** items 1–4.

---

## WHAT IS OUT OF SCOPE

- Authentication and real accounts. `FEATURE_family_households.md` owns that, all six decisions
  are already answered, and it is not the thing standing between the household and a usable app.
- The taste model and post-meal feedback. Nothing has been cooked from a plan yet; there is
  nothing to learn from.
- Reordering the bucket. No `position` column, on purpose — a position nothing writes looks like
  a guarantee and is not one.
- Photos for the four of the nine library recipes that have none. Add them as they come.

---

## DEPLOYMENT — how this reaches the household

Nothing new is needed. `main` auto-deploys to Netlify, so a merged change is live in about two
minutes; verified today when the model-id fix went from merge to answering requests. The gate
before each merge is:

```
npm run check     # 41 suites, ~2,279 assertions
npx eslint .
npm run build
```

Every item above is one merge, and the order above is the order they should land. The bucket's
schema is already applied, so item 2 is the only one that changes nothing about the database.

Per `.agent/WORKING-AGREEMENT.md`, an agent merges its own verified work. The household is not
the queue.
