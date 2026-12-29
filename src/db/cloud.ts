import { db } from './db';
import { getSetting, setSetting } from './repo';
import { CloudConflictError, cloudStorage, type CloudHead } from '../lib/cloudStorage';
import { UserFacingError } from '../lib/errors';
import { createBackupZip, validateLibraryRecords } from '../lib/backup';
import { hashBytes } from '../lib/image';
import type { StoredImage } from '../types';

export const CLOUD_SETTING = 'privateCloudV1';
const PENDING_UPLOAD = 'pendingCloudUploadV1';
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

interface PendingUpload {
  base: string | null;
  parts: string[];
  images: CloudImage[];
  fingerprint: string;
  count: number;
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
const changed = () => new UserFacingError('Het receptenboek veranderde tijdens het verbinden. Probeer het opnieuw. Er is niets op dit apparaat vervangen.');

function state(code: string, head: CloudHead, images: CloudImage[], hash: string, count: number): CloudAccount {
  const { version, updatedAt, bytes } = head;
  return { code, version, updatedAt, bytes, fingerprint: hash, count, images };
}

async function ensureConnected(expected: CloudAccount | null) {
  const active = await account();
  if (active?.version !== expected?.version || active?.code !== expected?.code) throw changed();
}

function withCloudLock<T>(task: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request('recipe-library-cloud', task) : task();
}

async function acknowledge(previous: CloudAccount | null, saved: CloudAccount) {
  await db.transaction('rw', db.settings, async () => {
    await ensureConnected(previous);
    await setSetting(CLOUD_SETTING, saved);
    await db.settings.delete(PENDING_UPLOAD);
  });
  return saved;
}

function matchesPending(pending: PendingUpload, head: CloudHead) {
  return JSON.stringify(pending.parts) === JSON.stringify(head.parts)
    && JSON.stringify(pending.images.flatMap((image) => image.chunks)) === JSON.stringify(head.files);
}

async function finishPending(code: string, previous: CloudAccount | null, head: CloudHead) {
  const pending = await getSetting<PendingUpload | null>(PENDING_UPLOAD, null);
  if (!pending || pending.base !== (previous?.version ?? null) || !matchesPending(pending, head)) return null;
  return acknowledge(previous, state(code, head, pending.images, pending.fingerprint, pending.count));
}

// First-time setup can also be interrupted just after the server commits.
export function finishFirstUpload(code: string, head: CloudHead) {
  return withCloudLock(async () => {
    await ensureConnected(null);
    return finishPending(code, null, head);
  });
}

export function disconnectCloud() {
  return withCloudLock(() => db.settings.bulkDelete([CLOUD_SETTING, PENDING_UPLOAD]));
}

const invalidBackup = () => new UserFacingError('De cloudkopie kon niet worden gecontroleerd. Je receptenboek op dit apparaat is niet gewijzigd.');

async function readIndex(client: Awaited<ReturnType<typeof cloudStorage>>, head: CloudHead) {
  const data = await client.readIndex(head);
  if (data?.format !== 1 || !Array.isArray(data.images) || !Array.isArray(data.records?.recipes)) throw invalidBackup();
  return { records: data.records as Records, images: data.images as CloudImage[] };
}

export function uploadLibrary(code: string, previous: CloudAccount | null, progress: (value: string) => void, replaceVersion?: string) {
  return withCloudLock(async () => {
    // A second tab in the same browser may have finished while waiting for the lock.
    const active = await account();
    if (previous && active?.code === code) previous = active;
    else await ensureConnected(previous);
    await upload(code, previous, progress, replaceVersion);
  });
}

async function upload(code: string, previous: CloudAccount | null, progress: (value: string) => void, replaceVersion?: string) {
  const client = await cloudStorage(code);
  const local = await snapshot();
  const hash = await fingerprint(local);
  if (!previous && !Object.values(local).some((rows) => rows.length)) {
    throw new UserFacingError('Deze browser heeft geen opgeslagen gegevens. Open de app waar je recepten staan of voeg je eerste recept toe, en maak dan verbinding.');
  }
  if (previous?.count && !local.recipes.length) {
    throw new UserFacingError('Het receptenboek is leeg. Je vorige cloudkopie is beschermd. Voeg een recept toe of zet de cloudkopie terug.');
  }
  const head = await client.head();
  if (replaceVersion && head?.version !== replaceVersion) throw new CloudConflictError();
  if (previous && !head) throw new UserFacingError('Geen cloudback-up gevonden. Je receptenboek op dit apparaat is veilig.');
  if (head && head.version !== previous?.version) {
    const confirmed = await finishPending(code, previous, head);
    if (confirmed) {
      previous = confirmed;
    } else if (previous) {
      // Older versions did not record pending uploads. Check the encrypted index
      // before describing an unacknowledged backup as a real conflict.
      const remote = await readIndex(client, head);
      const remoteHash = await fingerprint(remote.records);
      if (remoteHash === hash || remoteHash === previous.fingerprint) {
        previous = await acknowledge(previous, state(code, head, remote.images, remoteHash, remote.records.recipes.length));
      } else if (replaceVersion !== head.version) {
        throw new CloudConflictError();
      }
    } else {
      throw new CloudConflictError();
    }
  }
  if (previous?.fingerprint === hash && head?.version === previous.version) return;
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
    progress('Foto uploaden: ' + (images.length + 1) + ' van ' + ids.size);
    const image = await db.images.get(id);
    if (!image) throw new UserFacingError('Er ontbreekt een foto. Controleer het recept voordat je een back-up maakt.');
    const { blob, ...meta } = image;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (await hashBytes(bytes) !== id) throw new UserFacingError('Een foto is beschadigd. De vorige back-up is veilig.');
    images.push({ ...meta, chunks: await client.store(bytes, existing) });
  }
  progress('Receptenboek opslaan…');
  const parts = await client.storeIndex({ format: 1, records: local, images }, existing);
  // The server can finish the commit after the tab closes or the connection
  // drops. Record what we sent before that can happen.
  await db.transaction('rw', db.settings, async () => {
    await ensureConnected(previous);
    await setSetting(PENDING_UPLOAD, {
      base: head?.version ?? null, parts, images, fingerprint: hash, count: local.recipes.length,
    } satisfies PendingUpload);
  });
  const committed = await client.commit(head?.version ?? null, parts, images.flatMap((image) => image.chunks));
  await acknowledge(previous, state(code, committed, images, hash, local.recipes.length));
}

async function readVerifiedCopy(code: string, head: CloudHead, progress: (value: string) => void) {
  const client = await cloudStorage(code);
  const { images, records: raw } = await readIndex(client, head);
  const warnings: string[] = [];
  const records = validateLibraryRecords(raw, new Set(images.map((i) => i.id)), warnings);
  if (warnings.length) throw invalidBackup();

  const files = [];
  for (const { chunks, ...meta } of images) {
    progress('Foto controleren: ' + (files.length + 1) + ' van ' + images.length);
    if (!['image/jpeg', 'image/webp', 'image/png'].includes(meta.mimeType)) throw invalidBackup();
    const bytes = await client.read(chunks);
    if (bytes.length !== meta.size || await hashBytes(bytes) !== meta.id) throw invalidBackup();
    files.push({ meta, bytes });
  }
  return { client, images, records, files };
}

export async function exportCloudBackup(code: string, head: CloudHead, progress: (value: string) => void) {
  const { records, files } = await readVerifiedCopy(code, head, progress);
  const date = new Date(head.updatedAt);
  const zip = createBackupZip({ ...records, images: files, settings: [] }, __APP_VERSION__, date);
  return {
    blob: new Blob([zip as Uint8Array<ArrayBuffer>], { type: 'application/zip' }),
    fileName: 'recipe-library-cloud-' + date.toISOString().slice(0, 19).replace(/:/g, '-') + '.zip',
  };
}

export function restoreCloud(code: string, head: CloudHead, before: Records, previous: CloudAccount | null, progress: (value: string) => void) {
  return withCloudLock(async () => {
    const { client, images, records, files } = await readVerifiedCopy(code, head, progress);
    const stored = files.map(({ meta, bytes }) => ({
      ...meta,
      blob: new Blob([bytes], { type: meta.mimeType }),
    }));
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
      await db.settings.delete(PENDING_UPLOAD);
    });
  });
}
