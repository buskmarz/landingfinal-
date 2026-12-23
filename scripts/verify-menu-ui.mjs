// Run after npm run build. Fulfill every request locally, including the payment redirect.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
import path from 'node:path';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const origin = 'https://bmood.test';
const menu = origin + '/menu/';
const redirect = 'https://www.mercadopago.com.mx/checkout/v1/redirect?order_id=ORD1234567890123456';
const {items} = JSON.parse(await readFile(path.join(root,'menu/catalog.json'), 'utf8'));
const catalog = items.map(i => ({...i, webId:i.id, productId:i.id}));
for (const [engine,width] of [[chromium,1280],[webkit,390],[chromium,320]]) {
  const browser = await engine.launch({executablePath:process.env[engine.name().toUpperCase() + '_BIN']});
  try {
    const page = await browser.newPage({viewport:{width,height:width===320?640:840}, isMobile:width<500,
      hasTouch:width<500, serviceWorkers:'block', reducedMotion:'reduce'});
    page.setDefaultTimeout(5500);
    const errors = [], orders = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', async route => {
      const r = route.request(), url = new URL(r.url());
      if (url.href === redirect) return route.fulfill({contentType:'text/html',body:'Pasarela simulada'});
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/api/table-order') {
        const data = r.method() === 'POST' ? r.postDataJSON() : {};
        switch (data.action || url.searchParams.get('action')) {
          case 'catalog': return route.fulfill({json:{items:catalog,pickup:{enabled:true,open:true,date:'2026-12-15'}}});
          case 'session': return route.fulfill({json:{session:data.token === 'qr-local' ?
            {id:'test',tableLabel:'Mesa de prueba',expiresAt:new Date(Date.now()+600000).toISOString()} : null}});
          case 'pickup_checkout':
            orders.push(data);
            return route.fulfill({json:{order:{reference:'BMP-20261215-12345678-1234-1234-1234-123456789012'},checkoutUrl:redirect}});
          default: return route.abort();
        }
      }
      if (url.pathname === '/api/coffee-product') return route.fulfill({json:{checkoutAvailable:true,
        product:{weight:'200 g',unitPrice:200,sku:'BMC-NATURAL',currency:'MXN'},shipping:{deliveryFee:60}}});
      if (r.method() !== 'GET') return route.abort();
      const file = path.join(root,url.pathname,url.pathname.endsWith('/')?'index.html':'');
      assert.ok(file.startsWith(root));
      return route.fulfill({path:file});
    });
    const el = s => page.locator(s);
    const click = s => el(s).click();
    const snap = async name => {
      if(process.env.MENU_EVIDENCE) await page.screenshot({path:path.join(process.env.MENU_EVIDENCE,width+'-'+name+'.jpg')});
    };
    await page.goto(menu);
    await el('.is-pickup').waitFor();
    assert.ok(await el('.menu-cover img').evaluate(i=>i.complete && i.naturalWidth>0 && i.src.includes('v60-ceramica')));
    assert.equal(await el('.dish:visible').count(),items.length);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    for(const key of new Set(items.map(x=>x.category))) {
      await click('[data-category-filter="'+key+'"]');
      assert.equal(await el('.dish:visible').count(),items.filter(x=>x.category===key).length);
      assert.ok(await el('.dish:visible').evaluateAll(rows=>rows.every(el=>el.scrollWidth<=el.clientWidth+1)));
    }
    await el('#menu-search').fill('inexistente');
    await click('#empty-reset');
    await click('#budget-filter');
    assert.equal(await el('.dish:visible').count(),items.filter(x=>x.price<=75).length);
    await click('#clear-filters');
    await click('.pick-toggle');
    await click('[data-taste="frio"]');
    assert.ok(await el('[data-id="cold-brew"]').isVisible());
    await el('#menu-search').fill('hario');
    assert.equal(await el('.dish:visible').count(),1);
    await click('[data-detail="brewed-coffee"]');
    await click('#dish-plus');
    await snap('detail');
    await click('#add-to-cart');
    assert.equal(await el('[data-detail="brewed-coffee"] span').textContent(),'2');
    await page.reload();
    await click('.header-cart');
    await el('#pickup-form').waitFor();
    await snap('pickup');
    assert.match(await el('#pickup-pay').innerText(),/130[.,]00/);
    await el('[name=name]').fill('Prueba local');
    await el('[name=phone]').fill('0000000000');
    await click('#pickup-pay');
    await page.waitForURL(redirect);
    assert.equal(orders.length,1);
    assert.equal(orders[0].items[0].quantity,2);
    assert.equal(orders[0].items[0].productId,'brewed-coffee');
    assert.ok(!('table' in orders[0]));
    await page.goto(menu+'?producto=latte#mesa=qr-local');
    await el('#table-context.is-active').waitFor();
    assert.ok(!page.url().includes('qr-local'));
    await click('#add-to-cart');
    await click('.header-cart');
    await el('#submit-order').waitFor();
    assert.ok(await el('#submit-order').isEnabled());
    await click('#order-for-pickup');
    await el('#pickup-form').waitFor();
    await click('#order-in-table');
    await el('#submit-order').waitFor();
    await click('.remove-item');
    await el('#cart-empty').waitFor();
    await page.goto(origin + '/menu-cholula/');
    for (const id of ['postres', 'extras', 'cafe', 'sin-cafe', 'alimentos', 'funcionales']) {
      const link = '[data-menu-link][href="#' + id + '"]';
      await click(link);
      await el(link + '[aria-current="location"]').waitFor();
      assert.equal(await el('[data-menu-link][aria-current]').count(), 1);
    }
    assert.deepEqual(errors,[]);
    console.log(engine.name(),width,'OK',items.length,'products, filters, pickup, QR, order switching, cart and Cholula categories');
  } finally {await browser.close();}
}
