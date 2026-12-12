// Read-only release check. No JWT, provider sign-in, user data or paid prompts.
const project = process.env.VITE_COFFEE_SUPABASE_URL;
if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(project ?? '')) {
  throw new Error('Falta la URL pública de Supabase de Coffee Lab.');
}

const origins = {web: 'https://bmoodcoffee.com', iOS: 'capacitor://localhost', Android: 'https://localhost'};
const checks = [
  ['cuenta', '/functions/v1/coffee-account', 'POST', 'authorization,apikey,content-type,x-client-info'],
  ['lectura', '/rest/v1/coffee_recipe_libraries', 'GET', 'authorization,apikey,x-client-info'],
  ['guardado', '/rest/v1/rpc/coffee_save_library', 'POST', 'authorization,apikey,content-type,x-client-info'],
];
for (const [platform, origin] of Object.entries(origins)) {
  for (const [name, path, method, requested] of checks) {
    const response = await fetch(project + path, {
      method: 'OPTIONS', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: {origin, 'Access-Control-Request-Method': method, 'Access-Control-Request-Headers': requested},
    });
    const allowed = response.headers.get('access-control-allow-origin');
    const items = name => (response.headers.get(name) ?? '').toLowerCase().split(/,\s*/);
    const headers = items('access-control-allow-headers');
    const ok = response.ok && (allowed === origin || (name !== 'cuenta' && allowed === '*'))
      && items('access-control-allow-methods').includes(method.toLowerCase())
      && requested.split(',').every(header => headers.includes(header));
    console.log([platform, name, 'HTTP ' + response.status, ok ? 'OK' : 'REVISAR'].join(' · '));
    if (!ok) process.exitCode = 1;
  }
}
