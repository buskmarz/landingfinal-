import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {ordersWebhook} from '../netlify/functions/coffee-mercadopago-orders-webhook.mjs';
import {attribution,reportPurchase} from '../netlify/lib/coffee-meta.mjs';
const config = {mode:'production',origin:'https://bmoodcoffee.com'};
const request = new Request(config.origin,{headers:{'user-agent':'simulated'}});
const meta = {consent:true,fbp:'fb.1.1798053789895.12345',fbc:'fb.1.1798053789895.fake-click'};
test('Consent, sandbox, no PII, signed payment and duplicate callbacks', async t=>{
  const env = {...process.env}, original = globalThis.fetch;
  t.after(()=>{process.env=env; globalThis.fetch=original;});
  assert.deepEqual(attribution(request,{},config),{});
  assert.deepEqual(attribution(request,{meta},{...config,mode:'sandbox'}),{});
  Object.assign(process.env,{SITE_ID:'3e5fbb47-ea01-4fae-b8d5-d3edd4a7118a', COFFEE_NATURAL_PAYMENT_MODE:'production',
    COFFEE_NATURAL_SITE_URL:config.origin,MERCADOPAGO_ORDERS_APP_ID:'123',MERCADOPAGO_ORDERS_ACCESS_TOKEN:'fake',
    MERCADOPAGO_ORDERS_WEBHOOK_SECRET:'fixture', META_CAPI_ACCESS_TOKEN:'fake-meta'});
  const id='ORD12345678901234567890', ref='BMC-LOCAL-1234ABCD';
  const order={id:ref,product:{sku:'BMC-NATURAL'},quantity:2,totalAmount:460,currency:'MXN',status:'pending_payment',
    customer:{name:'PRIVATE'}, ...attribution(request,{meta},config)};
  let saved=order;
  const store=()=>({getWithMetadata:async()=>({etag:'1',data:saved}),setJSON:async(k,d)=>{saved=d;return {modified:true}}});
  const calls=[];
  const provider={type:'online',id,external_reference:ref,processing_mode:'manual',integration_data:{application_id:'123'},
    total_amount:'460.00',currency:'MXN',status:'action_required',status_detail:'waiting_payment'};
  globalThis.fetch=async(url,opts)=>{
    if(url.startsWith('https://api.mercadopago.com/')) return Response.json(provider);
    calls.push([url,opts]);return Response.json({events_received:1});
  };
  const ts=Date.now(),sig=createHmac('sha256','fixture').update('id:'+id.toLowerCase()+';request-id:fake;ts:'+ts+';').digest('hex');
  const notify=()=>ordersWebhook(new Request(config.origin+'/?type=order&data.id='+id,{method:'POST',headers:{
    'x-request-id':'fake','x-signature':'ts='+ts+',v1='+sig}}),store);
  assert.equal((await notify()).status,200);
  Object.assign(provider,{status:'processed',status_detail:'accredited',total_paid_amount:'1.00'});
  assert.equal((await (await notify()).json()).ignored,'amount_mismatch');
  assert.equal(calls.length,0);
  provider.total_paid_amount='460.00';
  assert.equal((await notify()).status,200);
  assert.equal((await notify()).status,200);
  assert.equal(saved.status,'paid');
  assert.equal(saved.metaAttribution,undefined);
  assert.equal(calls.length,1);
  const [url,opts]=calls[0];
  assert.equal(url,'https://graph.facebook.com/v25.0/1098766229126267/events');
  assert.doesNotMatch(opts.body,/PRIVATE|BMC-LOCAL|fake-meta/);
  const [event]=JSON.parse(opts.body).data;
  assert.equal(event.event_name,'Purchase');
  assert.equal(event.user_data.fbp,meta.fbp);
  assert.equal(event.custom_data.value,460);
  assert.equal(await reportPurchase(saved,config,saved.paidAt),undefined);
  assert.equal(await reportPurchase(order,config,saved.paidAt,async()=>{throw new Error()}),false);
});
