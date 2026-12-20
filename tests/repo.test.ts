import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { db } from '../src/db/db';
import {
  addImportDraft,
  addManualShoppingItem,
  addRecipesToShoppingList,
  addToPlan,
  clearCheckedShoppingItems,
  deleteRecipe,
  exportBackup,
  inspectBackupFile,
  restoreMerge,
  restoreReplace,
  saveDraft,
  saveRecipe,
  updateShoppingItem,
} from '../src/db/repo';
import { parseRecipeText } from '../src/lib/recipeParser';

const soup = () => parseRecipeText('Tomatensoep\n4 personen\nIngrediënten\n1 kg tomaten\n2 uien\nzout naar smaak\nBereiding\nKook alles.').recipe;
const pasta = () => parseRecipeText('Pasta\n2 servings\nIngredients\n200 g spaghetti\n1 tbsp olive oil\nInstructions\nCook it.').recipe;

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

it('cannot recreate a saved import or replace a new import with a delayed autosave', async () => {
  const first = { key: 'import', recipe: soup(), warnings: [], sourceText: null };
  await addImportDraft(first);
  await saveDraft({ ...first, sourceText: 'edited' });
  expect((await db.drafts.get('import'))?.sourceText).toBe('edited');
  await saveRecipe(first.recipe, 'import');

  await saveDraft(first);
  expect(await db.drafts.get('import')).toBeUndefined();
  const second = { recipe: pasta(), warnings: [], sourceText: null };
  await addImportDraft(second);
  await saveDraft(first);
  expect((await db.drafts.get('import'))?.recipe.id).toBe(second.recipe.id);
});

describe('shopping list generation', () => {
  it('creates one group per recipe at the planned servings without merging ingredients', async () => {
    const a = await saveRecipe(soup());
    const b = await saveRecipe({ ...soup(), title: 'Tomatensoep 2' });
    await addRecipesToShoppingList([
      { recipe: a, servings: 8, subtitle: 'Mon', sourceKey: 'plan:1' },
      { recipe: b, servings: 2, subtitle: 'Tue', sourceKey: 'plan:2' },
    ]);
    const groups = await db.shoppingGroups.orderBy('id').toArray();
    expect(groups).toHaveLength(2);
    const items = await db.shoppingItems.toArray();
    const texts = items.map((i) => i.text).sort();
    // Same ingredient in two recipes stays as two separate lines.
    expect(texts).toEqual(['1 uien', '2 kg tomaten', '4 uien', '500 g tomaten', 'zout naar smaak', 'zout naar smaak'].sort());
    // The recipe itself is unchanged.
    expect((await db.recipes.get(a.id))?.ingredientGroups[0].ingredients[0].quantity).toBe(1);
  });

  it('regenerating a source replaces its group and keeps check marks', async () => {
    const a = await saveRecipe(soup());
    await addRecipesToShoppingList([{ recipe: a, servings: 4, subtitle: null, sourceKey: 'plan:1' }]);
    const zout = (await db.shoppingItems.toArray()).find((i) => i.text === 'zout naar smaak');
    await updateShoppingItem(zout!.id, { checked: true });
    const result = await addRecipesToShoppingList([{ recipe: a, servings: 8, subtitle: null, sourceKey: 'plan:1' }]);
    expect(result).toEqual({ added: 0, updated: 1 });
    const items = await db.shoppingItems.toArray();
    expect(items).toHaveLength(3);
    expect(items.find((i) => i.text === '2 kg tomaten')?.checked).toBe(false);
    expect(items.find((i) => i.text === 'zout naar smaak')?.checked).toBe(true);
  });

  it('keeps manual items separate and clears completed items', async () => {
    await addManualShoppingItem('Koffie');
    await addManualShoppingItem('Melk');
    const groups = await db.shoppingGroups.toArray();
    expect(groups).toHaveLength(1);
    expect(groups[0].manual).toBe(true);
    const melk = (await db.shoppingItems.toArray()).find((i) => i.text === 'Melk');
    await updateShoppingItem(melk!.id, { checked: true });
    expect(await clearCheckedShoppingItems()).toBe(1);
    expect((await db.shoppingItems.toArray()).map((i) => i.text)).toEqual(['Koffie']);
  });
});

describe('recipes', () => {
  it('deleting a recipe removes its plan entries but nothing else', async () => {
    const a = await saveRecipe(soup());
    const b = await saveRecipe(pasta());
    await addToPlan('2026-12-21', a.id, 4);
    await addToPlan('2026-12-22', b.id, 2);
    await deleteRecipe(a.id);
    expect(await db.recipes.count()).toBe(1);
    expect((await db.mealPlan.toArray()).map((e) => e.recipeId)).toEqual([b.id]);
  });

  it('rejects saving without a title and keeps existing data', async () => {
    await expect(saveRecipe({ ...soup(), title: '  ' })).rejects.toThrow(/title/);
    expect(await db.recipes.count()).toBe(0);
  });
});

describe('backup restore', () => {
  it('round-trips through export and replace', async () => {
    const a = await saveRecipe(soup());
    await addToPlan('2026-12-21', a.id, 6);
    await addManualShoppingItem('Brood');
    const { blob } = await exportBackup('test');
    const backup = await inspectBackupFile(blob);

    await saveRecipe(pasta());
    await restoreReplace(backup);
    const recipes = await db.recipes.toArray();
    expect(recipes.map((r) => r.title)).toEqual(['Tomatensoep']);
    expect(await db.mealPlan.count()).toBe(1);
    expect((await db.shoppingItems.toArray()).map((i) => i.text)).toEqual(['Brood']);
  });

  it('merges without deleting existing data and skips identical recipes', async () => {
    const a = await saveRecipe(soup());
    const { blob } = await exportBackup('test');
    const backup = await inspectBackupFile(blob);
    const b = await saveRecipe(pasta());
    const summary = await restoreMerge(backup, 'keep-newer');
    expect(summary.recipesAdded).toBe(0);
    expect(summary.recipesSkipped).toBe(1);
    expect((await db.recipes.toArray()).map((r) => r.id).sort()).toEqual([a.id, b.id].sort());
  });

  it('leaves the database untouched when a restore fails part-way', async () => {
    await saveRecipe(soup());
    const { blob } = await exportBackup('test');
    const backup = await inspectBackupFile(blob);
    await saveRecipe(pasta());
    // Corrupt one record so the bulk write fails inside the transaction.
    (backup.content.mealPlan as unknown[]).push({ id: undefined });
    await expect(restoreReplace(backup)).rejects.toBeTruthy();
    expect((await db.recipes.toArray()).map((r) => r.title).sort()).toEqual(['Pasta', 'Tomatensoep']);
  });
});

describe('AI import privacy and concurrent edits', () => {
  it('keeps the import code out of the exported ZIP', async () => {
    await db.settings.put({ key: 'aiImportCode', value: 'sample-private-code' });
    const { blob } = await exportBackup('test');
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    expect(strFromU8(files['data.json'])).not.toContain('sample-private-code');
  });

  it('preserves a draft started while waiting for the network', async () => {
    await addImportDraft({ recipe: soup(), warnings: [], sourceText: null });
    await expect(addImportDraft({ recipe: pasta(), warnings: [], sourceText: null })).rejects.toThrow(/pending import/);
    expect((await db.drafts.get('import'))?.recipe.title).toBe('Tomatensoep');
  });
});
