// Discounts apply to each bag, never to previous bags or delivery.
export const bagDiscounts = [0, 5, 10, 15, 20];

export function coffeePack(unitPrice, quantity) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > bagDiscounts.length) {
    throw new RangeError('Pack no disponible');
  }
  const base = Math.round(unitPrice * 100);
  const cents = bagDiscounts.slice(0, quantity).map(percent => Math.round(base * (100 - percent) / 100));
  const sum = cents.reduce((total, price) => total + price, 0);
  return {
    bagPrices: cents.map(value => value / 100),
    subtotal: sum / 100,
    savings: (quantity * base - sum) / 100,
  };
}
