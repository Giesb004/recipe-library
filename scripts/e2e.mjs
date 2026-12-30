// End-to-end acceptance test in real Chromium against production builds served
// from a GitHub Pages style sub path.
//
//   npm run e2e
//
// Builds v1 and v2 of the app, then walks through the acceptance scenarios.
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from './serve.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');

const BASE = '/recipe-library/';
const PORT = 4319;
const ORIGIN = `http://localhost:${PORT}`;
const APP = `${ORIGIN}${BASE}`;
const OUT = process.env.E2E_OUT ?? join(tmpdir(), 'recipe-e2e');
const SKIP_BUILD = process.env.E2E_SKIP_BUILD === '1';
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

function build(version, outDir) {
  execSync(`npx vite build --outDir ${outDir} --emptyOutDir`, {
    stdio: 'inherit',
    env: { ...process.env, BASE_PATH: BASE, APP_VERSION: version },
  });
}
if (!SKIP_BUILD) {
  build('1.0.0', 'dist-e2e-v1');
  build('1.0.1-e2e', 'dist-e2e-v2');
}
let servedDir = 'dist-e2e-v1';
const server = await startServer(() => servedDir, BASE, PORT);

const results = [];
async function scenario(name, fn) {
  const t = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t });
    console.log(`  ✓ ${name} (${Date.now() - t} ms)`);
  } catch (err) {
    results.push({ name, ok: false, err });
    for (const pg of context.pages()) await pg.screenshot({ path: join(OUT, `FAIL-${results.length}.png`) }).catch(() => undefined);
    console.log(`  ✗ ${name}\n    ${String(err?.stack ?? err).split('\n').slice(0, 4).join('\n    ')}`);
    throw err;
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, acceptDownloads: true });
const page = await context.newPage();
page.on('dialog', (d) => void d.accept()); // window.confirm for "discard changes"
const consoleErrors = [];
page.on('pageerror', (e) => consoleErrors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text());
});

const go = async (hash) => {
  await page.goto(`${APP}#${hash}`);
  await page.waitForLoadState('domcontentloaded');
};
const shot = async (name) => {
  await page.waitForTimeout(400); // let entrance animations finish
  await page.screenshot({ path: join(OUT, `${name}.png`) });
};
const ingredientLines = () => page.locator('section[aria-labelledby="ingredients-heading"] li').allInnerTexts();

const PASTED = `Ovenschotel met kip en spinazie

Dit recept maakte mijn oma altijd op zondag.
Advertentie
Bereidingstijd: 20 min | Oventijd: 35 min
4 personen

Ingrediënten
400 g kipfilet, in blokjes
2 el olijfolie
1 ui, gesnipperd
2-3 teentjes knoflook
300 g verse spinazie
½ tl nootmuskaat
zout en peper naar smaak

Voor de saus:
250 ml kookroom
100 g geraspte kaas

Bereiding
1. Verwarm de oven voor op 200 °C.
2. Verhit de olie in een pan en bak de kip in 5 minuten bruin.
3. Voeg de ui, knoflook en spinazie toe en laat slinken.
4. Schep alles in een ovenschaal, giet de kookroom erover en bestrooi met kaas. Bak 35 minuten.`;

try {
  console.log('\nRecipe Library – end-to-end');

  await scenario('App loads from a sub path and registers a service worker', async () => {
    await go('/');
    await page.getByRole('heading', { name: 'Recepten', exact: true }).waitFor();
    // First load installs the service worker; it controls the page after a reload.
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    const reg = await page.evaluate(async () => {
      const r = await navigator.serviceWorker.ready;
      return { scope: r.scope, active: Boolean(r.active) };
    });
    assert(reg.active && reg.scope.endsWith(BASE), `service worker scope ${reg.scope}`);
    const manifest = await page.evaluate(async () => {
      const href = document.querySelector('link[rel="manifest"]')?.getAttribute('href');
      const res = await fetch(href);
      return res.json();
    });
    assert(manifest.display === 'standalone', 'manifest standalone');
    assert(manifest.icons.some((i) => i.purpose === 'maskable'), 'maskable icon');
    assert(manifest.id === BASE && manifest.start_url === BASE && manifest.scope === BASE, 'app identity, launch URL and scope');
    await context.setOffline(true);
    const sizes = await page.evaluate(async (icons) => {
      const link = (rel) => document.querySelector(`link[rel="${rel}"]`).href;
      return Promise.all([...icons.map(({ src }) => src), link('icon'), link('apple-touch-icon')].map(async (src) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        return `${image.naturalWidth}x${image.naturalHeight}`;
      }));
    }, manifest.icons);
    await context.setOffline(false);
    assert(sizes.join(',') === '192x192,512x512,512x512,64x64,180x180', 'all icon assets load offline at their advertised sizes');
    await context.setOffline(true);
    const fontIsReady = await page.evaluate(async () => {
      await document.fonts.load('700 18px Manrope');
      return [...document.fonts].some((font) => font.family === 'Manrope' && font.status === 'loaded');
    });
    await context.setOffline(false);
    assert(fontIsReady, 'Manrope available offline');
    await shot('01-empty-library');
  });

  await scenario('Open ChatGPT links, accept Android text shares offline and paste from clipboard', async () => {
    const mobile = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const chat = await mobile.newPage();
    chat.setDefaultTimeout(9000);
    const text = '## Bananenpannenkoeken (2 personen)\n\n**Ingrediënten**\n- 1 banaan\n- 2 eieren\n\n**Bereiding**\n1. Prak de banaan en klop de eieren erdoor.\n2. Bak beide kanten gaar.';
    const share = async (value) => {
      await chat.evaluate(async (value) => {
        const manifest = await (await fetch(document.querySelector('link[rel="manifest"]').href)).json();
        const target = manifest.share_target;
        const form = document.createElement('form');
        form.action = target.action;
        form.method = target.method;
        form.enctype = target.enctype;
        const input = document.createElement('textarea');
        input.name = target.params.text;
        input.value = value;
        form.append(input);
        document.body.append(form);
        form.submit();
      }, value);
    };
    try {
      await chat.goto(APP + '#/import?text=' + encodeURIComponent(text));
      await chat.getByRole('heading', { name: 'Recept controleren' }).waitFor();
      assert(await chat.locator('#recipe-title').inputValue() === 'Bananenpannenkoeken', 'title from fragment');
      assert(!chat.url().includes('text='), 'removed recipe fragment');
      await chat.getByRole('button', { name: 'Recept opslaan' }).click();
      await chat.getByRole('heading', { name: 'Bananenpannenkoeken' }).waitFor();
      await chat.evaluate(() => navigator.serviceWorker.ready);
      await chat.reload();
      await chat.waitForFunction(() => navigator.serviceWorker.controller !== null);
      await mobile.setOffline(true);
      await share('https://chatgpt.com/share/example');
      await chat.getByText(/Dit is een link naar een gesprek/).waitFor();
      await share(text.replace('Bananenpannenkoeken', 'Banaan en ei'));
      await chat.getByRole('heading', { name: 'Recept controleren' }).waitFor();
      assert(await chat.locator('#recipe-title').inputValue() === 'Banaan en ei', 'offline POST review');
      await chat.getByRole('button', { name: 'Annuleren' }).first().click();
      await chat.getByRole('button', { name: 'Weggooien' }).click();
      // Discarding returns to the import page; navigating earlier would be undone.
      await chat.getByRole('heading', { name: 'Recept toevoegen' }).waitFor();
      await mobile.setOffline(false);
      await chat.goto(APP + '#/settings?section=storage');
      await chat.getByText(/1\.000 vergelijkbare recepten/).waitFor();
      await chat.screenshot({path: join(OUT, 'storage-estimate.png')});
      await mobile.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
      await chat.goto(APP + '#/import');
      await chat.getByRole('button', { name: 'Plakken uit ChatGPT' }).waitFor();
      await chat.screenshot({path: join(OUT, 'paste-chat.png')});
      await chat.getByText('Opslaglink maken in ChatGPT').click();
      await chat.getByRole('button', { name: 'Opdracht kopiëren' }).click();
      await chat.getByText(/Opdracht gekopieerd/).waitFor();
      assert((await chat.evaluate(() => navigator.clipboard.readText())).includes(APP + '#/import?text='), 'prompt uses installed app URL');
      await chat.evaluate((value) => navigator.clipboard.writeText(value), text);
      await chat.getByRole('button', { name: 'Plakken uit ChatGPT' }).click();
      await chat.getByRole('heading', { name: 'Recept controleren' }).waitFor();
      assert(await chat.locator('#recipe-title').inputValue() === 'Bananenpannenkoeken', 'clipboard review');
    } catch (error) {
      await chat.screenshot({path: join(OUT, 'chat-error.png')});
      throw error;
    } finally {
      await mobile.close();
    }
  });

  await scenario('Use licensed covers and the redesigned library controls offline', async () => {
    const mobile = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const cover = await mobile.newPage();
    const requests = [];
    const thumbnail = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/test.png';
    const source = 'https://commons.wikimedia.org/wiki/File:Tomato_soup.png';
    const data = await cover.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 120;
      canvas.height = 80;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#db4125';
      ctx.fillRect(0, 0, 120, 80);
      return canvas.toDataURL().split(',')[1];
    });
    // Without a Pixabay key the Worker refuses, and the app falls back to Wikimedia Commons.
    let pixabay = false;
    const pixabayRequests = [];
    const photoFile = (id) => `https://pixabay.com/get/soep${id}_640.png`;
    await cover.route('https://pixabay.com/get/**', (route) => route.fulfill({ contentType: 'image/png', body: Buffer.from(data, 'base64') }));
    await cover.route('**/api/photos**', (route) => {
      if (!pixabay) return route.fulfill({ status: 503 });
      const url = new URL(route.request().url());
      pixabayRequests.push(url);
      const headers = { 'Access-Control-Allow-Origin': '*' };
      if (url.pathname.endsWith('/file')) return route.fulfill({ headers, contentType: 'image/png', body: Buffer.from(data, 'base64') });
      const page = Number(url.searchParams.get('page'));
      if (url.searchParams.get('q') === 'tomatensoep basilicum') return route.fulfill({ headers, json: { photos: [], more: false } });
      return route.fulfill({ headers, json: {
        more: page === 1,
        photos: [page * 10, page * 10 + 1].map((id) => ({ id, alt: 'Kom soep ' + id, artist: 'Fotograaf ' + id, page: `https://pixabay.com/photos/soep-${id}/`, thumbnail: photoFile(id), image: photoFile(id) })),
      } });
    });
    await cover.route('https://commons.wikimedia.org/w/api.php?**', (route) => {
      const query = new URL(route.request().url()).searchParams.get('gsrsearch');
      requests.push(query);
      const photo = {
        mime: 'image/png',
        thumburl: thumbnail,
        descriptionurl: source,
        extmetadata: {
          ObjectName: { value: 'Tomato soup' },
          Artist: { value: '<a href="/wiki/User:Example">Example Photographer</a>' },
          LicenseShortName: { value: 'CC BY-SA 4.0' },
          LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' },
        },
      };
      return route.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: query.startsWith('tomato soup') ? {
          query: {
            pages: [
              { title: 'File:Excluded.png', index: 1, imageinfo: [{ ...photo, descriptionurl: source.replace('Tomato_soup', 'Excluded'), extmetadata: { ...photo.extmetadata, ObjectName: { value: 'Excluded' }, Restrictions: { value: 'restrictions' } } }] },
              { title: 'File:Tomato soup.png', index: 2, imageinfo: [photo] },
            ],
          },
        } : {},
      });
    });
    await cover.route(thumbnail, (route) => route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'image/png' },
      body: Buffer.from(data, 'base64'),
    }));

    try {
      const recipe = 'Tomatensoep\n2 personen\nIngrediënten\n2 tomaten\nBereiding\n1. Kook de tomaten.';
      await cover.goto(APP + '#/import?text=' + encodeURIComponent(recipe));
      await cover.getByRole('heading', { name: 'Recept controleren' }).waitFor();
      assert(requests.length === 0, 'photo search waits for user action');
      await cover.getByRole('button', { name: 'Foto zoeken', exact: true }).click();
      await cover.getByText('Geen foto’s gevonden.', { exact: false }).waitFor();
      assert(requests[0] === 'tomatensoep filetype:bitmap', 'only recipe title in search');
      await cover.getByLabel('Zoek een foto').fill('tomato soup');
      await cover.getByRole('button', { name: 'Zoeken', exact: true }).click();
      const result = cover.getByRole('button', { name: 'Gebruik foto:  Tomato soup' });
      await result.waitFor();
      assert(await cover.getByRole('button', { name: 'Gebruik foto:  Excluded' }).count() === 0, 'restricted photo excluded');
      await result.click();
      await cover.getByText(/Verkleind/).waitFor();
      await cover.getByRole('button', { name: 'Recept opslaan', exact: true }).click();
      await cover.getByRole('heading', { name: 'Tomatensoep' }).waitFor();
      await cover.evaluate(() => navigator.serviceWorker.ready);
      await cover.reload();
      await cover.waitForFunction(() => navigator.serviceWorker.controller !== null);
      await mobile.setOffline(true);
      await cover.reload();
      await cover.getByText(/Example Photographer/).waitFor();
      const credit = cover.getByRole('link', { name: 'Tomato soup', exact: true });
      assert(await credit.getAttribute('href') === source, 'links to the original photo');
      await cover.waitForFunction(() => Array.from(document.images).some((img) => img.src.startsWith('blob:') && img.naturalWidth > 0));
      await cover.getByRole('button', { name: 'Recept bewerken' }).click();
      await cover.getByRole('button', { name: 'Verwijderen', exact: true }).click();
      await cover.getByRole('button', { name: 'Recept opslaan', exact: true }).click();
      await cover.getByRole('heading', { name: 'Tomatensoep' }).waitFor();
      assert(await cover.getByText(/Example Photographer/).count() === 0, 'credit removed with the photo');

      // With Pixabay: add a photo straight from the recipe page and load more results.
      await mobile.setOffline(false);
      pixabay = true;
      await cover.getByRole('button', { name: 'Foto toevoegen' }).click();
      await cover.getByRole('button', { name: 'Gebruik foto: Kom soep 10' }).waitFor();
      assert([...pixabayRequests[0].searchParams.keys()].join() === 'q,page,lang' && pixabayRequests[0].searchParams.get('q') === 'tomatensoep', 'only a short query is sent');
      await cover.getByLabel('Zoek een foto').fill('tomatensoep basilicum');
      await cover.getByRole('button', { name: 'Zoeken', exact: true }).click();
      await cover.getByText('Dit zijn foto’s voor “tomatensoep”').waitFor();
      await cover.getByRole('button', { name: 'Meer foto’s' }).click();
      await cover.getByRole('button', { name: 'Gebruik foto: Kom soep 21' }).waitFor();
      assert(await cover.getByRole('list', { name: 'Gevonden foto’s' }).locator('> li').count() === 4, 'results are appended');
      await cover.screenshot({ path: join(OUT, 'photo-search.png') });
      await cover.getByRole('button', { name: 'Gebruik foto: Kom soep 21' }).click();
      const photographer = cover.getByRole('link', { name: 'Foto van Fotograaf 21' });
      await photographer.waitFor();
      assert(await photographer.getAttribute('href') === 'https://pixabay.com/photos/soep-21/', 'photographer credited');
      await cover.screenshot({ path: join(OUT, 'photo-detail.png') });

      await cover.goto(APP + '#/');
      const list = cover.getByRole('list', { name: 'Recepten' });
      await cover.getByRole('button', { name: 'Aan favorieten toevoegen:  Tomatensoep' }).click();
      await cover.getByRole('button', { name: 'Favorieten', exact: true }).click();
      await list.getByRole('heading', { name: 'Tomatensoep' }).waitFor();
      await cover.getByRole('button', { name: 'Lijstweergave' }).click();
      await cover.getByRole('button', { name: 'Filters', exact: true }).click();
      await cover.getByRole('combobox', { name: 'Sorteren op' }).selectOption('alpha');
      await cover.getByRole('button', { name: 'Recepten tonen' }).click();
      await cover.reload();
      // The saved view is read from IndexedDB after the first paint.
      await cover.getByRole('button', { name: 'Lijstweergave', pressed: true }).waitFor();
      await cover.getByRole('button', { name: /Filters/ }).click();
      assert(await cover.getByRole('combobox', { name: 'Sorteren op' }).inputValue() === 'alpha', 'sort persisted');
    } finally {
      await mobile.close();
    }
  });

  await scenario('1. Import a recipe from pasted text', async () => {
    await go('/import');
    await page.getByLabel('Recepttekst').fill(PASTED);
    await page.getByRole('button', { name: 'Recept lezen' }).click();
    await page.getByRole('heading', { name: 'Recept controleren' }).waitFor();
    assert((await page.locator('#recipe-title').inputValue()) === 'Ovenschotel met kip en spinazie', 'title parsed');
    assert((await page.getByLabel('Ingrediënt', { exact: true }).count()) === 9, 'nine ingredients');
    assert((await page.getByLabel(/^Stap \d+$/).count()) === 4, 'four steps');
    await shot('02-import-review');
  });

  await scenario('3. Correct extracted information and save', async () => {
    await page.locator('#recipe-title').fill('Ovenschotel kip-spinazie');
    await page.getByRole('button', { name: 'Recept opslaan' }).click();
    await page.getByRole('heading', { name: 'Ovenschotel kip-spinazie' }).waitFor();
    await shot('03-detail');
  });

  await scenario('4. Change from four to eight servings: quantities double', async () => {
    const before = await ingredientLines();
    assert(before.some((l) => l.startsWith('400 g kipfilet')), `initial ${before}`);
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Meer personen' }).click();
    await page.locator('output').getByText('8 personen').waitFor();
    const after = await ingredientLines();
    const expect = ['800 g kipfilet', '4 el olijfolie', '2 ui', '4–6 teentjes knoflook', '600 g verse spinazie', '1 tl nootmuskaat', 'zout en peper naar smaak', '500 ml kookroom', '200 g geraspte kaas'];
    for (const e of expect) assert(after.some((l) => l.startsWith(e)), `expected "${e}" in ${JSON.stringify(after)}`);
  });

  await scenario('5. Return to four servings: original quantities restored', async () => {
    const original = ['400 g kipfilet', '2 el olijfolie', '1 ui', '2–3 teentjes knoflook', '300 g verse spinazie', '½ tl nootmuskaat', '250 ml kookroom', '100 g geraspte kaas'];
    // Wander through several values first, then reset.
    await page.getByRole('button', { name: 'Minder personen' }).click();
    await page.getByRole('button', { name: 'Minder personen' }).click();
    await page.getByRole('button', { name: 'Minder personen' }).click();
    await page.getByRole('button', { name: /Terug naar 4/ }).click();
    await page.locator('output').getByText('4 personen').waitFor();
    const lines = await ingredientLines();
    for (const e of original) assert(lines.some((l) => l.startsWith(e)), `expected "${e}" in ${JSON.stringify(lines)}`);
    // Stored recipe untouched
    const stored = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const req = indexedDB.open('recipe-library');
          req.onsuccess = () => {
            const tx = req.result.transaction('recipes');
            tx.objectStore('recipes').getAll().onsuccess = (e) => resolve(e.target.result);
          };
        }),
    );
    assert(stored[0].servings === 4 && stored[0].ingredientGroups[0].ingredients[0].quantity === 400, 'stored recipe unchanged');
  });

  await scenario('6. Edit and save a recipe', async () => {
    await page.getByRole('button', { name: 'Recept bewerken' }).click();
    await page.getByRole('heading', { name: 'Recept bewerken' }).waitFor();
    await page.getByLabel('Notities').fill('Lekker met rijst.');
    await page.getByLabel('Nieuwe categorie').fill('Ovenschotels');
    await page.getByLabel('Nieuwe categorie').press('Enter');
    await page.getByLabel('Nieuw label').fill('doordeweeks');
    await page.getByLabel('Nieuw label').press('Enter');
    // Edit an ingredient line and reorder steps
    const first = page.getByLabel('Ingrediënt', { exact: true }).first();
    await first.fill('450 g kipfilet, in blokjes');
    await first.press('Enter');
    await page.getByRole('button', { name: 'Stap 2 omlaag' }).click();
    await shot('04-editor');
    await page.getByRole('button', { name: 'Recept opslaan' }).click();
    await page.getByRole('button', { name: 'Start met koken' }).waitFor();
    await page.getByText('Lekker met rijst.').waitFor();
    const lines = await ingredientLines();
    assert(lines.some((l) => l.startsWith('450 g kipfilet')), `edited ingredient: ${JSON.stringify(lines)}`);
    const steps = await page.locator('ol li').allInnerTexts();
    assert(steps[1].includes('Voeg de ui') && steps[2].includes('Verhit de olie'), `steps reordered: ${steps}`);
  });

  await scenario('Unsaved edits are kept as a draft and restored', async () => {
    await page.getByRole('button', { name: 'Recept bewerken' }).click();
    await page.getByLabel('Notities').fill('Concept-notitie');
    await page.waitForTimeout(800); // autosave debounce
    await page.reload();
    await page.getByText('Je niet-opgeslagen wijzigingen zijn teruggezet.').waitFor();
    assert((await page.getByLabel('Notities').inputValue()) === 'Concept-notitie', 'draft restored');
    await page.getByRole('button', { name: 'Weggooien' }).click();
    assert((await page.getByLabel('Notities').inputValue()) === 'Lekker met rijst.', 'draft discarded');
    await page.getByRole('button', { name: 'Annuleren' }).last().click();
  });

  await scenario('2. Import a recipe from multiple screenshots (OCR)', async () => {
    // Render a recipe as a phone screen and take two overlapping screenshots.
    const phone = await browser.newPage({ viewport: { width: 390, height: 640 }, deviceScaleFactor: 2 });
    await phone.setContent(`<html><body style="margin:0;font:18px/1.5 Helvetica,Arial,sans-serif;color:#111;background:#fff;padding:24px">
      <h1 style="font-size:28px">Classic Banana Bread</h1>
      <p>Prep Time: 15 minutes</p><p>Cook Time: 1 hour</p><p>Servings: 8</p>
      <h2>Ingredients</h2>
      <p>3 ripe bananas, mashed</p><p>1/3 cup melted butter</p><p>3/4 cup sugar</p><p>1 large egg, beaten</p>
      <p>1 teaspoon baking soda</p><p>Pinch of salt</p><p>1 1/2 cups all-purpose flour</p>
      <h2>Instructions</h2>
      <p>1. Preheat the oven to 350°F and butter a loaf pan.</p>
      <p>2. Mash the bananas with a fork until smooth.</p>
      <p>3. Stir in the butter, sugar, egg and baking soda.</p>
      <p>4. Mix in the flour and salt, pour into the pan and bake for 60 minutes.</p>
    </body></html>`);
    const a = join(OUT, 'shot-a.png');
    const b = join(OUT, 'shot-b.png');
    await phone.screenshot({ path: a, clip: { x: 0, y: 0, width: 390, height: 640 } });
    await phone.screenshot({ path: b, fullPage: true, clip: { x: 0, y: 470, width: 390, height: 640 } });
    await phone.close();

    await go('/import');
    await page.getByRole('radio', { name: 'Foto’s' }).click();
    // Add in the wrong order, then fix the order.
    await page.locator('input[type=file][multiple]').setInputFiles([b, a]);
    await page.getByText('Afbeelding 2').waitFor();
    await page.getByRole('button', { name: 'Afbeelding 2 omhoog' }).click();
    await page.getByRole('checkbox', { name: 'Gebruiken als receptfoto' }).first().check();
    await shot('05-screenshots');
    await page.getByRole('button', { name: 'Tekst lezen' }).click();
    await page.getByLabel(/Herkende tekst/).waitFor({ timeout: 120000 });
    const text = await page.getByLabel(/Herkende tekst/).inputValue();
    assert(/Banana Bread/i.test(text), 'OCR found the title');
    assert((text.match(/Mash the bananas/gi) ?? []).length === 1, `overlap removed once: ${text}`);
    await shot('06-ocr-text');
    await page.getByRole('button', { name: 'Recept lezen' }).click();
    await page.getByRole('heading', { name: 'Recept controleren' }).waitFor();
    const title = await page.locator('#recipe-title').inputValue();
    assert(/Banana Bread/i.test(title), `title ${title}`);
    assert((await page.getByLabel('Ingrediënt', { exact: true }).count()) >= 6, 'ingredients recognised');
    assert(await page.getByAltText('Receptfoto').isVisible(), 'cover image set from screenshot');
    await page.getByRole('button', { name: 'Recept opslaan' }).click();
    await page.getByRole('button', { name: 'Start met koken' }).waitFor();
    const steps = await page.locator('ol li').allInnerTexts();
    assert(steps.some((s) => s.includes('°C')), `Fahrenheit converted: ${steps}`);
    // Screenshots are not kept: exactly one image (the chosen cover) is stored.
    const images = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const req = indexedDB.open('recipe-library');
          req.onsuccess = () => {
            req.result.transaction('images').objectStore('images').count().onsuccess = (e) => resolve(e.target.result);
          };
        }),
    );
    assert(images === 1, `one stored image, got ${images}`);
    const cached = await page.evaluate(async () => (await (await caches.open('ocr-assets')).keys()).length);
    assert(cached >= 4, `OCR files cached for offline use after the first online run (${cached})`);
    await shot('07-ocr-detail');
  });

  await scenario('AI requires confirmation, preserves failed input and opens editable text and photo drafts', async () => {
    // Separate storage so these synthetic drafts never affect the library tests.
    const ai = await browser.newPage({ viewport: { width: 360, height: 800 }, serviceWorkers: 'block' });
    const requests = [];
    await ai.route('**/api/recognize', async (route) => {
      const request = route.request();
      requests.push(request.postDataJSON());
      await route.fulfill({
        status: requests.length === 1 ? 401 : 200,
        headers: { 'Access-Control-Allow-Origin': ORIGIN },
        json: {
          title: 'Pannenkoeken', servings: 4, prepTime: 0, cookTime: 15, totalTime: 0,
          groups: [{ name: '', ingredients: ['250 g bloem', '500 ml melk'] }],
          steps: ['Meng het beslag.', 'Bak in de pan.'], notes: '',
        },
      });
    });
    try {
      await ai.goto(APP + '#/import');
      const read = ai.getByRole('button', { name: 'Lezen met AI' });
      const send = ai.getByRole('button', { name: 'Versturen en controleren' });
      const code = ai.getByLabel('Persoonlijke importcode');
      await ai.getByLabel('Recepttekst').fill('Pannenkoeken');
      await read.click();
      await ai.getByRole('button', { name: 'Annuleren' }).click();
      assert(requests.length === 0, 'no upload before explicit consent');
      await read.click();
      await code.fill('wrong-code');
      await send.click();
      await ai.getByRole('alert').getByText(/Controleer je persoonlijke importcode/).waitFor();
      assert((await ai.getByLabel('Recepttekst').inputValue()) === 'Pannenkoeken', 'kept source after failure');
      await code.fill('sample-code-for-mock');
      await ai.getByLabel(/Code onthouden/).check();
      await ai.screenshot({ path: join(OUT, 'ai-confirmation.png') });
      await send.click();
      await ai.getByRole('heading', { name: 'Recept controleren' }).waitFor();
      assert(requests[1].text === 'Pannenkoeken' && !requests[1].photos, 'only selected text');
      assert(await ai.locator('#recipe-title').inputValue() === 'Pannenkoeken', 'AI result editable');
      await ai.locator('#recipe-title').fill('Pannenkoeken met melk');
      await ai.getByRole('button', { name: 'Recept opslaan' }).click();
      await ai.getByRole('heading', { name: 'Pannenkoeken met melk' }).waitFor();
      await ai.goto(APP + '#/import');
      await ai.getByRole('radio', { name: 'Foto’s' }).click();
      await ai.locator('input[type=file][multiple]').setInputFiles([join(OUT, 'shot-a.png'), join(OUT, 'shot-b.png')]);
      await read.click();
      assert((await code.inputValue()) === 'sample-code-for-mock', 'remembered code');
      await send.click();
      await ai.getByRole('heading', { name: 'Recept controleren' }).waitFor();
      assert(requests[2].photos.length === 2 && !requests[2].text, 'only ordered photos');
      assert(requests[2].photos.every((photo) => photo.startsWith('data:image/jpeg;base64,')), 'resized JPEG');
      await ai.getByText(/AI kan recepten verkeerd lezen/).waitFor();
    } finally {
      await ai.close();
    }
  });

  await scenario('Duplicate detection asks before saving', async () => {
    await go('/import');
    await page.getByRole('radio', { name: 'Tekst plakken' }).click();
    await page.getByLabel('Recepttekst').fill(PASTED.replace('Ovenschotel met kip en spinazie', 'Ovenschotel kip-spinazie'));
    await page.getByRole('button', { name: 'Recept lezen' }).click();
    await page.getByRole('button', { name: 'Recept opslaan' }).click();
    await page.getByRole('heading', { name: 'Dit recept lijkt op een ander' }).waitFor();
    await page.getByRole('button', { name: 'Annuleren' }).last().click();
    await page.getByRole('button', { name: 'Annuleren' }).first().click();
    await page.getByRole('button', { name: 'Weggooien' }).click();
    await page.getByRole('heading', { name: 'Recept toevoegen' }).waitFor();
    await go('/');
    await page.getByText('2 recepten').waitFor();
    assert((await page.getByRole('list', { name: 'Recepten' }).locator('> li').count()) === 2, 'still two recipes');
  });

  await scenario('7. Close and reopen the application without losing data', async () => {
    await page.close();
    const reopened = await context.newPage();
    reopened.on('dialog', (d) => void d.accept());
    await reopened.goto(`${APP}#/`);
    await reopened.getByText('Ovenschotel kip-spinazie').waitFor();
    await reopened.getByText(/Banana Bread/i).first().waitFor();
    await reopened.close();
  });

  const p = await context.newPage();
  p.on('dialog', (d) => void d.accept());
  p.on('pageerror', (e) => consoleErrors.push(String(e)));

  await scenario('8. Add recipes to the weekly dinner planner', async () => {
    await p.goto(`${APP}#/planner?week=2026-12-21`);
    await p.getByRole('heading', { name: 'Weekplanner' }).waitFor();
    const addButtons = p.getByRole('button', { name: 'Toevoegen', exact: true });
    await addButtons.nth(0).click();
    await p.getByRole('button', { name: /Ovenschotel kip-spinazie/ }).click();
    await addButtons.nth(2).click();
    await p.getByRole('button', { name: /Banana Bread/i }).click();
    await p.getByRole('link', { name: /Ovenschotel kip-spinazie/ }).waitFor();
    // Plan 6 servings for Monday
    await p.getByRole('button', { name: 'Meer personen' }).first().click();
    await p.getByRole('button', { name: 'Meer personen' }).first().click();
    await p.getByLabel('6 personen').waitFor();
    await p.waitForTimeout(400);
    await p.screenshot({ path: join(OUT, '08-planner.png') });
  });

  await scenario('9. Generate a shopping list grouped by recipe', async () => {
    await p.getByRole('button', { name: 'Boodschappen voor de week' }).click();
    await p.getByRole('button', { name: 'Bekijken' }).click();
    await p.getByRole('heading', { name: 'Boodschappenlijst' }).waitFor();
    const groups = p.locator('section[aria-label]');
    assert((await groups.count()) === 2, 'two recipe groups');
    const first = await groups.nth(0).innerText();
    assert(first.includes('675 g kipfilet') && first.includes('6 personen'), `scaled for 6 servings: ${first}`);
    await p.getByLabel('Nieuwe boodschap').fill('Koffie');
    await p.getByRole('button', { name: 'Toevoegen', exact: true }).click();
    await p.getByText('Zelf toegevoegd').waitFor();
    await p.getByText('675 g kipfilet, in blokjes').click();
    await p.waitForFunction(() => document.querySelectorAll('input[type=checkbox]:checked').length === 1);
    await p.reload();
    await p.getByText('Zelf toegevoegd').waitFor();
    assert(await p.getByRole('checkbox', { name: /675 g kipfilet/ }).isChecked(), 'checkbox state persisted');
    await p.waitForTimeout(400);
    await p.screenshot({ path: join(OUT, '09-shopping.png') });
  });

  await scenario('10. Use cooking mode and persist progress', async () => {
    await p.goto(`${APP}#/`);
    await p.getByText('Ovenschotel kip-spinazie').click();
    await p.getByRole('button', { name: 'Start met koken' }).click();
    await p.getByText('Scherm blijft aan').or(p.getByText(/kan uitgaan/)).first().waitFor();
    await p.getByRole('checkbox', { name: /kipfilet/ }).check({ force: true });
    await p.getByRole('radio', { name: 'Stappen' }).click();
    await p.getByRole('checkbox', { name: /Stap 1/ }).check({ force: true });
    await p.getByRole('button', { name: 'Stap voor stap' }).click();
    await p.getByRole('button', { name: /Volgende/ }).click();
    await p.getByText('Stap 3 van 4').or(p.getByText('Stap 2 van 4')).first().waitFor();
    await p.waitForTimeout(400);
    await p.screenshot({ path: join(OUT, '10-cooking.png') });
    await p.reload();
    await p.getByText(/Stap \d van 4/).waitFor();
    await p.getByText(/[12]\/4 stappen/).waitFor();
    await p.getByRole('radio', { name: 'Ingrediënten' }).click();
    assert(await p.getByRole('checkbox', { name: /kipfilet/ }).isChecked(), 'ingredient check persisted');
  });

  await scenario('11. Export a complete backup and restore it', async () => {
    await p.goto(`${APP}#/settings`);
    const [download] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Back-up downloaden' }).click()]);
    const file = join(OUT, download.suggestedFilename());
    await download.saveAs(file);
    assert(/recipe-library-backup-\d{4}-\d{2}-\d{2}\.zip/.test(file), 'backup filename');
    await p.getByText(/Laatste back-up:/).filter({ hasNotText: 'nog nooit' }).waitFor();
    // Wipe everything, then restore.
    await p.getByRole('button', { name: 'Alle gegevens wissen' }).click();
    await p.getByLabel(/Typ WISSEN/).fill('WISSEN');
    await p.getByRole('button', { name: 'Alles verwijderen' }).click();
    await p.waitForURL(/#\/$/);
    await p.getByText('Je receptenboek is nog leeg').waitFor();
    await p.goto(`${APP}#/settings`);
    await p.locator('input[accept=".zip,application/zip"]').setInputFiles(file);
    await p.getByRole('heading', { name: 'Back-up terugzetten' }).waitFor();
    await p.getByText(/Recepten: 2 · Foto’s: 1/).waitFor();
    await p.getByRole('button', { name: 'Back-up samenvoegen' }).click();
    await p.getByText(/Back-up teruggezet/).waitFor();
    await p.goto(`${APP}#/`);
    await p.getByText('Ovenschotel kip-spinazie').waitFor();
    await p.goto(`${APP}#/shopping`);
    await p.getByText('Koffie').waitFor();
    await p.goto(`${APP}#/planner?week=2026-12-21`);
    await p.getByRole('link', { name: /Banana Bread/i }).waitFor();
    // Invalid file is rejected without touching data
    const bad = join(OUT, 'bad.zip');
    (await import('node:fs')).writeFileSync(bad, 'not a zip');
    await p.goto(`${APP}#/settings`);
    await p.locator('input[accept=".zip,application/zip"]').setInputFiles(bad);
    await p.getByText(/geen geldige back-up/).waitFor();
  });

  await scenario('14. Perform OCR offline after downloading the resources', async () => {
    await p.goto(`${APP}#/settings?section=ocr`);
    await p.getByText('Offline beschikbaar', { exact: true }).or(p.getByRole('button', { name: 'Downloaden voor offline gebruik' })).first().waitFor();
    // Scenario 11 reset all data (including the OCR cache), so this exercises the explicit download.
    if (await p.getByRole('button', { name: 'Downloaden voor offline gebruik' }).isVisible()) {
      await p.getByRole('button', { name: 'Downloaden voor offline gebruik' }).click();
    }
    await p.getByText('Offline beschikbaar', { exact: true }).waitFor({ timeout: 60000 });
    await context.setOffline(true);
    await p.goto(`${APP}#/import`);
    await p.getByRole('radio', { name: 'Foto’s' }).click();
    await p.locator('input[type=file][multiple]').setInputFiles([join(OUT, 'shot-a.png')]);
    await p.getByRole('button', { name: 'Tekst lezen' }).click();
    await p.getByLabel(/Herkende tekst/).waitFor({ timeout: 120000 });
    assert(/Banana/i.test(await p.getByLabel(/Herkende tekst/).inputValue()), 'offline OCR text');
  });

  await scenario('13. Use saved recipes offline', async () => {
    await p.goto(`${APP}#/`);
    await p.reload();
    await p.getByText('Ovenschotel kip-spinazie').click();
    await p.getByRole('heading', { name: 'Ovenschotel kip-spinazie' }).waitFor();
    await context.setOffline(false);
  });

  await scenario('15. Update the application without losing stored data', async () => {
    servedDir = 'dist-e2e-v2';
    await p.goto(`${APP}#/settings`);
    await p.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update());
    await p.getByText('Er is een nieuwe versie').waitFor({ timeout: 30000 });
    await p.getByRole('button', { name: 'Bijwerken' }).click();
    await p.waitForLoadState('load');
    await p.getByText('1.0.1-e2e').waitFor({ timeout: 30000 });
    await p.goto(`${APP}#/`);
    await p.getByText('Ovenschotel kip-spinazie').waitFor();
    await p.getByText(/Banana Bread/i).first().waitFor();
  });

  await scenario('Visual check: desktop and dark mode', async () => {
    await p.setViewportSize({ width: 1280, height: 860 });
    await p.goto(`${APP}#/`);
    await p.getByText('Ovenschotel kip-spinazie').waitFor();
    await p.waitForTimeout(400);
    await p.screenshot({ path: join(OUT, '11-desktop-library.png') });
    await p.getByText('Ovenschotel kip-spinazie').click();
    await p.getByRole('button', { name: 'Start met koken' }).waitFor();
    await p.waitForTimeout(400);
    await p.screenshot({ path: join(OUT, '12-desktop-detail.png') });
    await p.goto(`${APP}#/settings`);
    await p.getByRole('radio', { name: 'Donker' }).click();
    await p.goto(`${APP}#/`);
    await p.getByText('Ovenschotel kip-spinazie').waitFor();
    await p.waitForTimeout(400);
    await p.screenshot({ path: join(OUT, '13-desktop-dark.png') });
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(400);
    await p.screenshot({ path: join(OUT, '14-mobile-dark.png') });
    await p.goto(`${APP}#/settings`);
    await p.waitForTimeout(400);
    await p.screenshot({ path: join(OUT, '15-mobile-settings-dark.png'), fullPage: true });
  });

  const relevant = consoleErrors.filter((e) => !/net::ERR_INTERNET_DISCONNECTED|Failed to fetch|ERR_FAILED/.test(e));
  if (relevant.length) console.log('\nConsole errors:\n  ' + relevant.join('\n  '));
} finally {
  await browser.close();
  server.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} scenarios passed. Screenshots: ${OUT}`);
  process.exitCode = failed ? 1 : 0;
}
