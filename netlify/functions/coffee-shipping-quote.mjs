import { randomUUID } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { checkRateLimit, getCoffeeProduct, naturalCheckoutAvailable, orderResponse as json } from './coffee-commerce-shared.js';
import { ordersConfig } from '../lib/coffee-mercadopago-orders.cjs';
import { destination, quote, skyConfig } from '../lib/coffee-shipping.cjs';

export async function shippingQuote(request,context,openStore=getStore,limit=checkRateLimit) {
  if (request.method !== 'POST') return json(405,{error:'Usa el formulario de envío.'},{Allow:'POST'});
  const config = ordersConfig();
  const sky = skyConfig(config?.mode);
  if (!sky || !naturalCheckoutAvailable(getCoffeeProduct('natural'),config)) return json(503,{error:'Envío nacional no disponible.'});
  if (request.headers.get('origin') !== config.origin) return json(403,{error:'Abre Nuestro café para cotizar.'});
  if (!request.headers.get('content-type')?.startsWith('application/json')) return json(415,{error:'Formato inválido.'});
  const text = await request.text();
  if (Buffer.byteLength(text)>1800) return json(413,{error:'Datos demasiado largos.'});
  let input;
  try { input = JSON.parse(text); } catch { return json(400,{error:'Datos inválidos.'}); }
  const address = destination(input || {});
  const quantity = Number(input?.quantity);
  if (!address || !Number.isInteger(quantity) || quantity < 1 || quantity > sky.maxBoxes*2)
    return json(400,{error:'Verifica tu código postal, estado, municipio, colonia y cantidad.'});
  try {
    const throttle = await limit('coffee-shipping',{headers:{'client-ip':context?.ip || 'unknown'}},6,60000);
    if (!throttle.allowed) return json(429,{error:'Espera un minuto antes de volver a cotizar.'});
    const {home,point,pointUnavailable} = await quote(sky,address,quantity);
    if (!home && !point) return pointUnavailable
      ? json(503,{error:'No pudimos confirmar los puntos de entrega. Vuelve a consultar.'})
      : json(422,{error:'Sin cobertura para este envío. Verifica el código postal o escríbenos por WhatsApp.'});
    const store = openStore(config.orderStore);
    async function reserve(offer) {
      const token = randomUUID();
      const stored = await store.setJSON('quotes/'+token+'.json',offer,{onlyIfNew:true});
      if (!stored.modified) throw new Error('No se guardó la cotización');
      const {fee,carrier,days,service,validUntil} = offer;
      return {token,fee,carrier,days,service,validUntil};
    }
    return json(200,{
      ...(home ? await reserve(home) : {}),
      ...(point ? {pointPost:{...await reserve(point),points:point.points.map(({id,name,address})=>({id,name,address}))}} : {}),
      ...(pointUnavailable ? {pointUnavailable:true} : {}),
    });
  } catch {
    return json(503,{error:'La paquetería no respondió. Vuelve a cotizar en un momento.'});
  }
}
export default (request,context)=>shippingQuote(request,context);
