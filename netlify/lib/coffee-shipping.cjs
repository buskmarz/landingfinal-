const { createHash } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');

const origin = { country_code:'MX', postal_code:'72160', area_level1:'Puebla', area_level2:'Puebla', area_level3:'La Paz' };
// Dimensions in cm, packed weights in kg. Skydropx MX quotations accept 1 kg minimum.
const single = {length:11,width:8,height:21,weight:0.3};
const double = {length:30,width:22,height:16,weight:1};
function boxes(quantity) {
  return [...Array(Math.floor(quantity/2)).fill(double),...(quantity%2 ? [single] : [])];
}
const idPattern = /^[A-Za-z0-9_-]{1,100}$/;
function skyConfig(mode) {
  const { SKYDROPX_CLIENT_ID:clientId, SKYDROPX_CLIENT_SECRET:secret, SKYDROPX_SENDER_PHONE:phone,
    SKYDROPX_MODE:environment, SKYDROPX_MAX_BOXES:maxBoxes } = process.env;
  if (!clientId || !secret || !/^\d{10}$/.test(phone || '') || !['1','2'].includes(maxBoxes) ||
      !['production','sandbox'].includes(mode) || environment !== mode) return null;
  return {clientId, secret, phone, maxBoxes:Number(maxBoxes),
    host: mode === 'production' ? 'https://api-pro.skydropx.com' : 'https://sb-pro.skydropx.com'};
}

let auth, nextSlot = 0;
async function call(config,path,body) {
  // Limit bursts within a warm instance. The provider can also throttle across instances.
  const slot = Math.max(Date.now(), nextSlot);
  nextSlot = slot + 520;
  if (slot > Date.now()) await sleep(slot - Date.now());
  const response = await fetch(config.host + '/api/v1/' + path, {
    method: body ? 'POST' : 'GET', redirect:'error', signal:AbortSignal.timeout(5500),
    headers:{'Content-Type':'application/json',Accept:'application/json',
      ...(path==='oauth/token' ? {} : {Authorization:'Bearer ' + auth.token})},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 401) auth = null;
  if (!response.ok) throw new Error('Skydropx ' + response.status);
  return response.json();
}

async function authorize(config) {
  if (auth?.host === config.host && auth.clientId === config.clientId && auth.until > Date.now()) return;
  const result = await call(config,'oauth/token',{grant_type:'client_credentials',client_id:config.clientId,client_secret:config.secret});
  if (!result.access_token) throw new Error('OAuth');
  auth = {token:result.access_token, host:config.host, clientId:config.clientId,
    until:Date.now() + (Number(result.expires_in || 7200)-120)*1000};
}

function destination(input) {
  const clean = value => typeof value === 'string' ? value.trim().replace(/\s+/gu,' ') : '';
  const values = [input.deliveryState,input.deliveryCity,input.deliveryNeighborhood].map(clean);
  const cp = clean(input.deliveryPostalCode);
  if (!/^\d{5}$/.test(cp) || cp === '00000' || values.some(v=>!v || v.length>80 || /[<>]/.test(v))) return null;
  return {country_code:'MX', postal_code:cp, area_level1:values[0], area_level2:values[1], area_level3:values[2]};
}

function quoteKey(address,quantity,config) {
  return createHash('sha256').update(JSON.stringify([address,quantity,boxes(quantity),origin,config.host,config.clientId])).digest('hex');
}

// PuntoPost Standard requires collection at a point, even when the service is just "Standard".
function pointOnly(rate) {
  const carrier = [rate.provider_name,rate.provider_display_name,rate.provider_service_name,rate.provider_service_code].join(' ');
  return /punto[\s_-]*post|ocurre|pickup[\s_-]*point|oficina|locker/i.test(carrier);
}

function puntoPost(rate) {
  return [rate.provider_name,rate.provider_display_name,rate.provider_service_name,rate.provider_service_code]
    .some(value=>/punto[\s_-]*post/i.test(value || ''));
}

async function officePoints(config,rateId,direction) {
  const params = new URLSearchParams({rate_id:rateId,direction,limit:direction==='pickup'?'1':'15'});
  const result = await call(config,'office_points?'+params);
  if (!Array.isArray(result.data)) throw new Error('Puntos sin confirmar');
  return result.data.flatMap(({id,attributes:a})=>{
    if (!idPattern.test(id || '') || !a?.name || a.country_code!=='MX' || !a.street1 || !/^\d{5}$/.test(a.postal_code)) return [];
    const label = a.short_address || [a.street1,a.street2,a.area_level3,a.postal_code,a.area_level2,a.area_level1].filter(Boolean).join(', ');
    return [{id,name:a.name,address:label,street:a.street1,postalCode:a.postal_code,city:a.area_level2,
      state:a.area_level1,neighborhood:a.area_level3}];
  });
}

async function quote(config,address,quantity) {
  const count = Math.ceil(quantity/2);
  if (!Number.isInteger(quantity) || quantity < 1 || count > config.maxBoxes) throw new Error('Paquete');
  await authorize(config);
  const start = Date.now();
  let data = await call(config,'quotations',{quotation:{address_from:origin,address_to:address,parcels:boxes(quantity).map(box=>({...box,weight:Math.max(1,box.weight),package_protected:false}))}});
  const id = data.id;
  if (!idPattern.test(id || '')) throw new Error('Cotización');
  while (data.is_completed !== true && Date.now()-start < 9500) {
    await sleep(850);
    data = await call(config,'quotations/' + id);
    if (data.id !== id) throw new Error('Cotización');
  }
  if (data.is_completed !== true || !Array.isArray(data.rates)) throw new Error('Tiempo de espera');
  const rates = data.rates.filter(r => r.success === true && r.currency_code === 'MXN' &&
    (!r.country_code || r.country_code === 'MX') && !r.requires_origin_verification &&
    ['approved','coverage_checked','price_found_internal','price_found_external'].includes(r.status) &&
    (count > 1 ? r.shipment_creation_type === 'multipackage' : !r.shipment_creation_type || r.shipment_creation_type === 'single') &&
    idPattern.test(r.id || '') && r.provider_name &&
    /^\d{1,6}(?:\.\d{1,2}0*)?$/.test(String(r.total)) && Number(r.total)>0)
    .sort((a,b)=>Number(a.total)-Number(b.total) || Number(a.days)-Number(b.days));
  const offer = rate => ({quoteId:id,rateId:rate.id,fee:Number(rate.total),carrier:rate.provider_display_name || rate.provider_name,
    service:rate.provider_service_name || '',days:Number.isInteger(Number(rate.days)) && Number(rate.days)>0 ? Number(rate.days) : null,
    count,boxes:boxes(quantity),validUntil:start + 15*60000,issueBy:start + 23*3600000,key:quoteKey(address,quantity,config)});
  const home = rates.find(r=>!pointOnly(r));
  const pickupRate = rates.find(r=>puntoPost(r) && r.office_delivery !== false && r.office_pickup !== false);
  const options = {home:home && offer(home)};
  if (pickupRate) {
    try {
      const [points,origins] = await Promise.all(['delivery','pickup'].map(direction=>officePoints(config,pickupRate.id,direction)));
      if (points.length && origins.length) options.point = {...offer(pickupRate),points,originPoint:origins[0]};
    } catch {
      // A temporary office lookup failure must not discard working doorstep rates.
      options.pointUnavailable = true;
    }
  }
  return options;
}

async function shipment(config,order) {
  const {shipping:s,customer,fulfillment:{deliveryAddress:a}} = order;
  await authorize(config);
  let result;
  if (s.shipmentId) {
    if (!idPattern.test(s.shipmentId)) throw new Error('Envío');
    result = await call(config,'shipments/' + s.shipmentId);
  } else {
    if (s.issueBy <= Date.now()) throw new Error('Vencido');
    result = await call(config,'shipments/',{shipment:{
      rate_id:s.rateId,unique_shipment:true,printing_format:'standard',
      office_delivery:!!s.point,office_pickup:!!s.point,
      ...(s.point ? {office_delivery_point_id:s.point.id,office_pickup_point_id:s.originPoint.id} : {}),
      address_from:{street1:'Av. 13 Poniente 2302/F',name:'Better Mood Coffee',company:'Better Mood Coffee',
        phone:config.phone,email:'bettermoodcoffee@gmail.com',reference:'Better Mood Coffee'},
      address_to:{street1:a.street,name:customer.name,company:customer.name,phone:customer.phone,email:customer.email,
        ...(a.references ? {reference:a.references} : {})},
      packages:Array.from({length:s.count},(_,index)=>({package_number:String(index+1),package_protected:false,
        consignment_note:'50201700',package_type:'4G'})),
    }});
  }
  const id = result.data?.id;
  if (!idPattern.test(id || '') || (s.shipmentId && id !== s.shipmentId)) throw new Error('Guía inválida');
  const attributes = result.data.attributes || {};
  const packages = (result.included || []).map(p=>p.attributes).filter(p=>p?.tracking_number || p?.label_url);
  const tracking = [...new Set([attributes.master_tracking_number,...packages.map(p=>p.tracking_number)].filter(Boolean))];
  const labels = [...new Set(packages.map(p=>p.label_url).filter(url=>typeof url === 'string' && url.startsWith('https://')))];
  const mismatch = attributes.total != null && Number(attributes.total)!==order.shippingFee;
  const review = mismatch || attributes.error_detail || /failed|error|cancel/i.test(attributes.workflow_status || '');
  return {...s,shipmentId:id,tracking,labels,state:review?'review':tracking.length?'issued':'processing'};
}
module.exports = {skyConfig,destination,quoteKey,quote,shipment};
