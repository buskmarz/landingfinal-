const currency = new Intl.NumberFormat('es-MX', {
  style: 'currency', currency: 'MXN', minimumFractionDigits: 0, maximumFractionDigits: 2,
});

export function pesos(amount) {
  return Number.isInteger(amount) ? currency.format(amount) : new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN',minimumFractionDigits:2}).format(amount);
}

export async function readNaturalProduct() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch('/api/coffee-product?product=natural', {
      cache: 'no-store', signal: controller.signal,
    });
    if (!response.ok) throw new Error('Disponibilidad sin confirmar');
    const { product, shipping, checkoutAvailable } = await response.json();
    if (checkoutAvailable === false) return null;
    if (checkoutAvailable !== true || product?.sku !== 'BMC-NATURAL' ||
        product.currency !== 'MXN' || !Number.isFinite(product.unitPrice) || product.unitPrice <= 0 ||
        product.weight !== '200 g' || !Number.isFinite(shipping?.deliveryFee) || shipping.deliveryFee < 0) {
      throw new Error('Datos de compra incompletos');
    }
    return { product, deliveryFee: shipping.deliveryFee, nationalMax: [2,4].includes(shipping.nationalMax) ? shipping.nationalMax : 0 };
  } finally {
    clearTimeout(timeout);
  }
}
