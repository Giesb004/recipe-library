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
  await page.getByText('Herstelbestand kiezen').waitFor();
  return page;
};
const button = (p, name) => p.getByRole('button', { name, exact: true });
const connect = async (p) => {
  await p.getByLabel('Herstelbestand', { exact: true }).setInputFiles({ name: 'recovery.txt', mimeType: 'text/plain', buffer: Buffer.from(code + '\n') });
  await button(p, 'Verbinden met Cloudflare').click();
};
const addItem = async (p, text) => {
  await p.goto(app + 'shopping');
  await p.getByLabel('Nieuwe boodschap').fill(text);
  await button(p, 'Toevoegen').click();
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
  await button(owner, 'Back-up samenvoegen').click();
  await owner.getByText(/Back-up teruggezet/).waitFor();
  assert.equal(requests, 0);
  await owner.goto(settings);
  await owner.waitForTimeout(600);
  await owner.screenshot({path: join(out,'cloud-setup.png')});
  await owner.getByLabel('Of plak je herstelcode').fill('x'.repeat(43));
  await button(owner, 'Verbinden met Cloudflare').click();
  await owner.getByText(/niet herkend/).waitFor();
  await connect(owner);
  await button(owner, 'Back-up starten').waitFor();
  assert.equal(puts, 0);
  await button(owner, 'Back-up starten').click();
  await owner.getByText('Automatische back-up staat aan', { exact: true }).waitFor();
  assert.equal(commits, 1);
  assert.equal(puts, 2);
  await owner.screenshot({path: join(out,'cloud-backup.png')});
  console.log('Passed consent, wrong key, encrypted library and cover upload');
  await owner.context().setOffline(true);
  await owner.getByRole('link',{name:'Boodschappen', exact:true}).first().click();
  await owner.getByLabel('Nieuwe boodschap').fill('Broccoli');
  await button(owner, 'Toevoegen').click();
  await owner.waitForTimeout(2000);
  assert.equal(commits, 1);
  await owner.context().setOffline(false);
  await waitForCommit(owner, 2);
  assert.equal(puts, 3);
  console.log('Passed offline edits and cover deduplication');
  guest = await device();
  await connect(guest);
  await button(guest, 'Terugzetten uit cloud').click();
  await guest.getByText('Automatische back-up staat aan', { exact: true }).waitFor();
  await guest.goto(app+'planner?week=2026-12-21');
  await guest.getByRole('link',{name:/Ovenschotel kip-spinazie/}).waitFor();
  await guest.getByLabel('6 personen').waitFor();
  await guest.goto(app+'shopping');
  await guest.getByText('Broccoli',{exact:true}).waitFor();
  await guest.reload();
  await guest.getByText('Koffie',{exact:true}).waitFor();
  console.log('Passed restoration in second browser, including planner and shopping list');
  loseConfirmation = true;
  await addItem(owner,'Avocado');
  await waitForCommit(owner, 3);
  await owner.goto(settings);
  await owner.getByText(/De cloudback-up is niet gelukt/).waitFor();
  await owner.reload();
  await button(owner, 'Nu back-up maken').click();
  await owner.getByText('De cloudback-up is bijgewerkt.').waitFor();
  assert.equal(commits, 3);
  console.log('Passed same-phone recovery after a lost upload confirmation and app restart');
  await addItem(guest,'Citroen');
  await guest.goto(settings);
  await guest.getByText(/cloudback-up is anders/).waitFor();
  assert.equal(commits,3);
  corrupt = true;
  await button(guest,'Terugzetten uit cloud').click();
  await guest.getByLabel(/Typ HERSTEL/).fill('HERSTEL');
  await button(guest.getByRole('dialog'), 'Terugzetten uit cloud').click();
  await guest.getByText(/De cloudback-up is niet gelukt/).waitFor();
  await guest.goto(app+'shopping');
  await guest.getByText('Citroen',{exact:true}).waitFor();
  assert.equal(commits,3);
  console.log('Passed stale writer rejection, tampered download and local rollback');
  corrupt = false;
  await guest.goto(settings);
  await button(guest, 'Nu back-up maken').click();
  await button(guest, 'Kopie op dit apparaat houden').click();
  const download = guest.waitForEvent('download');
  await button(guest, 'Cloud-ZIP downloaden').click();
  assert.match((await download).suggestedFilename(), /^recipe-library-cloud-.*\.zip$/);
  assert.equal(commits, 3);
  await button(guest, 'Back-up van dit apparaat').click();
  await guest.getByText('De cloudback-up is bijgewerkt.').waitFor();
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
