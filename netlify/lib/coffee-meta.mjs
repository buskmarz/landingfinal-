// Only the production Orders webhook may send Purchase. Never forward form data or the order URL.
import {createHash} from 'node:crypto';
const origin = 'https://bmoodcoffee.com';
const endpoint = 'https://graph.facebook.com/v25.0/1098766229126267/events';

export function attribution(request, body, config) {
  if (config.mode !== 'production' || config.origin !== origin || body.meta?.consent !== true) return {};
  const client_user_agent = request.headers.get('user-agent')?.slice(0, 512);
  if (!client_user_agent) return {};
  const {fbp, fbc} = body.meta;
  return {metaAttribution: {
    client_user_agent,
    ...(/^fb\.\d\.\d{13}\.\d{1,30}$/.test(fbp) && typeof fbp==='string' ? {fbp} : {}),
    ...(/^fb\.\d\.\d{13}\.[A-Za-z0-9_-]{5,500}$/.test(fbc) && typeof fbc==='string' ? {fbc} : {}),
  }};
}

export async function reportPurchase(order, config, paidAt, send = fetch) {
  const token = process.env.META_CAPI_ACCESS_TOKEN?.trim();
  const user = order.metaAttribution;
  if (!token || config.mode !== 'production' || config.origin !== origin ||
      !user?.client_user_agent || order.product?.sku !== 'BMC-NATURAL' || order.currency !== 'MXN') return;
  const event = {
    event_name:'Purchase', event_id:createHash('sha256').update('finca-' + order.id).digest('hex'), event_time:Math.floor(Date.parse(paidAt)/1000),
    event_source_url:origin + '/nuestro-cafe/comprar/', action_source:'website',
    user_data:{client_user_agent:user.client_user_agent, fbp:user.fbp, fbc:user.fbc},
    custom_data:{currency:'MXN',value:order.totalAmount,content_ids:['BMC-NATURAL'],
      content_type:'product',num_items:order.quantity}
  };
  try {
    const response = await send(endpoint, {
      method:'POST', headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      redirect:'error', signal:AbortSignal.timeout(2500), body:JSON.stringify({data:[event]})
    });
    if (response.ok && (await response.json()).events_received === 1) return true;
  } catch { /* A measurement outage must never undo an accredited payment. */ }
  console.warn('coffee_meta_purchase_not_confirmed');
  return false;
}
