import { pesos, readNaturalProduct } from './producto.js?v=mx';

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
