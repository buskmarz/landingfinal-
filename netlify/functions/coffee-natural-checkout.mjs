import { attribution } from "../lib/coffee-meta.mjs";
import { bagDiscounts, coffeePack } from "../../nuestro-cafe/packs.mjs";
import { createHash } from "node:crypto";
import { getStore } from "@netlify/blobs";
import {
  CURRENCY, DELIVERY_FEE, DELIVERY_LABEL, checkRateLimit, getCoffeeProduct, isValidEmail,
  naturalCheckoutAvailable, normalizeEmail, normalizePhone, orderResponse as json, sanitizeText,
} from "./coffee-commerce-shared.js";
import { createProviderOrder, ordersConfig } from "../lib/coffee-mercadopago-orders.cjs";

import { destination, quoteKey, skyConfig } from "../lib/coffee-shipping.cjs";

const campaignChannels = new Set(["instagram","whatsapp","google_maps","barra"]);
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const STRONG = {type:"json",consistency:"strong"};

export async function naturalCheckout(request, context, openStore = getStore, rateLimit = checkRateLimit) {
  if (request.method !== "POST") return json(405,{error:"Método no permitido."},{Allow:"POST"});
  const config = ordersConfig();
  const product = getCoffeeProduct("natural");
  if (!config || !naturalCheckoutAvailable(product,config)) return json(503,{error:"La compra en línea aún no está disponible."});
  if (request.headers.get("origin") !== config.origin) return json(403,{error:"Abre la página de Nuestro café para continuar."});
  if (!request.headers.get("content-type")?.startsWith("application/json")) return json(415,{error:"Formato de pedido inválido."});
  const text = await request.text();
  if (Buffer.byteLength(text) > 6000) return json(413,{error:"El pedido es demasiado extenso."});
  let body;
  try { body = JSON.parse(text); } catch { return json(400,{error:"Revisa los datos del pedido."}); }
  if (!body || !UUID.test(body.requestId || "")) return json(400,{error:"No pudimos identificar el pedido. Recarga la página."});
  const name = sanitizeText(body.name,120);
  let phone = normalizePhone(body.phone);
  const email = normalizeEmail(body.email);
  const quantity = Number(body.quantity);
  const method = body.fulfillmentMethod;
  if (!name || phone.replace(/\D/g,"").length < 10 || (email && !isValidEmail(email)) || body.acceptsTerms !== true ||
      !Number.isInteger(quantity) || quantity < 1 || quantity > 6 || !["pickup","delivery","national"].includes(method)) {
    return json(400,{error:"Revisa el nombre, WhatsApp y datos del pedido."});
  }
  const national = method === "national";
  const address = national && destination(body);
  const sky = national && skyConfig(config.mode);
  if (national) {
    phone = phone.replace(/^\+?52(?=\d{10}$)/,"");
    if (!sky || !address || quantity > sky.maxBoxes*2 || !UUID.test(body.quoteToken || "") ||
        !isValidEmail(email) || name.length>30 || !/^\d{10}$/.test(phone) ||
        String(body.deliveryStreet || "").trim().length>45 || String(body.deliveryReferences || "").trim().length>40)
      return json(400,{error:"Revisa la dirección, el nombre, el correo y los 10 dígitos del teléfono."});
  }
  const pointId = national && body.pickupPointId;
  if (pointId && (typeof pointId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(pointId)))
    return json(400,{error:"Selecciona un punto válido."});
  let deliveryAddress = national ? {
    street:sanitizeText(body.deliveryStreet,45), neighborhood:address.area_level3, city:address.area_level2,
    state:address.area_level1, postalCode:address.postal_code, references:sanitizeText(body.deliveryReferences,40),
  } : method === "delivery" ? {
    street:sanitizeText(body.deliveryStreet,160), neighborhood:sanitizeText(body.deliveryNeighborhood,120),
    city:"Puebla", references:sanitizeText(body.deliveryReferences,220),
  } : null;
  if (!pointId && deliveryAddress && (!deliveryAddress.street || !deliveryAddress.neighborhood)) return json(400,{error:"Ingresa calle y colonia."});
  const customer = {name,phone,...(email?{email}:{})};
  const notes = sanitizeText(body.notes,240);
  const fingerprint = createHash("sha256").update(JSON.stringify([customer,method,deliveryAddress,quantity,notes,body.expectedTotal,...(national?[body.quoteToken]:[]),...(pointId?[pointId]:[])])).digest("hex");
  const identifier = body.requestId.replace(/-/g,"").toUpperCase();
  const id = "BMC-" + identifier.slice(0,24) + "-" + identifier.slice(24);
  const key = "orders/" + id + ".json";
  const store = openStore(config.orderStore);
  try {
    let saved = await store.getWithMetadata(key,STRONG);
    if (!saved) {
      // Existing attempts keep their original amounts, including legacy quantities.
      if (quantity > bagDiscounts.length) return json(400,{error:"Selecciona un pack disponible."});
      const rate = await rateLimit("coffee-natural-checkout",{headers:{"client-ip":context?.ip || "unknown"}},10,60000);
      if (!rate.allowed) return json(429,{error:"Espera un minuto antes de reintentar."});
      let shipping;
      const quotePath = national && "quotes/" + body.quoteToken + ".json";
      const record = national && await store.getWithMetadata(quotePath,STRONG);
      if (national) {
        const offer = record?.data;
        if (!record?.etag || !offer || offer.key !== quoteKey(address,quantity,sky) || !(offer.validUntil > Date.now()) ||
            (offer.orderId && offer.orderId !== id) || !(offer.fee>0)) {
          return json(409,{error:"Vuelve a cotizar el envío antes de pagar."});
        }
        const {points,...selected} = offer;
        const point = points?.find(p=>p.id===pointId);
        if ((points || pointId) && (!point || !offer.originPoint))
          return json(409,{error:"Elige un PuntoPost de la cotización vigente."});
        if (point) {
          deliveryAddress = {street:point.street.slice(0,45),neighborhood:point.neighborhood || point.name,
            city:point.city,state:point.state,postalCode:point.postalCode};
        }
        shipping = {...selected,...(point ? {point} : {}),state:"quoted"};
      }
      const shippingFee = national ? shipping.fee : method === "delivery" ? DELIVERY_FEE : 0;
      const pack = coffeePack(product.unitPrice, quantity);
      const totalAmount = Number((pack.subtotal + shippingFee).toFixed(2));
      if (body.expectedTotal !== totalAmount) return json(409,{error:"Cambió el importe. Revísalo antes de continuar."});
      if (national && !record.data.orderId) {
        const used = await store.setJSON(quotePath,{...record.data,orderId:id},{onlyIfMatch:record.etag});
        if (!used.modified) return json(409,{error:"Vuelve a cotizar el envío antes de pagar."});
      }
      const now = new Date().toISOString();
      await store.setJSON(key,{
        id, fingerprint, status:"pending_payment",paymentStatus:"pending",pickupStatus:"not_ready",
        source:"cafe_natural_page",product,quantity,unitPrice:product.unitPrice,pack,shippingFee,totalAmount,currency:CURRENCY,
        ...(campaignChannels.has(body.campaignChannel) ? {campaignChannel:body.campaignChannel} : {}),
        ...(process.env.META_CAPI_ACCESS_TOKEN?.trim() ? attribution(request,body,config) : {}),
        ...(national ? {shipping} : {}),
        fulfillment:{method,label:pointId?"Recoger en PuntoPost":national?"Envío nacional":method==="delivery"?DELIVERY_LABEL:"Recoger en Better Mood Coffee La Paz",address:"13 Poniente 2302/F, Col. La Paz, Puebla",deliveryAddress},
        customer,notes,paymentId:"pay_" + body.requestId,createdAt:now,updatedAt:now,paidAt:null,
      },{onlyIfNew:true});
      saved = await store.getWithMetadata(key,STRONG);
    }
    if (!saved?.etag) return json(503,{error:"No pudimos guardar el pedido. Reintenta."});
    if (saved.data.fingerprint !== fingerprint) return json(409,{error:"El intento anterior tiene otros datos. Revisa el pedido."});
    if (saved.data.checkoutClosed || ["paid","payment_review"].includes(saved.data.status)) return json(200,{orderId:id});
    if (saved.data.checkoutUrl) return json(200,{orderId:id,checkoutUrl:saved.data.checkoutUrl});
    const provider = await createProviderOrder(saved.data,config,body.requestId);
    for (let attempt = 0; attempt < 5; attempt++) {
      if (saved.data.checkoutClosed || ["paid","payment_review"].includes(saved.data.status)) return json(200,{orderId:id});
      if (saved.data.providerOrderId && saved.data.providerOrderId !== provider.providerOrderId) return json(409,{error:"Consulta el estado de tu pedido."});
      if (saved.data.checkoutUrl || (await store.setJSON(key,{...saved.data,...provider},{onlyIfMatch:saved.etag})).modified) {
        return json(200,{orderId:id,checkoutUrl:saved.data.checkoutUrl || provider.checkoutUrl});
      }
      saved = await store.getWithMetadata(key,STRONG);
      if (!saved?.etag) break;
    }
    return json(503,{error:"No se pudo confirmar el enlace. Reintenta el mismo pedido."});
  } catch {
    return json(503,{error:"No se pudo iniciar el pago. Reintenta el mismo pedido."});
  }
}

export default (request,context) => naturalCheckout(request,context);
