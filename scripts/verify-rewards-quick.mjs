import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,webkit} from 'playwright';
import QRCode from 'qrcode';
const qrImage=await QRCode.toDataURL('BMC-DEMO-123456',{width:420,margin:4});
const root=process.cwd(),out='/tmp/bmc-quick-evidence';await mkdir(out,{recursive:true});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.woff2':'font/woff2'};
for(const [engineName,engine] of Object.entries({chromium,webkit})){
 const browser=await engine.launch();
 try{for(const [name,width,height] of [['iphone',390,844],['mini',320,568],['small',375,667],['pixel',393,727],['tablet',820,1180],['desktop',1440,1000]]){
  const context=await browser.newContext({viewport:{width,height}}),page=await context.newPage();
  const calls=[],errors=[];let existing=false;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.pathname.includes('loyalty-enrollment-auth')){
    if(req.method()==='GET')return route.fulfill({json:{emailVerificationRequired:true,registrationAvailable:true,quickRegistrationAvailable:true,hybridProgramActive:true,cashbackPercent:3,stampMinimumCents:5000}});
    const body=req.postDataJSON();calls.push(body);
    if(body.action==='request'){
     assert.equal(body.email,'cafe@example.test');
     return route.fulfill({json:{challengeId:'demo-challenge'}});
    }
    if(body.action==='verify'){
     assert.equal(body.challengeId,'demo-challenge');assert.equal(body.code,'123456');
     return route.fulfill({json:{emailProof:'test-proof'}});
    }
    assert.equal(body.action,'register_quick');assert.match(body.deviceKey,/^[a-f0-9]{64}$/);
    return route.fulfill({json:{status:existing?'recovery_required':'ready'}});
   }
   if(u.pathname.endsWith('loyalty-portal')){
    if(u.searchParams.get('view')==='wallet')return route.fulfill({json:{ok:true,availability:{apple:true,google:true}}});
    const body=req.method()==='POST'?req.postDataJSON():{};calls.push(body);
    const customer={customer:{name:'Cliente de prueba',qrImage,cardFolio:'BMC-DEMO123456'},profile:{loyaltyProgram:'hybrid',cashbackPct:3,availableCashbackBalance:0,currentProgressVisits:0,visitsPerReward:6},wallet:{passes:[]}};
    if(body.action==='protect_access'){
      assert.equal(body.emailProof,'test-proof');assert.equal(body.deviceKey,calls[0].deviceKey);assert.equal(body.token,'fixture');
      return route.fulfill({json:{ok:true,token:'verified',customer}});
    }
    if(body.action)return route.fulfill({json:{ok:true,installUrl:'https://bmood.test/.netlify/functions/apple-wallet-pass?passId=fixture&token=fixture'}});
    if(req.method()==='POST')assert.ok(body.deviceKey);
    return route.fulfill({json:{ok:true,token:'fixture',customer,canProtectAccess:true}});
   }
   if(u.pathname.endsWith('/apple-wallet-pass'))return route.fulfill({contentType:'text/html',body:'<h1>Wallet aislado</h1>'});
   if(u.hostname!=='bmood.test')return route.fulfill({status:204,body:''});
   const f=resolve(root,`.${u.pathname.endsWith('/')?u.pathname+'index.html':u.pathname}`);
   if(!f.startsWith(root+'/'))return route.abort();
   try{return route.fulfill({body:await readFile(f),contentType:types[extname(f)]||'application/octet-stream'});}catch{return route.fulfill({status:404,body:''});}
  });
  await page.goto('https://bmood.test/recompensas/');
  const form=page.locator('[data-enrollment-form]');await form.waitFor();
  assert.equal(await page.locator('[data-stamp-minimum]').innerText(), '1 sello desde $50');
  assert.equal(await page.getByText('3% de cashback',{exact:true}).isVisible(), true);
  assert.equal(await page.locator('.join-pass .stamp.filled:visible').count(),6);
  assert.equal(await page.getByText('1 bebida gratis',{exact:true}).isVisible(),true);
  await page.evaluate(()=>Promise.all([document.fonts.ready,document.querySelector('.join-pass .pass-signature').decode()]));
  assert.equal(await page.locator('.join-pass .pass-signature').evaluate(img=>img.naturalWidth>0),true);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(height>=664 && width<=480) {
    const submit=await form.locator('button[type=submit]').boundingBox();
    assert.ok(submit.y+submit.height<=height,engineName+' '+name+': submit is fully visible');
  }
  await page.screenshot({path:`${out}/${engineName}-${name}-entry.png`});
  assert.equal(await form.locator('[name=email]').isVisible(),false);
  for (const selector of ['select[name=countryCode]', '.enrollment-check:has([name=privacyAccepted])', '.enrollment-check a']) {
    const area = await form.locator(selector).boundingBox();
    assert.ok(area && area.width >= 44 && area.height >= 44, engineName + ' ' + name + ': ' + selector);
  }
  assert.equal(await form.locator('[name=privacyAccepted]').isChecked(), false);
  await form.locator('[name=name]').fill('Cliente de prueba');await form.locator('[name=phone]').fill('2221234567');
  await form.locator('[name=privacyAccepted]').check();
  await form.screenshot({path:`${out}/${engineName}-${name}-join.png`});
  await page.getByRole('button',{name:'Crear mi tarjeta',exact:true}).click();
  await page.locator('[data-portal-results]:not([hidden])').waitFor();
  assert.equal(calls[0].enrollment.email,'');assert.equal(calls[0].enrollment.birthdayDay,undefined);
  assert.equal(await page.locator('.member-pass .stamp').count(),6);
  assert.equal(await page.locator('.member-pass .stamp.filled').count(),0);
  await page.locator('.member-pass [data-qr-open]').click();
  assert.equal(await page.locator('[data-qr-large]').getAttribute('src'),qrImage);
  await page.locator('[data-qr-dialog] button').click();
  assert.equal(await page.locator('[data-qr-dialog]').isVisible(),false);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.locator('[data-portal-results]').screenshot({path:`${out}/${engineName}-${name}-wallet.png`});
  await page.locator('[data-rewards-portal]').dispatchEvent('enrollment:expired');
  await form.locator('[name=phone]').fill('522221234567');
  await page.locator('[data-resume]').click();
  await page.locator('[data-portal-results]:not([hidden])').waitFor();
  assert.equal(calls.at(-1).deviceKey,calls[0].deviceKey);
  assert.equal(calls.at(-1).phone,'+522221234567');
  await page.getByRole('button',{name:'Agregar a Apple Wallet',exact:true}).click();await page.waitForURL('**/apple-wallet-pass?**');
  await page.goto('https://bmood.test/recompensas/');
  const backup=page.locator('[data-backup]');
  await backup.locator('summary').click();
  await backup.locator('[name=backupEmail]').fill('cafe@example.test');
  await backup.getByRole('button',{name:'Enviar código'}).click();
  await backup.locator('[name=backupCode]').fill('123456');
  await backup.getByRole('button',{name:'Confirmar correo'}).click();
  await backup.waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('bmc-rewards-device')),null);
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('bmood_rewards_portal_token')),'verified');
  await page.getByRole('button',{name:'Salir y cerrar consulta',exact:true}).click();existing=true;
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('bmc-rewards-device')),null);
  await form.locator('[name=name]').fill('Otro intento');await form.locator('[name=phone]').fill('2221234567');await form.locator('[name=privacyAccepted]').check();
  await page.getByRole('button',{name:'Crear mi tarjeta',exact:true}).click();
  await page.getByText('No pudimos crear una tarjeta nueva con estos datos.',{exact:false}).waitFor();
  assert.equal(await form.locator('[name=email]').isVisible(),true);
  assert.equal(await page.locator('[data-portal-results]').isVisible(),false);
  assert.deepEqual(errors,[]);console.log(`${engineName} ${name}: quick signup, Wallet handoff and protected duplicate passed`);await context.close();
 }}finally{await browser.close();}
}
