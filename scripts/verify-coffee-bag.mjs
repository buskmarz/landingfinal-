// Run after npm run build. All documents, API responses and payment pages stay local.
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const origin = 'https://bmood.test';
const checkout = origin + '/nuestro-cafe/comprar/';
const redirect = 'https://www.mercadopago.com.mx/checkout/v1/redirect?order_id=ORD1234567890123456';
const product = { sku: 'BMC-NATURAL', title: 'Café natural Finca Santa Cruz', weight: '200 g', unitPrice: 200, currency: 'MXN' };

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch({ executablePath: process.env[engine.name().toUpperCase() + '_BIN'] });
  try {
    const mobile = engine === webkit;
    const page = await browser.newPage({
      viewport: mobile ? { width: 375, height: 812 } : { width: 1366, height: 800 },
      isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce', serviceWorkers: 'block',
    });
    page.setDefaultTimeout(12000);
    const errors = [];
    const orders = [];
    let offer = { checkoutAvailable: true, product: { ...product }, shipping: { deliveryFee: 60 } };
    let response = { status: 503, json: { error: 'Reintenta' } };
    let paymentStatus = 'pending';
    const quotes=[];
    let deliveryDays = 5;
    const {default:postal}=await import('../netlify/functions/coffee-postal.mjs');
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.href === redirect) return route.fulfill({ contentType: 'text/html', body: 'Pasarela simulada' });
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/api/coffee-natural-checkout' && request.method() === 'POST') {
        orders.push(request.postDataJSON());
        return route.fulfill(response);
      }
      if (url.pathname === '/api/coffee-postal') {
        const result=postal(new Request(url));
        return route.fulfill({status:result.status,json:await result.json()});
      }
      if (url.pathname === '/api/coffee-shipping-quote') {
        const payload=request.postDataJSON();
        quotes.push(payload);
        const validUntil=Date.now()+900000;
        const home={carrier:'Prueba',token:'test-'+quotes.length,days:deliveryDays,fee:103.5,validUntil};
        const pointPost={carrier:'PuntoPost',token:'point-'+quotes.length,days:4,fee:51.13,validUntil,
          points:[{id:'p1',name:'Punto de prueba',address:'Av. Ficticia 42, Centro, Ciudad de México'}]};
        return route.fulfill({json:payload.deliveryPostalCode==='06000'?{...home,pointPost}:home});
      }
      if (url.pathname === '/api/coffee-payment-status') {
        return route.fulfill({ json: { order: { id: 'BMC-TEST', paymentStatus } } });
      }
      if (url.pathname + url.search === '/api/coffee-product?product=natural') {
        return route.fulfill(offer ? { json: offer } : { status: 503, json: {} });
      }
      if (request.method() !== 'GET') return route.abort();
      const filename = path.join(dist, url.pathname, url.pathname.endsWith('/') ? 'index.html' : '');
      assert.ok(filename.startsWith(dist));
      return route.fulfill({ path: filename });
    });

    const price = page.locator('[data-natural-price]').first();
    const total = page.locator('[data-coffee-total]');
    const status = page.locator('[data-coffee-checkout-status]');
    const submit = page.locator('[type=submit]');
    const confirm = page.locator('[name=acceptsTerms]');
    await page.goto(origin + '/cafe-de-especialidad-puebla/');
    const bagEntry = page.locator(mobile ? '[data-cta="especialidad-mobile-bolsa"]' : '[data-cta="especialidad-bolsa"]');
    await bagEntry.click();
    await page.waitForURL(origin + '/nuestro-cafe/');
    await page.goto(origin + '/?utm_source=instagram&utm_campaign=finca200');
    assert.equal(await page.locator('.quick-menu').isVisible(), mobile);
    assert.equal(await page.locator('.quick-menu').getAttribute('href'), '/menu/');
    await price.getByText('$200 MXN').waitFor();
    assert.equal(await page.locator('.roast [data-natural-weight]').innerText(), 'Bolsa de 200 g');
    assert.ok(await page.locator('.roast__photo').evaluate(img => img.naturalWidth === 1254 && img.src.endsWith('/finca-200g.webp')));
    const viewer = page.locator('#bag-dialog');
    await page.locator('.spin-open').click();
    await viewer.getByText(/Arrastra la bolsa|Vista frontal/).waitFor();
    assert.equal(await viewer.locator('[data-natural-price]').textContent(), '$200 MXN');
    assert.equal(await viewer.locator('a').getAttribute('href'), '/nuestro-cafe/comprar/');
    const slider = viewer.getByRole('slider');
    if (await slider.isVisible()) {
      await slider.press('ArrowRight');
      assert.equal(await slider.inputValue(), '1');
    }
    await page.keyboard.press('Escape');
    await viewer.waitFor({ state: 'hidden' });

    await page.locator('[data-category="alimentos"]').click();
    assert.equal(await page.locator('.home-menu__items a').first().getAttribute('href'), '/menu/?producto=chilaquiles');
    await page.locator('[data-category="recetas"]').click();
    assert.match(await page.locator('.home-menu__items').innerText(), /Latte Calm/);
    await page.locator('[data-cups="2"]').click();
    assert.match(await page.locator('.recipe').innerText(), /30 g.*480 g/);
    assert.equal(await page.locator('[data-cta="home-v60"]').evaluate(link => link.href), origin + '/coffee-lab/#method=v60&dose=30&ratio=16');
    assert.equal(await page.locator('.bar-film video').getAttribute('src'), null);

    await page.getByRole('button', { name: 'Café en bolsa' }).click();
    const bagAnswer = (await page.locator('#guide-answer').innerText()).replace(/\s+/g,' ');
    assert.match(bagAnswer, /200 g por \$200 MXN\b.*Recoge gratis en La Paz.*Envío en Puebla por \$60\b/);
    assert.equal(await page.locator('#guide-answer a').getAttribute('href'), '/nuestro-cafe/comprar/');
    await page.locator('.roast .button--outline').click();
    await page.waitForURL(origin + '/nuestro-cafe/');
    await price.getByText('$200 MXN').waitFor();
    const schema = JSON.parse(await page.locator('#finca-product').textContent());
    assert.equal(schema.offers.price,200);
    assert.equal(schema.offers.url,'https://bmoodcoffee.com/nuestro-cafe/');
    assert.equal(schema.weight.value,200);
    assert.equal(await page.locator('.coffee-origin__photo img').evaluate(async img => {await img.decode();return img.naturalWidth > 0;}), true);
    await page.locator('.coffee-origin [data-natural-checkout-link]').click();
    await page.waitForURL(checkout);
    await total.getByText('$200 MXN').waitFor();
    await page.locator('[name=name]').fill('Prueba local');
    await page.locator('[name=phone]').fill('123');
    await confirm.check();
    assert.equal(await page.locator('form').evaluate(form => form.checkValidity()), false);
    await page.locator('[name=phone]').fill('+52 000 000 0000');
    await page.locator('[value=delivery]').check();
    assert.equal(await total.innerText(), '$260 MXN');
    assert.equal(await page.locator('form').evaluate(form => form.checkValidity()), false);
    await page.locator('[name=deliveryStreet]').fill('Calle de prueba 1');
    await page.locator('[name=deliveryNeighborhood]').fill('Colonia ficticia');
    await page.locator('[value=pickup]').check();
    await submit.click();
    await status.getByText('Reintenta').waitFor();
    assert.equal(orders[0].campaignChannel, 'instagram');
    assert.equal(orders[0].fulfillmentMethod, 'pickup');
    assert.equal(orders[0].expectedTotal, 200);
    assert.ok(!('deliveryStreet' in orders[0]) && !('deliveryNeighborhood' in orders[0]));
    response = { json: { orderId: 'BMC-TEST', checkoutUrl: 'https://untrusted.test/' } };
    await submit.click();
    await status.getByText('No pudimos verificar el enlace de pago.').waitFor();
    assert.equal(orders[0].requestId, orders[1].requestId);

    await page.locator('[name=quantity]').selectOption('2');
    await page.locator('[value=delivery]').check();
    assert.equal(await total.innerText(), '$460 MXN');
    offer.product.unitPrice = 205;
    response = { status: 409, json: {} };
    await submit.click();
    await status.getByText(/Cambió el importe/).waitFor();
    assert.equal(orders[2].expectedTotal, 460);
    assert.equal(orders[2].deliveryStreet, 'Calle de prueba 1');
    assert.notEqual(orders[2].requestId, orders[0].requestId);
    assert.equal(await total.innerText(), '$470 MXN');
    assert.equal(await confirm.isChecked(), false);
    await confirm.check();
    response = { json: { orderId: 'BMC-TEST', checkoutUrl: redirect } };
    await submit.click();
    await page.waitForURL(redirect);
    assert.equal(orders[3].expectedTotal, 470);
    assert.equal(orders.length, 4);

    await page.goto(origin + '/nuestro-cafe/pago/?order=BMC-TEST');
    await page.getByText(/pendiente de confirmación/).waitFor();
    paymentStatus = 'paid';
    await page.locator('[data-refresh-order]').click();
    await page.getByText(/Pago confirmado/).waitFor();
    offer.shipping.nationalMax = 4;
    offer.product.unitPrice = 200;
    await page.goto(checkout);
    await page.locator('[value=national]').check();
    assert.ok(await submit.isDisabled());
    const cp=page.locator('[name=deliveryPostalCode]');
    const point=page.locator('[name=pickupPointId]');
    const collect=page.locator('[value=point]');
    await cp.fill('06000');
    await total.getByText('$303.50 MXN').waitFor();
    const timeWindow = page.getByText(/de 1 a 5 días hábiles/);
    const homeTime = page.locator('[data-home-rate] small');
    assert.ok(await timeWindow.isVisible());
    assert.match(await homeTime.innerText(), /Hasta 5 días hábiles aprox/);
    assert.match(await page.locator('[data-point-rate] small').innerText(), /Hasta 4 días hábiles aprox/);
    assert.equal(quotes[0].deliveryPostalCode,'06000');
    assert.ok(!('phone' in quotes[0]) && !('email' in quotes[0]));
    await collect.check();
    assert.ok(await submit.isDisabled());
    await point.selectOption('p1');
    await total.getByText('$251.13 MXN').waitFor();
    assert.ok(await page.locator('[name=deliveryStreet]').isHidden());
    assert.equal(await page.locator('[data-options] .is-selected input').getAttribute('value'),'point');
    assert.ok(await page.locator('[data-point-address]').getByText(/Av. Ficticia/).isVisible());
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
    if (process.env.SHIP_EVIDENCE) await page.screenshot({path:process.env.SHIP_EVIDENCE+'/'+engine.name()+'.jpg',fullPage:true});
    deliveryDays = 1;
    await page.locator('[name=quantity]').selectOption('3');
    await total.getByText('$703.50 MXN').waitFor();
    assert.match(await homeTime.innerText(), /1 día hábil aprox/);
    deliveryDays = 7;
    assert.ok(await point.isHidden());
    await cp.fill('22000');
    await page.locator('[data-colony] option[value="Zona Centro"]').waitFor({state:'attached'});
    assert.ok(await submit.isDisabled());
    await page.locator('[data-colony]').selectOption('Zona Centro');
    await total.getByText('$703.50 MXN').waitFor();
    assert.ok(await timeWindow.isHidden());
    assert.match(await homeTime.innerText(), /Hasta 7 días hábiles aprox/);
    deliveryDays = null;
    assert.ok(await collect.isHidden());
    assert.ok(await page.getByText(/solo hay entrega a domicilio/).isVisible());
    assert.ok(await page.locator('[name=deliveryStreet]').isVisible());
    await cp.fill('06000');
    await collect.check();
    assert.ok(await timeWindow.isHidden());
    assert.match(await homeTime.innerText(), /Plazo por confirmar/);
    await point.selectOption('p1');
    for (const [name,value] of Object.entries({name:'Prueba local',phone:'2220000000',email:'test@example.test'}))
      await page.locator('[name='+name+']').fill(value);
    await confirm.check();
    await submit.click();
    await page.waitForURL(redirect);
    assert.equal(orders.at(-1).quoteToken,'point-4');
    assert.equal(orders.at(-1).expectedTotal,651.13);
    assert.equal(orders.at(-1).pickupPointId,'p1');
    assert.ok(!('deliveryStreet' in orders.at(-1)));
    assert.equal(orders.at(-1).deliveryNeighborhood,'Centro (Área 1)');
    await page.goto(origin + '/nuestro-cafe/?utm_campaign=finca200&utm_source=invalid-source');
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('bm-finca-channel')),null);
    offer.product.weight = '250 g';
    await page.goto(checkout);
    await page.locator('[data-retry]').waitFor();
    assert.ok(await submit.isHidden());
    offer.product.weight = '200 g';
    offer.checkoutAvailable = false;
    await page.goto(origin);
    await page.locator('.roast a[href^="https://wa.me"]').waitFor();
    assert.equal(await price.textContent(), '');
    offer = null;
    await page.goto(checkout);
    await page.locator('[data-retry]').waitFor();
    assert.ok(await submit.isHidden());
    offer = { checkoutAvailable: true, product, shipping: {} };
    await page.locator('[data-retry]').click();
    await status.getByText(/No pudimos consultar/).waitFor();
    assert.ok(await submit.isHidden());
    offer.shipping.deliveryFee = 60;
    await page.locator('[data-retry]').click();
    await total.getByText('$200 MXN').waitFor();
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'OK · bag, guide, pickup, local and national delivery, retry, changed price, simulated payment, unavailable store');
  } finally {
    await browser.close();
  }
}
