import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

// Run the actual Edge handler locally. Preflight and unsigned calls never need a real client.
const source = readFileSync(new URL('../supabase/functions/coffee-account/index.ts', import.meta.url), 'utf8');
let handle;
runInNewContext(stripTypeScriptTypes(source.replace(/^import .*?;\s*/, '')), {
  Deno: {env: {get: () => undefined}, serve: handler => { handle = handler; }},
  createClient: () => ({}),
  Headers, Response,
});
const request = (origin, method) => handle(new Request('https://example.test/coffee-account', {
  method, headers: {origin, 'Access-Control-Request-Method': 'POST'},
}));

for (const origin of ['https://bmoodcoffee.com', 'capacitor://localhost', 'https://localhost']) {
  test('Cuenta admite ' + origin + ' y sigue exigiendo sesión', async () => {
    const response = await request(origin, 'OPTIONS');
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
    assert.match(response.headers.get('Access-Control-Allow-Headers'), /authorization/);
    assert.match(response.headers.get('Access-Control-Allow-Methods'), /POST/);
    assert.equal((await request(origin, 'POST')).status, 401);
  });
}

test('Cuenta rechaza orígenes no autorizados', async () => {
  for (const origin of ['http://localhost', 'https://localhost.example.test', 'https://localhost:5198', 'null']) {
    for (const method of ['OPTIONS', 'POST']) {
      const response = await request(origin, method);
      assert.equal(response.status, 403);
      assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
    }
  }
});
