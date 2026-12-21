// Render the icons for browser tabs, Android and iOS from the full-bleed master.
// Usage: CHROMIUM_PATH=/path/to/chromium node scripts/generate-icons.mjs
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';

const { chromium } = createRequire(import.meta.url)('playwright');
const source = readFileSync(new URL('../public/cookbook-maskable-512.png', import.meta.url)).toString('base64');
const targets = [
  { file: 'cookbook-logo-64.png', size: 64, rounded: true },
  { file: 'cookbook-icon-192.png', size: 192, rounded: true },
  { file: 'cookbook-icon-512.png', size: 512, rounded: true },
  { file: 'cookbook-touch-180.png', size: 180, rounded: false },
];

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage();
  const images = await page.evaluate(async ({ source, targets }) => {
    const artwork = new Image();
    artwork.src = 'data:image/png;base64,' + source;
    await artwork.decode();

    return targets.map(({ file, size, rounded }) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      if (rounded) {
        ctx.roundRect(0, 0, size, size, size * 0.22);
        ctx.clip();
      }
      ctx.drawImage(artwork, 0, 0, size, size);
      return { file, data: canvas.toDataURL('image/png').split(',')[1] };
    });
  }, { source, targets });
  for (const { file, data } of images) {
    writeFileSync(new URL('../public/' + file, import.meta.url), Buffer.from(data, 'base64'));
    console.log('wrote', file);
  }
} finally {
  await browser.close();
}
