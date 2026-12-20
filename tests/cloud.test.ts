import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { account, CLOUD_SETTING, restoreCloud, snapshot, uploadLibrary } from '../src/db/cloud';
import { db } from '../src/db/db';
import { addToPlan, exportBackup, inspectBackupFile, saveRecipe, setSetting } from '../src/db/repo';
import { cloudStorage, type CloudHead } from '../src/lib/cloudStorage';
import { parseRecipeText } from '../src/lib/recipeParser';

const code = 'a'.repeat(43);
const noop = () => undefined;
let head: CloudHead | null;
const chunks = new Map<string, Blob>();
const upload = () => uploadLibrary(code, null, noop);

beforeEach(async () => {
  await Promise.all(db.tables.map(t => t.clear()));
  head = null;
  chunks.clear();
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const { pathname, searchParams } = new URL(url);
    expect(JSON.stringify(init.headers)).not.toContain(code);
    if (pathname === '/head') return Response.json(head);
    if (pathname === '/commit') {
      const data = JSON.parse(String(init.body));
      if (data.base !== (head?.version ?? null)) return new Response(null, { status: 409 });
      head = { ...data, updatedAt: Date.now(), bytes: 42, version: crypto.randomUUID() };
      return Response.json(head);
    }
    const id = searchParams.get('id')!;
    if (init.method === 'PUT') {
      chunks.set(id, init.body as Blob);
      return new Response(null, { status: 204 });
    }
    return new Response(chunks.get(id));
  }));
});
afterEach(() => vi.unstubAllGlobals());

it('round trips a library without drafts, settings, or credentials in either export', async () => {
  const recipe = await saveRecipe(parseRecipeText('Soep\n2 personen\nIngrediënten\n2 uien\nBereiding\nBak de uien.').recipe);
  await addToPlan('2026-12-24', recipe.id, 4);
  await setSetting('aiImportCode', 'mock-secret');
  await db.drafts.add({ key: 'other', recipe, sourceText: 'private draft', updatedAt: 1, warnings: [] });
  await upload();
  expect(await account()).toMatchObject({ count: 1 });
  const data = await (await cloudStorage(code)).readIndex(head!);
  expect(Object.keys(data.records).sort()).toEqual(['categories', 'cookingProgress', 'mealPlan', 'recipes', 'shoppingGroups', 'shoppingItems']);
  const zip = await inspectBackupFile((await exportBackup('1.3.0')).blob);
  expect(zip.content.settings).toEqual([]);
  await db.settings.delete(CLOUD_SETTING);
  await db.recipes.clear();
  await db.mealPlan.clear();
  await restoreCloud(code, head!, await snapshot(), null, noop);
  expect((await db.mealPlan.toArray())[0].servings).toBe(4);
  expect((await db.recipes.toArray())[0].title).toBe('Soep');
  expect((await db.drafts.get('other'))?.sourceText).toBe('private draft');
});

it('blocks an empty first upload and a stale writer', async () => {
  await expect(upload()).rejects.toThrow(/no saved data/);
  expect(fetch).not.toHaveBeenCalled();
  await saveRecipe(parseRecipeText('Pasta\nIngredients\n1 kg pasta').recipe);
  await upload();
  const saved = head;
  await expect(upload()).rejects.toThrow(/changed on another device/);
  expect(head).toBe(saved);
  await db.recipes.clear();
  await expect(uploadLibrary(code, await account(), noop)).rejects.toThrow(/empty/);
});

it('protects a local edit made while restoring', async () => {
  const recipe = await saveRecipe(parseRecipeText('Pasta\nIngredients\n1 kg pasta').recipe);
  await upload();
  const before = await snapshot();
  await saveRecipe({ ...recipe, title: 'New local edit' });
  await expect(restoreCloud(code, head!, before, await account(), noop)).rejects.toThrow(/changed while connecting/);
  expect((await db.recipes.get(recipe.id))?.title).toBe('New local edit');
});

it('uses authenticated chunks for large files and rejects the wrong key', async () => {
  const client = await cloudStorage(code);
  const bytes = new Uint8Array(1024 * 1024 + 8);
  bytes.set([42, 3, 5]);
  const ids = await client.store(bytes, new Set());
  expect(ids).toHaveLength(2);
  expect(await hash(await client.read(ids))).toBe(await hash(bytes));
  await expect((await cloudStorage('b'.repeat(43))).read(ids)).rejects.toThrow();
  chunks.set(ids[0], chunks.get(ids[1])!);
  await expect(client.read(ids)).rejects.toThrow();
});

async function hash(data: Uint8Array<ArrayBuffer>) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data))).join('');
}
