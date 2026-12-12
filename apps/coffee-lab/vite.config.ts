import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
export default defineConfig({
 base: '/coffee-lab/',
 plugins: [react(), {
  name: 'coffee-lab-offline-routes',
  generateBundle(_, bundle) {
   // Warm lazy views, without preloading 3D or remote accounts on first paint.
   const assets=Object.keys(bundle).filter(file=>/\.(js|css)$/.test(file)
    && !/^assets\/(three\.|OrbitControls|coffee-3d|dist-|supabase)/.test(file));
   this.emitFile({type:'asset',fileName:'offline-assets.json',source:JSON.stringify(assets)});
  }
 }],
 server: {proxy: {'/coffee-lab/api/': 'http://127.0.0.1:5199'}},
 preview: {proxy: {'/coffee-lab/api/': 'http://127.0.0.1:5199'}},
 resolve: {alias: {'@': fileURLToPath(new URL('.', import.meta.url))}},
 build: {outDir: 'dist', emptyOutDir: true},
});
