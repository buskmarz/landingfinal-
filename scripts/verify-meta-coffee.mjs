import {chromium,webkit} from 'playwright';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
const root='https://bmoodcoffee.com';
const file=path.resolve('dist');
await fs.mkdir('output',{recursive:true});
for(const [engine,width] of [[webkit,320],[webkit,390],[chromium,1366]]){
 const browser=await engine.launch({executablePath:process.env[engine.name().toUpperCase()+'_BIN']});
 try{
 const p=await browser.newPage({viewport:{width,height:844},isMobile:width<500,hasTouch:width<500,serviceWorkers:'block'});
 p.setDefaultTimeout(4000);
 const orders=[],events=[],errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.hostname==='connect.facebook.net'){events.push(u.href);return route.fulfill({contentType:'text/javascript',body:'/* stub */'});}
   if(u.origin!==root)return route.abort();
   if(u.pathname==='/api/coffee-product')return route.fulfill({json:{product:{sku:'BMC-NATURAL',currency:'MXN',weight:'200 g',unitPrice:200},checkoutAvailable:true,shipping:{deliveryFee:60,nationalMax:4}}});
   if(u.pathname==='/api/coffee-natural-checkout'){orders.push(route.request().postDataJSON());return route.fulfill({status:503,json:{error:'Reintenta'}});}
   const local=path.join(file,u.pathname,u.pathname.endsWith('/')?'index.html':'');
   if(!local.startsWith(file+'/'))return route.abort();
   return route.fulfill({path:local}).catch(()=>route.abort());
 });
 const checkout=root+'/nuestro-cafe/comprar/';
 await p.goto(root+'/nuestro-cafe/');
 assert.equal(events.length,0);
 await p.locator('[data-choice=no]').click();
 await p.goto(checkout);
 const submit=async()=>{
   await p.locator('[name=name]').fill('Cliente de prueba');
   await p.locator('[name=phone]').fill('2220000000');
   await p.locator('[name=acceptsTerms]').check();
   await p.locator('button[type=submit]').click();
   await p.getByText('Reintenta',{exact:true}).waitFor();
 };
 await p.locator('[data-breakdown]').waitFor();
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await p.screenshot({path:'output/compra-'+width+'.png',fullPage:true});
 await submit();
 assert.equal(events.length,0);assert.ok(!orders[0].meta);
 await p.locator('[data-meta-choice] summary').click();
 await p.locator('[data-choice=yes]').click();
 await p.waitForFunction(()=>window.fbq?.queue.some(e=>e[1]==='InitiateCheckout'));
 await p.reload();await submit();assert.equal(orders[1].meta.consent,true);
 assert.equal(orders[1].requestId,orders[0].requestId);
 await p.goto(root+'/nuestro-cafe/');
 assert.ok(await p.evaluate(()=>window.fbq.queue.some(e=>e[1]==='ViewContent')));
 await p.locator('[data-meta-choice] summary').click();await p.locator('[data-choice=no]').click();
 const count=events.length;
 await p.goto(checkout);assert.equal(events.length,count);
 assert.deepEqual(errors,[]);console.log(engine.name(),width,'OK');
 }finally{await browser.close();}
}
