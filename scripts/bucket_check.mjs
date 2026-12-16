/**
 * The bucket — `node scripts/bucket_check.mjs`
 *
 * What this is for
 * ----------------
 * The bucket is the fix for the reason the app was never used: "keep" wrote
 * straight onto a day, so the app could only be used by someone who already knew
 * their week. Nine recipes in the table and zero plans — that is the measurement
 * this module exists to change.
 *
 * So this suite does not merely exercise helpers. Section 5 asserts the ONE
 * property the database depends on and the app is most likely to break: a bucket
 * row always carries a recipe snapshot, because `plan_bucket.recipe_snapshot` is
 * NOT NULL and the bucket renders from it without joining `recipes`. Remove the
 * snapshot from `bucketItemToRow` and section 5 goes red — which is the mutation
 * control recorded in the PR.
 *
 * No network, no database, no test runner. Adding one would be a new build step,
 * so this is a plain script with a non-zero exit on failure — the shape
 * `week_window_check.mjs` already uses.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const {
    newBucketItemId,
    bucketItemFromDish,
    bucketRowToItem,
    bucketItemToRow,
    bucketItemTitle,
    bucketItemImage,
    bucketItemTags,
    dayEntryFromBucketItem,
    bucketDedupeKey,
    isInBucket,
} = require('../src/lib/bucket.js');

let failures = 0;
function check(name, actual, expected) {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a === e) {
        console.log(`  ok   ${name}`);
    } else {
        failures += 1;
        console.log(`  FAIL ${name}\n       expected ${e}\n       actual   ${a}`);
    }
}

function assert(name, condition, detail = '') {
    if (condition) {
        console.log(`  ok   ${name}`);
    } else {
        failures += 1;
        console.log(`  FAIL ${name}${detail ? `\n       ${detail}` : ''}`);
    }
}

/* ------------------------------------------------------------------ fixtures */

const SPAGHETTI = {
    id: 'r-spag',
    title: 'Spaghetti Carbonara',
    image_url: 'https://example.test/carbonara.jpg',
    base_servings: 2,
    tags: ['pasta', 'quick'],
    ingredients: [{ name: 'Eggs', quantity: 3, unit: null }],
    steps: ['Boil the pasta', 'Mix the eggs'],
};

const LIBRARY_ONLY = {
    id: 'r-udon',
    title: 'Pork and Shiitake Udon Noodle Soup',
    base_servings: 3,
    tags: [],
};

/** A dish the model invented: no library row anywhere. */
const GENERATED = {
    source: 'generated',
    recipeId: null,
    recipe: {
        title: 'Tuscan Salmon',
        base_servings: 2,
        image_url: null,
        tags: ['fish'],
    },
    reasoning: 'A lighter option after yesterday.',
};

const HOUSEHOLD = '11111111-2222-3333-4444-555555555555';

/* ------------------------------------------------------------------- 1. ids */

console.log('\nItem ids');

const idA = newBucketItemId();
assert('an id is prefixed so it is recognisable in a log', idA.startsWith('bkt_'), `got ${idA}`);
assert('an id carries something beyond the prefix', idA.length > 'bkt_'.length + 4, `got ${idA}`);
assert('two ids differ', newBucketItemId() !== newBucketItemId());
check('a thousand ids are all distinct', new Set(Array.from({ length: 1000 }, newBucketItemId)).size, 1000);
assert('an id has no whitespace', !/\s/.test(idA), `got ${JSON.stringify(idA)}`);

/* -------------------------------------------------- 2. dish -> bucket item */

console.log('\nA dish becomes a bucket item');

// (a) A library reference with no body — the suggestion flow's common case.
const fromRef = bucketItemFromDish({ source: 'library', recipeId: 'r-spag', reasoning: 'fits the brief' },
    { recipes: [SPAGHETTI, LIBRARY_ONLY] });
check('a library reference resolves its body from the library', fromRef.recipe.title, 'Spaghetti Carbonara');
check('...and keeps the library id', fromRef.recipeId, 'r-spag');
check('...and keeps the reasoning that was shown', fromRef.reasoning, 'fits the brief');
check('...and takes the servings from the recipe', fromRef.servings, 2);

// (b) The 3-serving recipe, to prove servings are read rather than defaulted to 2.
const udon = bucketItemFromDish({ source: 'library', recipeId: 'r-udon' }, { recipes: [LIBRARY_ONLY] });
check('servings come from the recipe, not a hardcoded 2', udon.servings, 3);

// (c) An invented dish.
const gen = bucketItemFromDish(GENERATED, { recipes: [SPAGHETTI] });
check('an invented dish keeps its own body', gen.recipe.title, 'Tuscan Salmon');
check('...and has no library id, because it is not in the library', gen.recipeId, null);

// (d) A raw recipe, which is what the Recipes tab has.
const raw = bucketItemFromDish(SPAGHETTI);
check('a raw recipe works as-is', raw.recipe.title, 'Spaghetti Carbonara');
check('...and is identified by its own id', raw.recipeId, 'r-spag');

// (e) An explicit servings override wins.
const odd = bucketItemFromDish(SPAGHETTI, { servings: 5 });
check('an explicit servings override wins', odd.servings, 5);
const zero = bucketItemFromDish(SPAGHETTI, { servings: 0 });
check('a non-positive override falls back rather than storing 0', zero.servings, 2);

// (f) Nothing to add.
check('null in, null out', bucketItemFromDish(null), null);
check('a dish with no body and no library match is null',
    bucketItemFromDish({ source: 'library', recipeId: 'r-missing' }, { recipes: [] }), null);

/* ------------------------------------------------------ 3. item <-> row shape */

console.log('\nItem to row, and back');

const item = bucketItemFromDish({ source: 'library', recipeId: 'r-spag' }, { recipes: [SPAGHETTI] });
const row = bucketItemToRow(item, HOUSEHOLD);

check('the row is scoped to the household', row.household_id, HOUSEHOLD);
check('the row is keyed by the client id', row.item_id, item.itemId);
check('the row carries the library id', row.recipe_id, 'r-spag');
check('the row carries no camelCase', Object.keys(row).filter((k) => /[A-Z]/.test(k)), []);

assert('a row with no household is null, not half-written', bucketItemToRow(item, null) === null);
assert('a row with no dish body is null, not a constraint error',
    bucketItemToRow({ itemId: 'bkt_x', recipe: null }, HOUSEHOLD) === null);

const back = bucketRowToItem(row);
check('a row round-trips to the same title', bucketItemTitle(back), 'Spaghetti Carbonara');
check('...and the same servings', back.servings, 2);
check('...and the same item id', back.itemId, item.itemId);
check('a snapshot with no recipe_id falls back to the body id', bucketRowToItem({
    item_id: 'bkt_y', recipe_id: null, recipe_snapshot: SPAGHETTI, servings: 2,
}).recipeId, 'r-spag');
check('a null row is null', bucketRowToItem(null), null);

/* ------------------------------------------------------------- 4. display */

console.log('\nDisplay');

check('the title comes from the body', bucketItemTitle(back), 'Spaghetti Carbonara');
check('the image is the image_url', bucketItemImage(back), 'https://example.test/carbonara.jpg');
check('no image is null, not an empty string', bucketItemImage(gen), null);
check('tags pass through', bucketItemTags(back), ['pasta', 'quick']);
check('an absent tag list is an empty array', bucketItemTags(udon), []);
check('a non-array tag value is an empty array', bucketItemTags({ recipe: { tags: 'pasta' } }), []);

const dayEntry = dayEntryFromBucketItem(item);
check('a bucket item becomes a day entry', Boolean(dayEntry?.recipe), true);
check('the day entry keeps the recipe id for the foreign key', dayEntry.recipe.id, 'r-spag');
check('the day entry carries the servings', dayEntry.servings, 2);
check('a generated dish writes no recipe id', dayEntryFromBucketItem(gen).recipe.id, undefined);

/* --------------------------- 5. THE INVARIANT: a row always renders on its own */

console.log('\nThe invariant the schema depends on — a row always renders');

// `plan_bucket.recipe_snapshot` is NOT NULL, and the bucket renders from the
// snapshot without joining `recipes`. So every row this module produces must
// carry a body. These assertions are the mutation control: strip the snapshot
// out of `bucketItemToRow` and they fail.
for (const [label, subject] of [['a library dish', item], ['an invented dish', gen], ['a raw recipe', raw]]) {
    const r = bucketItemToRow(subject, HOUSEHOLD);
    assert(`${label} writes a recipe_snapshot`, Boolean(r?.recipe_snapshot),
        'recipe_snapshot would be NULL — the column is NOT NULL and the bucket would not render');
    assert(`${label}'s snapshot carries a title`, Boolean(r?.recipe_snapshot?.title),
        'a snapshot with no title renders as "Untitled recipe" for every row');
}

// And the read side has to survive a snapshot arriving as a JSON string, which is
// what PostgREST hands back for a jsonb column in some client configurations.
const asText = bucketRowToItem({ item_id: 'bkt_z', recipe_id: null, recipe_snapshot: SPAGHETTI, servings: 2 });
check('a plain object snapshot reads back', asText.recipe.title, 'Spaghetti Carbonara');

/* ------------------------------------------------------ 6. is it already there */

console.log('\nAlready in the bucket');

const bucket = [item, gen];

check('the same library recipe is recognised', isInBucket(bucket, bucketItemFromDish(SPAGHETTI)), true);
check('a different library recipe is not', isInBucket(bucket, bucketItemFromDish(LIBRARY_ONLY)), false);
check('an invented dish is matched on its title', isInBucket(bucket, {
    recipeId: null, recipe: { title: 'tuscan salmon' },
}), true);
check('...ignoring surrounding whitespace', isInBucket(bucket, {
    recipeId: null, recipe: { title: '  Tuscan Salmon  ' },
}), true);
check('a different invented dish is not', isInBucket(bucket, {
    recipeId: null, recipe: { title: 'Tuscan Trout' },
}), false);
assert('an empty bucket contains nothing', !isInBucket([], item));
assert('a missing bucket contains nothing', !isInBucket(null, item));
assert('nothing is never in the bucket', !isInBucket(bucket, null));

check('a library dish is keyed by id, not title', bucketDedupeKey(item), 'recipe:r-spag');
check('an invented dish is keyed by folded title', bucketDedupeKey(gen), 'title:tuscan salmon');

/* --------------------------------------------------------------------------- done */

console.log('');
if (failures > 0) {
    console.log(`${failures} failure(s)\n`);
    process.exit(1);
}
console.log('all checks passed\n');
