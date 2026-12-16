/**
 * The bucket — the dishes a household wants to plan, with no date attached.
 *
 * Why this module exists
 * ---------------------
 * "Keep" used to write straight onto a day, which made choosing what to eat and
 * deciding when to eat it one gesture. That is fine for someone who already knows
 * their week and useless for anyone else, and it is the reason the app had nine
 * recipes and zero plans. The bucket separates the two: you collect dishes, then
 * you place them, and you can stop in between.
 *
 * Deliberately dependency-free and side-effect-free, like `planRows.js`. This is
 * the part that can be asserted with no network and no database, and
 * `scripts/bucket_check.mjs` does exactly that.
 *
 * Two shapes, and the difference matters
 * --------------------------------------
 *   ITEM  — `{ itemId, recipeId, recipe, servings, reasoning, addedAt }`.
 *           What the app holds in memory and what the UI renders.
 *   ROW   — `{ household_id, item_id, recipe_id, recipe_snapshot, servings }`.
 *           What `plan_bucket` stores. Snake case, and the recipe is a snapshot.
 *
 * The row is not a mirror of the item: `recipe_snapshot` is NOT NULL in the
 * schema, so `bucketItemToRow` always writes the whole dish. A bucket renders
 * from the snapshot alone and never joins back to `recipes`, which is what keeps
 * the list visible when the recipes table is unreachable.
 */

/** Prefix for a client-generated bucket id, so one is recognisable in a log. */
const ID_PREFIX = 'bkt';

/**
 * A new bucket item id.
 *
 * Client-generated on purpose (the same choice `essentials.item_id` makes): the
 * id is the second half of the primary key, so a second phone removes the row it
 * meant to remove rather than one it guessed at, and an add is an upsert with no
 * read-back — which matters on a phone with one bar of signal in a shop.
 */
export function newBucketItemId() {
    const uuid = globalThis.crypto?.randomUUID?.();
    if (uuid) return `${ID_PREFIX}_${uuid}`;
    // Only reached in a context without `crypto.randomUUID` (an insecure origin,
    // or a bare test runner). Still unique enough for one device, and the column
    // is text precisely so a different generator is not a migration.
    return `${ID_PREFIX}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * A dish from the curation flow (or a plain library recipe) -> a bucket item.
 *
 * Takes the curation shape `{ source, recipeId, recipe, reasoning }` because that
 * is what the suggestion flow produces, and a raw recipe object because that is
 * what the Recipes tab has. Told apart by whether `recipe` and `recipeId` are
 * both absent.
 */
export function bucketItemFromDish(dish, { recipes = [], servings = null } = {}) {
    if (!dish) return null;

    // A library reference with no body: pull the recipe out of the library.
    const libraryRecipe = dish.source === 'library' && dish.recipeId
        ? recipes?.find((r) => r.id === dish.recipeId) ?? null
        : null;

    const recipe = dish.recipe ?? libraryRecipe ?? (dish.title ? dish : null);
    if (!recipe) return null;

    const resolvedServings = servings ?? recipe.base_servings ?? recipe.baseServings ?? 2;

    return {
        itemId: newBucketItemId(),
        // Prefer the dish's own recipeId, then the recipe body's id. A generated
        // dish has neither, which is correct — it is not in the library.
        recipeId: dish.recipeId ?? recipe.id ?? null,
        recipe,
        servings: resolvedServings > 0 ? resolvedServings : 2,
        reasoning: dish.reasoning ?? null,
        addedAt: new Date().toISOString(),
    };
}

/** A `plan_bucket` row -> the in-memory item. Tolerant of a null snapshot. */
export function bucketRowToItem(row) {
    if (!row) return null;
    return {
        itemId: row.item_id,
        recipeId: row.recipe_id ?? row.recipe_snapshot?.id ?? null,
        recipe: row.recipe_snapshot ?? null,
        servings: row.servings ?? 2,
        reasoning: row.recipe_snapshot?.reasoning ?? null,
        addedAt: row.added_at ?? null,
    };
}

/**
 * A bucket item -> a `plan_bucket` row.
 *
 * `recipe_snapshot` is always written. A caller who has an item without a recipe
 * body has a bug upstream, and this returns null rather than writing a row that
 * the schema would reject with a constraint error — a null is easier to trace
 * than a 23514 from PostgREST.
 */
export function bucketItemToRow(item, householdId) {
    if (!item || !householdId) return null;
    if (!item.recipe) return null;
    return {
        household_id: householdId,
        item_id: item.itemId,
        recipe_id: item.recipeId ?? null,
        recipe_snapshot: item.recipe,
        servings: item.servings ?? 2,
    };
}

/* ------------------------------------------------------------------ display */

/** The title to render. Falls back the same way `resolveDishTitle` does. */
export function bucketItemTitle(item) {
    return item?.recipe?.title ?? item?.recipe?.name ?? 'Untitled recipe';
}

/** The photo, or null. `image_url` only — the same strict rule `RecipeCard` states. */
export function bucketItemImage(item) {
    const url = item?.recipe?.image_url;
    return typeof url === 'string' && url.length > 0 ? url : null;
}

/** Tags, as a plain array. Never throws on a missing or non-array value. */
export function bucketItemTags(item) {
    const tags = item?.recipe?.tags;
    return Array.isArray(tags) ? tags : [];
}

/**
 * A bucket item -> a Plan day entry, which is what `PlanContext.setDayRecipe`
 * and `planRows.dayEntryToRow` consume. `recipe.id` is pinned from `recipeId` so
 * a library dish keeps its foreign key and a generated dish writes `recipe_id`
 * null with its snapshot carrying it.
 */
export function dayEntryFromBucketItem(item) {
    if (!item?.recipe) return null;
    return {
        recipe: item.recipeId ? { ...item.recipe, id: item.recipeId } : { ...item.recipe },
        servings: item.servings ?? 2,
    };
}

/**
 * A stable key for "is this already in the bucket?".
 *
 * A library dish is identified by its recipe id, so the same recipe cannot be
 * collected twice. A generated dish has no id, so its title is the best
 * available proxy — lowercased and trimmed, because "Tuscan Salmon" and
 * "tuscan salmon " are the same dish to a person and would not be to `===`.
 * This is deliberately NOT used to block an add: the UI shows the dish as already
 * there and lets the household add it anyway.
 */
export function bucketDedupeKey(item) {
    if (item?.recipeId) return `recipe:${item.recipeId}`;
    return `title:${String(bucketItemTitle(item)).trim().toLowerCase()}`;
}

/** True when `item` (or an equal dish) is already in `items`. */
export function isInBucket(items, item) {
    if (!Array.isArray(items) || !item) return false;
    const key = bucketDedupeKey(item);
    return items.some((existing) => bucketDedupeKey(existing) === key);
}
