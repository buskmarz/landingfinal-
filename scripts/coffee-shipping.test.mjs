import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHmac} from 'node:crypto';
import {shippingQuote} from '../netlify/functions/coffee-shipping-quote.mjs';
import {naturalCheckout} from '../netlify/functions/coffee-natural-checkout.mjs';
import {staffNaturalOrders} from '../netlify/functions/coffee-natural-orders-staff.mjs';
import {ordersWebhook} from '../netlify/functions/coffee-mercadopago-orders-webhook.mjs';
import {publicOrder} from '../netlify/functions/coffee-commerce-shared.js';
import {skyConfig} from '../netlify/lib/coffee-shipping.cjs';

test('Cotización, pago firmado, compra de la guía y rastreo sin datos privados',async t=>{
  const origin='https://coffee-preview.example.test';
  Object.assign(process.env,{
    SITE_ID:'fixture',COFFEE_NATURAL_PAYMENT_MODE:'sandbox',COFFEE_NATURAL_SITE_URL:origin,
    MERCADOPAGO_ORDERS_APP_ID:'123456',MERCADOPAGO_ORDERS_ACCESS_TOKEN:'fake',
    MERCADOPAGO_ORDERS_WEBHOOK_SECRET:'fixture',ADMIN_SECRET:'staff-test',SKYDROPX_MODE:'sandbox',
    SKYDROPX_CLIENT_ID:'fake',SKYDROPX_CLIENT_SECRET:'fake',SKYDROPX_SENDER_PHONE:'2220000000',
    SKYDROPX_MAX_BOXES:'2',COFFEE_NATURAL_WEIGHT:'200 g',COFFEE_NATURAL_PRICE:'200',
  });
  assert.equal(skyConfig('production'),null);
  const data=new Map();
  const store={
    getWithMetadata:async k=>structuredClone(data.get(k)),
    async setJSON(k,value,opts){
      if ((opts.onlyIfNew && data.has(k)) || (opts.onlyIfMatch && opts.onlyIfMatch!==data.get(k)?.etag)) return {modified:false};
      data.set(k,{etag:randomUUID(),data:structuredClone(value)});return {modified:true};
    },
  };
  const request=(payload,secret='staff-test')=>new Request(origin+'/api/test',{method:'POST',
    headers:{origin,'content-type':'application/json','x-admin-secret':secret},body:JSON.stringify(payload)});
  const args=[{},()=>store,async()=>({allowed:true})];
  const dest={deliveryState:'Ciudad de México',deliveryCity:'Cuauhtémoc',deliveryNeighborhood:'Centro',deliveryPostalCode:'06000',quantity:1};
  const quote=overrides=>shippingQuote(request({...dest,...overrides}),...args);
  const staff=(body,secret)=>staffNaturalOrders(request(body,secret),()=>store);
  const providerId='ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9';
  let payment,labels=0,parcels,quotationId,shipment;
  const rates=[
    {id:'tarifa',currency_code:'MXN',total:'103.50',provider_name:'Ficticia',success:true,status:'approved',days:2},
  ];
  rates.push({...rates[0],total:'1',requires_origin_verification:true},{...rates[0],total:'2',currency_code:'USD'});
  let officeStatus='empty';
  const pointOnly = {...rates[0],id:'pickup-rate',office_delivery:true,office_pickup:true,provider_name:'punto_post',provider_display_name:'PuntoPost',provider_service_name:'Standard',total:'51.13'};
  rates.push(pointOnly);
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    const body=options.body && JSON.parse(options.body);
    const target=new URL(url);
    if(target.hostname==='api.mercadopago.com'){
      if(body){
        const pointOrder = body.items[1].title.includes('PuntoPost');
        assert.equal(body.total_amount,pointOrder?'251.13':'303.50');
        assert.equal(body.items[1].unit_price,pointOrder?'51.13':'103.50');
        assert.match(body.items[1].title,/nacional|PuntoPost/);
        payment={...body,id:providerId,currency:'MXN',integration_data:{application_id:'123456'},
          checkout_url:'https://www.mercadopago.com.mx/checkout/v1/redirect?order_id='+providerId};
      }
      return Response.json({...payment,status:'processed',status_detail:'accredited',total_paid_amount:payment.total_amount});
    }
    assert.equal(target.hostname,'sb-pro.skydropx.com');
    switch(target.pathname){
      case '/api/v1/oauth/token':return Response.json({access_token:'mock'});
      case '/api/v1/quotations':
        parcels=body.quotation.parcels;
        assert.equal(body.quotation.address_to.postal_code,'06000');
        quotationId=randomUUID();
        return Response.json({id:quotationId,is_completed:parcels.length===2,rates:parcels.length===2?[{...rates[0],shipment_creation_type:'multipackage'}]:[]});
      case '/api/v1/quotations/'+quotationId:return Response.json({id:quotationId,is_completed:true,rates});
      case '/api/v1/office_points': {
        assert.equal(target.searchParams.get('rate_id'),'pickup-rate');
        const pickup = target.searchParams.get('direction')==='pickup';
        if (officeStatus==='error') return new Response(null,{status:503});
        if (officeStatus==='empty' || (pickup && officeStatus==='noOrigin')) return Response.json({data:[]});
        return Response.json({data:[{id:pickup?'origin-id':'store-id',attributes:{country_code:'MX',postal_code:pickup?'72160':'06000',
          name:pickup?'Origen':'Destino',street1:'Calle ficticia 1',area_level1:'Estado',area_level2:'Municipio',area_level3:'Centro'}}]});
      }
      case '/api/v1/shipments/':
        labels++;shipment=body.shipment;
        return Response.json({data:{id:'mockshipment',attributes:{workflow_status:'pending'}}},{status:202});
      case '/api/v1/shipments/mockshipment':
        return Response.json({data:{id:'mockshipment',attributes:{total:'103.50',workflow_status:'success'}},
          included:[{attributes:{label_url:'https://example.test/private-label',tracking_number:'TEST123'}}]});
      default:throw Error('Unexpected request');
    }
  });
  assert.equal((await quote({deliveryPostalCode:'100'})).status,400);
  assert.equal((await quote({quantity:5})).status,400);
  for(const quantity of [3,4]){
    assert.equal((await quote({quantity})).status,200);
    assert.deepEqual(parcels.map(p=>p.length),quantity===3?[30,11]:[30,30]);
  }
  const rate=await (await quote()).json();
  assert.equal(rate.fee,103.5);
  assert.deepEqual(parcels,[{length:11,width:8,height:21,weight:1,package_protected:false}]);
  assert.equal(rate.rateId,undefined);
  const order={...dest,quoteToken:rate.token,fulfillmentMethod:'national',name:'Persona de prueba',phone:'+522220000000',
    email:'test@example.test',deliveryStreet:'Calle de prueba 15',expectedTotal:303.5,requestId:randomUUID(),acceptsTerms:true};
  const pay=override=>naturalCheckout(request({...order,...override}),...args);
  assert.equal((await pay({expectedTotal:201})).status,409);
  assert.equal((await pay({deliveryNeighborhood:'Otra'})).status,409);
  assert.equal((await pay({quantity:2})).status,409);
  assert.equal((await pay({email:''})).status,400);
  const key='quotes/'+rate.token+'.json';
  const expiration=data.get(key).data.validUntil;
  data.get(key).data.validUntil=0;
  assert.equal((await pay()).status,409);
  data.get(key).data.validUntil=expiration;
  const {orderId:id}=await (await pay()).json();
  assert.ok(id);
  assert.equal((await pay()).status,200);
  assert.equal((await pay({requestId:randomUUID()})).status,409);
  const label={id,status:'label',confirmFee:103.5};
  assert.equal((await staff(label)).status,409);
  assert.equal((await staff(label,'wrong')).status,401);
  const ts=Date.now().toString();
  const sig=createHmac('sha256','fixture').update('id:'+providerId+';request-id:test;ts:'+ts+';').digest('hex');
  const webhook=()=>ordersWebhook(new Request(origin+'/?type=order&data.id='+providerId,{method:'POST',
    headers:{'x-request-id':'test','x-signature':'ts='+ts+',v1='+sig}}),()=>store);
  assert.equal((await webhook()).status,200);
  assert.equal((await webhook()).status,200);
  assert.equal(labels,0);
  assert.equal((await staff({...label,confirmFee:1})).status,409);
  assert.equal((await staff({id,status:'ready'})).status,409);
  const results=await Promise.all([staff(label),staff(label)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.equal(shipment.unique_shipment,true);
  assert.equal(shipment.address_to.phone,'2220000000');
  assert.equal(shipment.packages[0].consignment_note,'50201700');
  assert.equal((await staff({id,status:'track'})).status,200);
  assert.equal(labels,1);
  const record=data.get('orders/'+id+'.json').data;
  assert.equal(record.shipping.boxes[0].weight,0.3);
  const view=publicOrder(record);
  assert.deepEqual(view.tracking.numbers,['TEST123']);
  assert.doesNotMatch(JSON.stringify(view),/private-label|06000|Persona de prueba|example.test/);
  assert.equal((await staff({id,status:'ready'})).status,200);
  assert.equal((await staff({id,status:'fulfilled'})).status,200);
  assert.equal((await staff(label)).status,409);
  const id2='BMC-SIMULADO-12345678';
  const manualKey='orders/'+id2+'.json';
  data.set(manualKey,{etag:'expired',data:{...record,id:id2,
    shipping:{...record.shipping,shipmentId:null,state:'quoted',issueBy:0,tracking:[],labels:[]}}});
  assert.equal((await staff({...label,id:id2})).status,409);
  assert.equal((await staff({id:id2,status:'manual',tracking:'TEST0123',carrier:'Prueba'})).status,200);
  assert.equal((await staff({...label,id:id2})).status,409);
  assert.equal(labels,1);
  assert.equal(rate.pointPost,undefined);
  officeStatus='noOrigin';
  assert.equal((await (await quote()).json()).pointPost,undefined);
  officeStatus='error';
  const fallback=await (await quote()).json();
  assert.equal(fallback.fee,103.5);
  assert.equal(fallback.pointUnavailable,true);
  officeStatus='ok';
  const both=await (await quote()).json();
  assert.equal(both.pointPost.points.length,1);
  assert.equal(both.pointPost.fee,51.13);
  assert.ok(!JSON.stringify(both).includes('origin-id'));
  const pointOrder={requestId:randomUUID(),expectedTotal:251.13,quoteToken:both.pointPost.token,pickupPointId:'store-id',deliveryStreet:''};
  assert.equal((await pay({...pointOrder,pickupPointId:'other'})).status,409);
  assert.equal((await pay({...pointOrder,pickupPointId:null,deliveryStreet:'Intento 1'})).status,409);
  assert.equal((await pay({...pointOrder,quoteToken:both.token})).status,409);
  const paid=await (await pay(pointOrder)).json();
  assert.ok(paid.orderId);
  assert.equal((await webhook()).status,200);
  assert.equal((await staff({id:paid.orderId,status:'label',confirmFee:51.13})).status,200);
  assert.equal(shipment.office_pickup_point_id,'origin-id');
  assert.equal(shipment.office_delivery_point_id,'store-id');
  assert.equal(shipment.address_to.street1,'Calle ficticia 1');
  assert.equal(shipment.office_delivery,true);
  assert.equal(shipment.office_pickup,true);
  const viewPoint=publicOrder(data.get('orders/'+paid.orderId+'.json').data);
  assert.equal(viewPoint.pickupPoint.name,'Destino');
  assert.ok(!JSON.stringify(viewPoint).includes('origin-id'));
  rates.splice(0,rates.length,pointOnly);
  const onlyPoint=await (await quote()).json();
  assert.equal(onlyPoint.token,undefined);
  assert.equal(onlyPoint.pointPost.fee,51.13);
  officeStatus='empty';
  assert.equal((await quote()).status,422);
  rates.length=0;
  assert.equal((await quote()).status,422);
});

test('El CP conserva el cero inicial y permite elegir entre varias colonias',async()=>{
  const {default:postal}=await import('../netlify/functions/coffee-postal.mjs');
  const get=cp=>postal(new Request('https://test.example/?cp='+cp));
  assert.equal((await get('06000').json()).city,'Cuauhtémoc');
  assert.ok((await get('72160').json()).neighborhoods.includes('La Paz'));
  assert.equal(get('123').status,400);
  assert.equal(get('00000').status,404);
});
