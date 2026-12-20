// Run after e2e.mjs with the same E2E_OUT and a built worker/storage.
// Uses an ephemeral SQLite Durable Object and synthetic data only.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { startServer } from './serve.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const { Miniflare, convertV4MiniflareOptions } = createRequire(new URL('../worker/package.json', import.meta.url))('miniflare');
const out = process.env.E2E_OUT ?? join(tmpdir(), 'recipe-e2e');
const fixture = join(out, readdirSync(out).find((file) => file.startsWith('recipe-library-backup-')));
const origin = 'http://localhost:4553';
const app = origin + '/recipe-library/#/';
const settings = app + 'settings?section=cloud';
const code = randomBytes(32).toString('base64url');
const hash = (s) => createHash('sha256').update(s).digest('hex');
const token = hash('recipe-cloud:v1:token:' + code);
const storage = new Miniflare(convertV4MiniflareOptions({
  // workerd does not implement jurisdiction routing. Production uses the EU jurisdiction.
  modules: true, script: readFileSync('worker/storage/.cloudflare/output/v1/workers/default/bundle/index.js', 'utf8')
    .replace('.jurisdiction("eu")', ''),
  compatibilityDate: '2026-12-19', cf: false,
  bindings: { APP_ORIGIN: origin, ACCESS_HASH: hash(token) },
  durableObjects: { LIBRARY: { className: 'Library', useSQLite: true } },
}));
const server = await startServer(() => 'dist', '/recipe-library/', 4553);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
let commits = 0;
let puts = 0;
let requests = 0;
let corrupt = false;
let loseConfirmation = false;
const device = async () => {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(9500);
  page.on('pageerror', (err) => console.error(err.message));
  await page.route('https://*.workers.dev/**', async (route) => {
    const req = route.request();
    const method = req.method();
    const body = req.postDataBuffer();
    const headers = { origin, authorization: req.headers().authorization };
    if (body) headers['content-length'] = String(body.length);
    assert(!JSON.stringify(headers).includes(code));
    assert(!body?.includes(code));
    assert(!body?.includes('kip-spinazie'));
    const res = await storage.dispatchFetch(req.url(), { method, headers, body });
    requests++;
    if (res.ok && method === 'POST') commits++;
    if (res.ok && method === 'PUT') puts++;
    const response = Buffer.from(await res.arrayBuffer());
    if (res.ok && method === 'POST' && loseConfirmation) {
      loseConfirmation = false;
      return route.abort();
    }
    if (corrupt && method === 'GET' && req.url().includes('/chunk')) response[15] ^= 1;
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: response });
  });
  await page.goto(settings);
  await page.getByText('Choose recovery file').waitFor();
  return page;
};
const button = (p, name) => p.getByRole('button', { name, exact: true });
const connect = async (p) => {
  await p.getByLabel('Recovery file', { exact: true }).setInputFiles({ name: 'recovery.txt', mimeType: 'text/plain', buffer: Buffer.from(code + '\n') });
  await button(p, 'Connect to Cloudflare').click();
};
const addItem = async (p, text) => {
  await p.goto(app + 'shopping');
  await p.getByLabel('New shopping item').fill(text);
  await button(p, 'Add').click();
  await p.getByText(text, { exact: true }).waitFor();
};
const waitForCommit = async (p, n) => {
  for (let i = 0; i < 80 && commits < n; i++) await p.waitForTimeout(100);
  assert.equal(commits, n);
};
let owner;
let guest;
try {
  owner = await device();
  await owner.locator('input[accept=".zip,application/zip"]').setInputFiles(fixture);
  await button(owner, 'Merge backup').click();
  await owner.getByText(/Backup restored/).waitFor();
  assert.equal(requests, 0);
  await owner.goto(settings);
  await owner.waitForTimeout(600);
  await owner.screenshot({path: join(out,'cloud-setup.png')});
  await owner.getByLabel('Or paste your recovery code').fill('x'.repeat(43));
  await button(owner, 'Connect to Cloudflare').click();
  await owner.getByText(/not recognised/).waitFor();
  await connect(owner);
  await button(owner, 'Start backup').waitFor();
  assert.equal(puts, 0);
  await button(owner, 'Start backup').click();
  await owner.getByText('Automatic backup on').waitFor();
  assert.equal(commits, 1);
  assert.equal(puts, 2);
  await owner.screenshot({path: join(out,'cloud-backup.png')});
  console.log('Passed consent, wrong key, encrypted library and cover upload');
  await owner.context().setOffline(true);
  await owner.getByRole('link',{name:'Shopping', exact:true}).first().click();
  await owner.getByLabel('New shopping item').fill('Broccoli');
  await button(owner, 'Add').click();
  await owner.waitForTimeout(2000);
  assert.equal(commits, 1);
  await owner.context().setOffline(false);
  await waitForCommit(owner, 2);
  assert.equal(puts, 3);
  console.log('Passed offline edits and cover deduplication');
  guest = await device();
  await connect(guest);
  await button(guest, 'Restore from cloud').click();
  await guest.getByText('Automatic backup on').waitFor();
  await guest.goto(app+'planner?week=2026-12-21');
  await guest.getByRole('link',{name:/Ovenschotel kip-spinazie/}).waitFor();
  await guest.getByLabel('6 servings').waitFor();
  await guest.goto(app+'shopping');
  await guest.getByText('Broccoli',{exact:true}).waitFor();
  await guest.reload();
  await guest.getByText('Koffie',{exact:true}).waitFor();
  console.log('Passed restoration in second browser, including planner and shopping list');
  loseConfirmation = true;
  await addItem(owner,'Avocado');
  await waitForCommit(owner, 3);
  await owner.goto(settings);
  await owner.getByText(/Could not complete the cloud backup/).waitFor();
  await owner.reload();
  await button(owner, 'Back up now').click();
  await owner.getByText('Cloud backup is up to date.').waitFor();
  assert.equal(commits, 3);
  console.log('Passed same-phone recovery after a lost upload confirmation and app restart');
  await addItem(guest,'Citroen');
  await guest.goto(settings);
  await guest.getByText(/cloud backup differs/).waitFor();
  assert.equal(commits,3);
  corrupt = true;
  await button(guest,'Restore from cloud').click();
  await guest.getByLabel(/Type RESTORE/).fill('RESTORE');
  await button(guest.getByRole('dialog'), 'Restore from cloud').click();
  await guest.getByText(/Could not complete the cloud backup/).waitFor();
  await guest.goto(app+'shopping');
  await guest.getByText('Citroen',{exact:true}).waitFor();
  assert.equal(commits,3);
  console.log('Passed stale writer rejection, tampered download and local rollback');
  corrupt = false;
  await guest.goto(settings);
  await button(guest, 'Back up now').click();
  await button(guest, 'Keep this device’s copy').click();
  const download = guest.waitForEvent('download');
  await button(guest, 'Download cloud ZIP').click();
  assert.match((await download).suggestedFilename(), /^recipe-library-cloud-.*\.zip$/);
  assert.equal(commits, 3);
  await button(guest, 'Back up this device').click();
  await guest.getByText('Cloud backup is up to date.').waitFor();
  assert.equal(commits, 4);
  await guest.goto(app+'shopping');
  await guest.getByText('Citroen',{exact:true}).waitFor();
  console.log('Passed exporting then keeping the phone copy without restoring');
} catch (error) {
  for (const [i,page] of [owner,guest].entries()) if (page) {
    await page.screenshot({path:join(out,'cloud-failed-'+i+'.png')});
    console.log((await page.locator('body').innerText()).slice(0,480));
  }
  throw error;
} finally {
  await browser.close();
  await storage.dispose();
  server.close();
}
