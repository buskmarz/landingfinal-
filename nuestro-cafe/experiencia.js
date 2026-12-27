import { pesos, readNaturalProduct } from './producto.js?v=mx';
import { bagDiscounts, coffeePack } from './packs.mjs';

function setCopy(selector, copy) {
  document.querySelectorAll(selector).forEach(element => { element.textContent = copy; });
}

function offerContact(message) {
  setCopy('[data-natural-shipping]', message);
  document.querySelectorAll('[data-natural-checkout-link]').forEach(link => {
    link.href = 'https://wa.me/message/WQWEEODGY6H2P1';
    link.dataset.event = 'click_whatsapp';
    link.textContent = 'WhatsApp';
    link.setAttribute('aria-label', 'Consultar el café por WhatsApp');
  });
}

function setupPacks({product, nationalMax, deliveryFee}) {
  const picker = document.querySelector('[data-pack-picker]');
  const initial = new URLSearchParams(location.search).get('pack');
  const options = picker?.querySelectorAll('[data-pack]');
  const stack = document.querySelector('.bag-stack');
  function displayBags(count) {
    if (!stack) return;
    while (stack.childElementCount > count) stack.lastElementChild.remove();
    while (stack.childElementCount < count) {
      const copy = stack.firstElementChild.cloneNode(true);
      copy.querySelector('img').alt = '';
      stack.append(copy);
    }
    stack.style.setProperty('--slots', .82 + (count - 1) * .47);
    Array.from(stack.children).forEach((bag, i) => {
      const step = i - (count - 1) / 2;
      bag.style.setProperty('--step', step);
      bag.style.setProperty('--depth', Math.abs(step));
      bag.style.zIndex = count - Math.floor(Math.abs(step));
    });
    stack.dispatchEvent(new Event('packchange'));
  }
  function select(count) {
    document.querySelectorAll('[data-natural-checkout-link], [data-cta="home-finca-santa-cruz"]').forEach(link => {
      const url = new URL(link.href);
      if (count === 1) url.searchParams.delete('pack');
      else url.searchParams.set('pack', count);
      link.setAttribute('href', url.pathname + url.search + url.hash);
    });
    options?.forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.pack) === count)));
    const { subtotal, savings } = coffeePack(product.unitPrice, count);
    const price = pesos(subtotal) + ' MXN';
    displayBags(count);
    setCopy('[data-pack-detail]', savings ? 'Ahorras ' + pesos(savings) : bagDiscounts[1] + '% menos en la segunda bolsa');
    const grams = count * parseInt(product.weight, 10);
    setCopy('[data-pack-weight]', grams === 1000 ? '1 kg' : grams + ' g');
    const bags = count === 1 ? '1 bolsa' : count + ' bolsas';
    setCopy('[data-pack-count]', bags);
    setCopy('[data-natural-price]', price);
    setCopy('[data-natural-weight]', bags + ' de ' + product.weight);
    setCopy('[data-natural-shipping]', nationalMax >= count
      ? 'Recogida gratis · Envíos según cobertura'
      : 'Recoge gratis en La Paz · Envío en Puebla por ' + pesos(deliveryFee));
  }
  if (picker) {
    const prices = picker.querySelector('[data-pack-prices]');
    const { bagPrices } = coffeePack(product.unitPrice, bagDiscounts.length);
    bagPrices.forEach((amount, index) => {
      const row = document.createElement('li');
      const price = document.createElement('strong');
      price.textContent = pesos(amount);
      row.append((index + 1) + 'ª bolsa' + (index ? ' (−' + bagDiscounts[index] + '%)' : ''), price);
      prices.append(row);
    });
    options.forEach(button => button.addEventListener('click', () => select(Number(button.dataset.pack))));
    setCopy('.roast [data-natural-checkout-link] span, #bag-dialog [data-natural-checkout-link]', 'Pedir mi café');
    picker.hidden = false;
  }
  if (picker || document.querySelector('#finca-product')) select(/^[1-5]$/.test(initial) ? Number(initial) : 1);
}

async function showCheckoutAvailability() {
  const offer = await readNaturalProduct();
  if (!offer) {
    offerContact('Compra en línea pausada. Consulta disponibilidad con la cafetería.');
    return;
  }
  const { product, deliveryFee } = offer;
  setCopy('[data-natural-price]', pesos(product.unitPrice) + ' MXN');
  setCopy('[data-natural-weight]', 'Bolsa de ' + product.weight);
  setCopy('[data-natural-shipping]', offer.nationalMax ? 'Recoge gratis en La Paz · Envíos a México según cobertura' : 'Recoge gratis en La Paz · Envío en Puebla por ' + pesos(deliveryFee));

  setupPacks(offer);
  // Keep the crawlable product identity. Add a price only after the store confirms it.
  const schema = document.querySelector('#finca-product');
  if (!schema) return;
  const item = JSON.parse(schema.textContent);
  item.offers = {
    '@type': 'Offer',
    url: item.url,
    price: product.unitPrice,
    priceCurrency: product.currency,
    seller: {'@type':'Organization', name:'Better Mood Coffee'},
  };
  schema.textContent = JSON.stringify(item);
}

showCheckoutAvailability().catch(() => offerContact('No pudimos confirmar el precio de la bolsa.'));
