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
const pickupReference = 'BMP-20261215-12345678-1234-1234-1234-123456789012';
const {items} = JSON.parse(await readFile(path.join(root,'menu/catalog.json'), 'utf8'));
const catalog = items.filter(i => !['cold-berry-days','pasteles','panque-de-temporada','frio-jarabe-natural'].includes(i.id))
  .map(i => ({...i, webId:i.id, productId:i.id}));
catalog.push(
  {webId:'cold-barry-days', productId:'pos-berry', name:'Cold Berry Days', price:95},
  {webId:'panque-de-platano', productId:'pos-platano', name:'Panqué de plátano', price:45},
  {webId:'pastel-ferrero-mini', productId:'pos-ferrero', name:'Ferrero mini', price:115},
  {webId:'pastel-lotus-mini', productId:'pos-lotus', name:'Cheesecake Lotus', price:120},
  {webId:'pastel-conejito-mini', productId:'pos-conejito', name:'Conejito mini', price:115, available:false},
);
for (const [engine,width] of [[chromium,1280],[webkit,390],[chromium,320]]) {
  const browser = await engine.launch({executablePath:process.env[engine.name().toUpperCase() + '_BIN']});
  try {
    const page = await browser.newPage({viewport:{width,height:width===320?640:840}, isMobile:width<500,
      hasTouch:width<500, serviceWorkers:'block', reducedMotion:'reduce'});
    page.setDefaultTimeout(5500);
    const errors = [], orders = [], tableOrders = [];
    let pickupOpen = true, offline = false, activeTable = false, lotusAvailable = true;
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', async route => {
      const r = route.request(), url = new URL(r.url());
      if (url.href === redirect) return route.fulfill({contentType:'text/html',body:'Pasarela simulada'});
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/api/table-order') {
        const data = r.method() === 'POST' ? r.postDataJSON() : {};
        switch (data.action || url.searchParams.get('action')) {
          case 'catalog':
            if (offline) return route.fulfill({status:503,json:{}});
            return route.fulfill({json:{items:catalog.filter(i=>lotusAvailable || i.productId!=='pos-lotus'),pickup:{enabled:true,open:pickupOpen,date:'2026-12-15'}}});
          case 'session':
            if (data.token === 'qr-local') activeTable = true;
            return route.fulfill({json:{session:activeTable ?
              {id:'test',tableLabel:'Mesa de prueba',expiresAt:new Date(Date.now()+600000).toISOString()} : null}});
          case 'submit':
            tableOrders.push(data);
            if (tableOrders.length === 1) return route.abort('connectionfailed');
            return route.fulfill({json:{order:{id:'test-order',number:'QA01',status:'received'}}});
          case 'pickup_checkout':
            orders.push(data);
            return route.fulfill({json:{order:{reference:pickupReference},checkoutUrl:redirect}});
          case 'pickup_status': {
            assert.equal(url.searchParams.get('reference'),pickupReference);
            const paid = url.searchParams.get('verify') === '1';
            return route.fulfill({json:{order:{reference:pickupReference,amount:130,fulfillment:'new',
              status:paid?'paid':'pending',code:paid?'QA42':null}}});
          }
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
    assert.equal(await el('[data-category-filter="recetas"]').innerText(),'Especiales');
    assert.equal(await el('[data-detail="frio-jarabe-natural"] span').innerText(),'Ver');
    await click('[data-detail="frio-jarabe-natural"]');
    assert.ok(await el('#add-to-cart').isDisabled());
    await page.keyboard.press('Escape');
    await click('[data-detail="pasteles"]');
    assert.ok(await el('#add-to-cart').isDisabled());
    assert.ok(await el('#dialog-size').isHidden());
    assert.ok(await el('#dialog-description').isHidden());
    assert.equal(await el('[data-id="pasteles"] .dish-description').innerText(),'2 sabores disponibles');
    assert.equal(await el('#dialog-price').innerText(),'Desde $115 MXN');
    assert.ok(await el('#dish-source').evaluate(select=>select.offsetHeight>=44 && select.getBoundingClientRect().right<=innerWidth));
    assert.deepEqual(await el('#dish-source option').evaluateAll(opts=>opts.map(o=>o.value)),['','pos-ferrero','pos-lotus']);
    await el('#dish-source').selectOption('pos-lotus');
    assert.ok(await el('#dish-source').evaluate(select=>select===document.activeElement));
    assert.equal(await el('#dialog-price').innerText(),'$120 MXN');
    assert.equal(await el('#dish-subtotal').innerText(),'$120');
    await click('#add-to-cart');
    await click('[data-detail="panque-de-temporada"]');
    assert.ok(await el('#add-to-cart').isDisabled(), 'One remaining flavor is not an automatic substitution');
    await el('#dish-source').selectOption('pos-platano');
    await click('#add-to-cart');
    await click('[data-detail="cold-berry-days"]');
    await click('#add-to-cart');
    await click('.header-cart');
    assert.equal(await el('#cart-total').innerText(),'$260');
    assert.deepEqual(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('bm-table-cart-v1')).cart.map(l=>l.productId)),['pos-lotus','pos-platano','pos-berry']);
    lotusAvailable = false;
    await page.reload();
    await el('.is-pickup').waitFor();
    await click('.header-cart');
    assert.ok(await el('#pickup-pay').isDisabled(),'Do not substitute sold-out Lotus with Ferrero');
    assert.match(await el('#cart-items').innerText(),/Cheesecake Lotus/);
    for (let i=0;i<3;i++) await el('.remove-item').first().click();
    await click('#continue-menu');
    lotusAvailable = true;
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
    pickupOpen = false;
    await page.reload();
    await el('#table-context-text').filter({hasText:'Recolección no disponible'}).waitFor();
    await click('.header-cart');
    await el('#pickup-closed').waitFor();
    assert.ok(!await el('#pickup-pay').isVisible());
    await el('#refresh-availability').filter({hasText:'Actualizar disponibilidad'}).waitFor();
    offline = true;
    await click('#refresh-availability');
    await el('#cart-status').filter({hasText:'Conservamos tu pedido'}).waitFor();
    offline = false;
    pickupOpen = true;
    await click('#refresh-availability');
    await el('#pickup-pay').waitFor();
    assert.equal(await el('#cart-status').textContent(),'');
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
    await page.goto(menu+'?recoger='+pickupReference);
    await el('#pickup-message').filter({hasText:'Esperando confirmación'}).waitFor();
    assert.ok(await el('#pickup-code').isHidden());
    await click('#pickup-verify');
    await el('#pickup-message').filter({hasText:'Pago confirmado'}).waitFor();
    await el('#pickup-code').filter({hasText:'QA42'}).waitFor();
    assert.equal(orders.length,1);
    await snap('confirmado');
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
    await click('#continue-menu');
    await click('[data-detail="americano"]');
    await click('#add-to-cart');
    await click('.header-cart');
    await click('#submit-order');
    await el('#submit-order').filter({hasText:'Reintentar este mismo pedido'}).waitFor();
    await click('#submit-order');
    await el('#cart-receipt').filter({hasText:'QA01'}).waitFor();
    assert.equal(tableOrders.length,2);
    assert.ok(tableOrders[0].idempotencyKey);
    assert.deepEqual(tableOrders[0],tableOrders[1]);
    await snap('mesa');
    // Restore an oversized draft; neither channel should submit until corrected.
    await page.evaluate(lines => sessionStorage.setItem('bm-table-cart-v1',JSON.stringify({cart:lines,savedAt:Date.now()})),
      catalog.filter(item=>item.price<=80).slice(0,5).map((item,i)=>({
        webId:item.id,productId:item.id,name:item.name,unitPrice:item.price,quantity:i===4?1:6,notes:''
      })));
    await page.goto(menu);
    await el('#table-context.is-active').waitFor();
    await click('.header-cart');
    await el('#cart-limit').filter({hasText:'24 unidades'}).waitFor();
    assert.ok(await el('#submit-order').isDisabled());
    await click('#order-for-pickup');
    assert.ok(await el('#pickup-pay').isDisabled());
    await el('#cart-items [aria-label^="Quitar una unidad"]').first().click();
    assert.ok(await el('#cart-limit').isHidden());
    assert.ok(await el('#pickup-pay').isEnabled());
    await page.goto(origin + '/menu-cholula/');
    for (const id of ['postres', 'extras', 'cafe', 'sin-cafe', 'alimentos', 'funcionales']) {
      const link = '[data-menu-link][href="#' + id + '"]';
      await click(link);
      await el(link + '[aria-current="location"]').waitFor();
      assert.equal(await el('[data-menu-link][aria-current]').count(), 1);
    }
    assert.deepEqual(errors,[]);
    console.log(engine.name(),width,'OK',items.length,'products, filters, pickup recovery, QR, table retry, limits and Cholula categories');
  } finally {await browser.close();}
}
