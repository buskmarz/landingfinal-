// Run after build-public whenever the 3D model or its textures change.
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dist = new URL('../dist/', import.meta.url);
const origin = 'https://bmood.test';
const browser = await chromium.launch({executablePath: process.env.CHROMIUM_BIN});
try {
  const page = await browser.newPage({serviceWorkers: 'block'});
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body: '<!doctype html><title>Finca Santa Cruz</title>'});
    return route.fulfill({path: fileURLToPath(new URL('.' + url.pathname, dist))});
  });
  await page.goto(origin);
  const result = await page.evaluate(async () => {
    const { createBag } = await import('/nuestro-cafe/giro.js');
    const draw = await createBag();
    const size = 384;
    const atlas = document.createElement('canvas');
    atlas.width = atlas.height = size * 6;
    const ctx = atlas.getContext('2d');
    for (let i = 0; i < 36; i++) {
      const x = i % 6 * size, y = Math.floor(i / 6) * size;
      ctx.drawImage(draw(i * 10, size), x, y);
      if (!ctx.getImageData(x + size / 2, y + size / 2, 1, 1).data[3]) {
        throw new Error('Fotograma vacío: ' + i);
      }
    }
    draw.dispose();
    return atlas.toDataURL('image/webp', .91);
  });
  if (!result.startsWith('data:image/webp;base64,')) throw new Error('WebP no disponible');
  const bytes = Buffer.from(result.split(',')[1], 'base64');
  await writeFile(new URL('../assets/home/giro-200g.webp', import.meta.url), bytes);
  console.log('36 vistas, ' + Math.ceil(bytes.length / 1024) + ' KiB');
} finally {
  await browser.close();
}
