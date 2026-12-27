const assert = require('node:assert/strict');
const { test } = require('node:test');

test('event quotes keep the whole guest count without a group-size cutoff', async (t) => {
  const shared = require('../netlify/functions/_shared');
  const saved = [];
  t.mock.method(shared, 'loadState', async () => ({}));
  t.mock.method(shared, 'saveState', async state => saved.push(state));
  const { handler } = require('../netlify/functions/catering');
  const quote = guests => handler({
    httpMethod: 'POST',
    headers: {},
    body: JSON.stringify({
      name: 'Prueba', date: '2099-01-01', time: '12:00', guests,
      venue: 'Puebla', setup: 'espresso', preferredContact: 'email',
      email: 'prueba@example.test', privacyAccepted: true,
    }),
  });

  for (const guests of [1, 20, '21', 80, '250']) {
    assert.equal((await quote(guests)).statusCode, 200);
    const { eventRequests, cateringRequests } = saved.at(-1);
    assert.equal(eventRequests[0].guests, Number(guests));
    assert.equal(cateringRequests[0].guests, Number(guests));
  }
  for (const invalid of [0, -1, '21x', 2.5, '', null, true, [20], Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal((await quote(invalid)).statusCode, 400);
  }
  assert.equal(saved.length, 5);
});
