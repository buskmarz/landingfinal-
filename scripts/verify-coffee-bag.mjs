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
    assert.equal(await page.locator('[data-pack-count]').innerText(), '1 bolsa');
    assert.equal(await page.locator('[data-pack-weight]').innerText(), '200 g');
    const deal = page.locator('.pack-deal summary');
    assert.equal(await deal.innerText(), '5% menos en la segunda bolsa');
    await deal.press('Enter');
    const rows = page.locator('[data-pack-prices] li');
    await rows.first().waitFor();
    assert.deepEqual(await rows.locator('strong').allTextContents(), ['$200', '$190', '$180', '$170', '$160']);
    await deal.press('Enter');
    assert.ok(await rows.first().isHidden());
    assert.deepEqual(await page.locator('video[data-clip]').evaluateAll(clips => clips.map(v => v.dataset.clip)),
      ['/assets/home/mar-panoramico-1080.mp4', '/assets/home/seda-vertido.mp4', '/assets/home/mesa-v60.mp4']);
    const filmBox = await page.locator('.bar-film').boundingBox();
    assert.equal(filmBox.x, 0);
    assert.equal(filmBox.width, page.viewportSize().width);
    assert.ok(filmBox.width > filmBox.height);
    assert.ok((await page.locator('#hero-title').boundingBox()).y >= filmBox.y + filmBox.height);
    const directions = page.locator('#location .roast-actions a');
    assert.equal(await directions.count(), 1);
    assert.equal(await directions.innerText(), 'Cómo llegar');
    assert.match(await directions.getAttribute('href'), /^https:\/\/maps\.app\.goo\.gl\//);
    assert.equal(await page.getByText('Espacio con Wi-Fi').count(), 0);
    const hours = page.locator('#location .visit-hours summary');
    await hours.click();
    await page.locator('#location .visit-hours dl').waitFor();
    await hours.click();
    assert.equal(await page.locator('.home-rewards img[src*="moody"]').count(), 0);
    const benefits = page.locator('#rewards');
    assert.equal(await benefits.locator('button').count(), 0);
    const activeBenefit = benefits.locator('#home-rewards-title .is-active:not([aria-hidden="true"])');
    assert.match(await activeBenefit.innerText(), /6 sellos/);
    assert.deepEqual(await benefits.locator('a').evaluateAll(links => links.map(a => a.getAttribute('href'))),
      ['/recompensas/', '/recompensas/#mi-tarjeta']);
    assert.equal(await page.locator('#guia img[src*="moody"]').count(), 1);
    assert.equal(await page.locator('.footer-quick a').count(), 9);
    assert.equal(await page.locator('#home-menu-title').innerText(), 'Pide en línea');
    assert.equal(await page.locator('[data-cta="home-full-menu"]').getAttribute('href'), '/menu/');
    assert.equal(await page.locator('[data-category="recetas"]').innerText(), 'Especiales');
    assert.equal(await page.locator('.bag-stack img').count(), 1);
    assert.ok(await page.locator('video[data-clip]').evaluateAll(clips => clips.every(video =>
      !video.src && video.poster.endsWith('.webp') && video.muted && video.playsInline)));
    for (const n of [2,3,4,5]) {
      await page.locator('[data-pack="'+n+'"]').click();
      assert.equal(await page.locator('[data-pack-weight]').innerText(), n === 5 ? '1 kg' : (200 * n) + ' g');
      assert.equal(await page.locator('[data-pack][aria-pressed="true"]').getAttribute('data-pack'), String(n));
      assert.equal(await price.innerText(), '$'+[0,200,390,570,740,900][n]+' MXN');
      assert.equal(await page.locator('.bag-stack img').count(),n);
      assert.ok((await page.locator('[data-pack-detail]').innerText()).includes('Ahorras $'+[0,0,10,30,60,100][n]));
      assert.equal(await page.locator('.roast [data-natural-checkout-link]').getAttribute('href'), '/nuestro-cafe/comprar/?pack='+n);
    }
    await page.getByRole('button', { name: 'Café en bolsa' }).click();
    assert.match(await page.locator('#guide-answer').innerText(), /5 bolsas de 200 g por \$900 MXN/);
    assert.equal(await page.locator('#guide-answer a').getAttribute('href'),'/nuestro-cafe/comprar/?pack=5');
    await page.locator('[data-pack="1"]').click();
    const viewer = page.locator('#bag-dialog');
    const range = page.locator('.spin-controls input');
    const bag = page.locator('.bag-stack');
    await range.press('Home');
    await range.press('ArrowRight');
    await bag.locator('canvas:visible').waitFor();
    assert.equal(await range.inputValue(), '1');
    await bag.press('Enter');
    await viewer.locator('canvas:visible').waitFor();
    assert.equal(await viewer.locator('[data-natural-price]').textContent(), '$200 MXN');
    assert.equal(await viewer.locator('a').getAttribute('href'), '/nuestro-cafe/comprar/');
    const slider = viewer.getByRole('slider');
    assert.equal(await slider.inputValue(), '1');
    await slider.press('ArrowRight');
    assert.equal(await slider.inputValue(), '2');
    assert.equal(await range.inputValue(), '2');
    await page.keyboard.press('Escape');
    await viewer.waitFor({ state: 'hidden' });
    await page.waitForSelector('.bag-stack:focus');
    await range.press('End');
    assert.equal(await range.inputValue(), '360');
    // A moving thumb alone is not a successful rotation. Sample the actual label.
    const waitForFace = (count, front) => page.waitForFunction(({count, front}) => {
      const canvases = [...document.querySelectorAll('.bag-stack canvas:not([hidden])')];
      return canvases.length === count && canvases.every(canvas => {
        const [r,g,b,a] = canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
        return a > 220 && (front ? r > 170 && g > 110 && b < 95 : r < 110 && g < 110 && b < 110);
      });
    }, {count, front});
    await waitForFace(1, true);
    await range.evaluate(input => {
      input.value = '180';
      input.dispatchEvent(new Event('input', {bubbles:true}));
    });
    await waitForFace(1, false);
    await page.locator('[data-pack="3"]').click();
    await waitForFace(3, false);
    await range.press('Home');
    await waitForFace(3, true);
    await page.locator('[data-pack="1"]').click();
    await waitForFace(1, true);

    await page.locator('[data-category="alimentos"]').click();
    assert.equal(await page.locator('.home-menu__items a').first().getAttribute('href'), '/menu/?producto=chilaquiles');
    await page.locator('[data-category="recetas"]').click();
    assert.match(await page.locator('.home-menu__items').innerText(), /Latte Calm/);
    await page.locator('[data-cups="2"]').click();
    assert.match(await page.locator('.recipe').innerText(), /30 g.*480 g/);
    assert.equal(await page.locator('[data-cta="home-v60"]').evaluate(link => link.href), origin + '/coffee-lab/#method=v60&dose=30&ratio=16');
    assert.equal(await page.locator('.bar-film video').getAttribute('src'), null);

    // Exhaust all quality levels, then retry without reloading the landing page.
    const unavailable = '**/assets/home/mar-panoramico-*.mp4';
    const attempts = new Set();
    await page.route(unavailable, route => {
      attempts.add(path.basename(route.request().url()));
      return route.abort();
    });
    assert.equal(await page.locator('.bar-film button, .bar-film video[controls]').count(), 0);
    assert.equal(await page.locator('.bar-film video[loop][muted][playsinline]').count(), 1);
    assert.equal(await page.locator('.story-image .film-toggle:not([hidden])').count(), 2);
    await page.locator('.bar-film').scrollIntoViewIfNeeded();
    for (let i = 0; i < 2; i++) {
      attempts.clear();
      const started = page.waitForRequest('**/assets/home/mar-panoramico-720.mp4');
      if (i === 0) await page.emulateMedia({ reducedMotion: 'no-preference' });
      else await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await started;
      await page.locator('.bar-film video:not([src])').waitFor();
      assert.deepEqual([...attempts], mobile ? ['mar-panoramico-720.mp4']
        : ['mar-panoramico-1080.mp4', 'mar-panoramico-720.mp4']);
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.unroute(unavailable);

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
    assert.equal(await total.innerText(), '$450 MXN');
    offer.product.unitPrice = 205;
    response = { status: 409, json: {} };
    await submit.click();
    await status.getByText(/Cambió el importe/).waitFor();
    assert.equal(orders[2].expectedTotal, 450);
    assert.equal(orders[2].deliveryStreet, 'Calle de prueba 1');
    assert.notEqual(orders[2].requestId, orders[0].requestId);
    assert.equal(await total.innerText(), '$459.75 MXN');
    assert.equal(await confirm.isChecked(), false);
    await confirm.check();
    response = { json: { orderId: 'BMC-TEST', checkoutUrl: redirect } };
    await submit.click();
    await page.waitForURL(redirect);
    assert.equal(orders[3].expectedTotal, 459.75);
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
    await total.getByText('$673.50 MXN').waitFor();
    assert.match(await homeTime.innerText(), /1 día hábil aprox/);
    deliveryDays = 7;
    assert.ok(await point.isHidden());
    await cp.fill('22000');
    await page.locator('[data-colony] option[value="Zona Centro"]').waitFor({state:'attached'});
    assert.ok(await submit.isDisabled());
    await page.locator('[data-colony]').selectOption('Zona Centro');
    await total.getByText('$673.50 MXN').waitFor();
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
    assert.equal(orders.at(-1).expectedTotal,621.13);
    assert.equal(orders.at(-1).pickupPointId,'p1');
    assert.ok(!('deliveryStreet' in orders.at(-1)));
    assert.equal(orders.at(-1).deliveryNeighborhood,'Centro (Área 1)');
    await page.goto(checkout + '?pack=5');
    await total.getByText('$900 MXN').waitFor();
    assert.ok(await page.locator('[data-national-option]').isHidden());
    await page.locator('[value=delivery]').check();
    assert.equal(await total.innerText(), '$960 MXN');
    await page.locator('[name=quantity]').selectOption('4');
    await page.locator('[value=national]').check();
    await page.locator('[name=quantity]').selectOption('5');
    assert.ok(await submit.isDisabled());
    assert.ok(await page.locator('[data-pack-limit]').isVisible());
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
    // Test the automatic cycle without waiting fifteen real seconds or affecting checkout timers.
    await page.clock.install();
    await page.goto(origin + '/#rewards');
    await benefits.scrollIntoViewIfNeeded();
    // Intersection and motion preference changes arrive on a real browser frame.
    const waitInView = () => benefits.evaluate(el => new Promise(resolve => {
      const observer = new IntersectionObserver(([entry]) => {
        if (entry.intersectionRatio < 0.4) return;
        observer.disconnect();
        resolve();
      }, { threshold: 0.4 });
      observer.observe(el);
    }));
    await waitInView();
    await page.clock.fastForward(5500);
    assert.match(await activeBenefit.innerText(), /6 sellos/);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await waitInView();
    const bannerHeight = await benefits.evaluate(el => el.offsetHeight);
    for (const benefit of [/cashback/, /saldo/, /6 sellos/]) {
      await page.clock.fastForward(5000);
      assert.match(await activeBenefit.innerText(), benefit);
      assert.equal(await benefits.evaluate(el => el.offsetHeight), bannerHeight);
    }
    await benefits.getByRole('link', { name: 'Crear mi tarjeta' }).focus();
    await page.clock.fastForward(5000);
    assert.match(await activeBenefit.innerText(), /6 sellos/);
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'OK · directions, automated Rewards, bag, guide, pickup, local and national delivery, retry, changed price, simulated payment, unavailable store');
  } finally {
    await browser.close();
  }
}
