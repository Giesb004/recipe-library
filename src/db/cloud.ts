import { db } from './db';
import { getSetting, setSetting } from './repo';
import { cloudStorage, newerCopy, type CloudHead } from '../lib/cloudStorage';
import { UserFacingError } from '../lib/errors';
import { validateLibraryRecords } from '../lib/backup';
import { hashBytes } from '../lib/image';
import type { StoredImage } from '../types';

export const CLOUD_SETTING = 'privateCloudV1';
type CloudImage = Omit<StoredImage, 'blob'> & { chunks: string[] };
export interface CloudAccount {
  code: string;
  version: string;
  updatedAt: number;
  bytes: number;
  fingerprint: string;
  count: number;
  images: CloudImage[];
}

const tables = [db.recipes, db.categories, db.mealPlan, db.shoppingGroups, db.shoppingItems, db.cookingProgress];
export async function readLibrary() {
  const [recipes, categories, mealPlan, shoppingGroups, shoppingItems, cookingProgress] = await Promise.all([
    db.recipes.toArray(), db.categories.toArray(), db.mealPlan.toArray(),
    db.shoppingGroups.toArray(), db.shoppingItems.toArray(), db.cookingProgress.toArray(),
  ]);
  return { recipes, categories, mealPlan, shoppingGroups, shoppingItems, cookingProgress };
}

type Records = Awaited<ReturnType<typeof readLibrary>>;
export const snapshot = () => db.transaction('r', tables, readLibrary);
export const fingerprint = (records: Records) => hashBytes(new TextEncoder().encode(JSON.stringify(records)));
export const account = () => getSetting<CloudAccount | null>(CLOUD_SETTING, null);
const changed = () => new UserFacingError('The library changed while connecting. Try again. No local changes were replaced.');

function state(code: string, head: CloudHead, images: CloudImage[], hash: string, count: number): CloudAccount {
  const { version, updatedAt, bytes } = head;
  return { code, version, updatedAt, bytes, fingerprint: hash, count, images };
}

async function ensureConnected(expected: CloudAccount | null) {
  const active = await account();
  if (active?.version !== expected?.version || active?.code !== expected?.code) throw changed();
}

// The caller must explicitly confirm either a new library or the replacement of
// an existing local one. No stored code means no background network requests.
export async function uploadLibrary(code: string, previous: CloudAccount | null, progress: (value: string) => void) {
  const client = await cloudStorage(code);
  const local = await snapshot();
  const hash = await fingerprint(local);
  if (!previous && !Object.values(local).some((rows) => rows.length)) {
    throw new UserFacingError('This browser has no saved data. Open the app where your recipes are saved or add your first recipe, then connect.');
  }
  if (previous?.count && !local.recipes.length) {
    throw new UserFacingError('The library is empty. Your previous cloud copy is protected. Add a recipe or restore from the cloud.');
  }
  const head = await client.head();
  if ((head?.version ?? null) !== (previous?.version ?? null)) throw new UserFacingError(newerCopy);
  if (previous?.fingerprint === hash) return;
  const existing = new Set([...(head?.files ?? []), ...(head?.parts ?? [])]);
  const ids = new Set(local.recipes.flatMap((r) => r.imageId ? [r.imageId] : []));
  const index = new Map(previous?.images.map((image) => [image.id, image]));
  const images: CloudImage[] = [];
  for (const id of ids) {
    const saved = index.get(id);
    if (saved && saved.chunks.every((part) => existing.has(part))) {
      images.push(saved);
      continue;
    }
    progress('Uploading cover ' + (images.length + 1) + ' of ' + ids.size);
    const image = await db.images.get(id);
    if (!image) throw new UserFacingError('A cover photo is missing. Check the recipe before backing it up.');
    const { blob, ...meta } = image;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (await hashBytes(bytes) !== id) throw new UserFacingError('A cover photo is damaged. The previous backup is safe.');
    images.push({ ...meta, chunks: await client.store(bytes, existing) });
  }
  progress('Saving the library…');
  const parts = await client.storeIndex({ format: 1, records: local, images }, existing);
  await ensureConnected(previous);
  const committed = await client.commit(head?.version ?? null, parts, images.flatMap((image) => image.chunks));
  await db.transaction('rw', db.settings, async () => {
    await ensureConnected(previous);
    await setSetting(CLOUD_SETTING, state(code, committed, images, hash, local.recipes.length));
  });
}

export async function restoreCloud(code: string, head: CloudHead, before: Records, previous: CloudAccount | null, progress: (value: string) => void) {
  const client = await cloudStorage(code);
  const data = await client.readIndex(head);
  const invalid = () => new UserFacingError('The cloud copy could not be verified. Your local library is unchanged.');
  if (data?.format !== 1 || !Array.isArray(data.images) || !Array.isArray(data.records?.recipes)) throw invalid();
  const images: CloudImage[] = data.images;
  const warnings: string[] = [];
  const records = validateLibraryRecords(data.records, new Set(images.map((i) => i.id)), warnings);
  if (warnings.length) throw invalid();

  const stored: StoredImage[] = [];
  for (const { chunks, ...meta } of images) {
    progress('Checking cover ' + (stored.length + 1) + ' of ' + images.length);
    if (!['image/jpeg', 'image/webp', 'image/png'].includes(meta.mimeType)) throw invalid();
    const bytes = await client.read(chunks);
    if (bytes.length !== meta.size || await hashBytes(bytes) !== meta.id) throw invalid();
    stored.push({ ...meta, blob: new Blob([bytes], { type: meta.mimeType }) });
  }
  if ((await client.head())?.version !== head.version) throw changed();
  const hash = await fingerprint(records);
  await db.transaction('rw', [...tables, db.settings, db.images], async () => {
    await ensureConnected(previous);
    if (JSON.stringify(await readLibrary()) !== JSON.stringify(before)) throw changed();
    await Promise.all(tables.map((t) => t.clear()));
    await db.images.bulkPut(stored);
    await db.recipes.bulkPut(records.recipes);
    await db.categories.bulkPut(records.categories);
    await db.mealPlan.bulkPut(records.mealPlan);
    await db.shoppingGroups.bulkPut(records.shoppingGroups);
    await db.shoppingItems.bulkPut(records.shoppingItems);
    await db.cookingProgress.bulkPut(records.cookingProgress);
    await setSetting(CLOUD_SETTING, state(code, head, images, hash, records.recipes.length));
  });
}
