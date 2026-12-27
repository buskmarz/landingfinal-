import { pesos, readNaturalProduct } from './producto.js?v=mx';
import { coffeePack } from './packs.mjs';

const form = document.querySelector('[data-natural-checkout]');
const fields = form.querySelector('[data-order-fields]');
const status = form.querySelector('[data-coffee-checkout-status]');
const price = document.querySelector('[data-product-price]');
const total = form.querySelector('[data-coffee-total]');
const deliveryFields = form.querySelector('[data-delivery-fields]');
const deliveryFeeLabel = form.querySelector('[data-delivery-fee-label]');
const submit = form.querySelector('button[type="submit"]');
const weight = document.querySelector('[data-product-weight]');
const pickupAddress = form.querySelector('[data-pickup-address]');
const retry = form.querySelector('[data-retry]');
let product;
let deliveryFee;
const nationalOption = form.querySelector('[data-national-option]');
const nationalFields = form.querySelector('[data-national-fields]');
const recipient = form.querySelector('[data-recipient]');
const quoteButton = form.querySelector('[data-quote]');
const rate = form.querySelector('[data-rate]');
const shippingWindow = form.querySelector('[data-shipping-window]');
const inputs = form.elements;
const pack = new URLSearchParams(location.search).get('pack');
if (/^[1-5]$/.test(pack)) inputs.quantity.value = pack;
const packLimit = form.querySelector('[data-pack-limit]');
const region = form.querySelector('[data-region]');
const colonies = form.querySelector('[data-colony]');
const manualFields = form.querySelectorAll('[data-manual]');
const choices = form.querySelector('[data-options]');
const homeOption = form.querySelector('[data-home-rate]');
const pointOption = form.querySelector('[data-point-rate]');
const points = form.querySelector('[data-points]');
const pointAddress = form.querySelector('[data-point-address]');
let options;
let lookup;
let lookupTimer;
let nationalMax = 0;
let offerRate;
let pendingQuote;
let expiry;
let busy = false;
let lastAttempt;
const draftKey = 'bm-natural-purchase';

function setStatus(message, tone = 'neutral') {
  status.textContent = message;
  status.dataset.tone = tone;
}

function resetQuote() {
  clearTimeout(expiry);
  pendingQuote?.abort();
  pendingQuote = null;
  options = undefined;
  shippingWindow.hidden = false;
  offerRate = undefined;
  choices.hidden = choices.disabled = true;
  points.hidden = inputs.pickupPointId.disabled = true;
  inputs.pickupPointId.replaceChildren();
  pointAddress.textContent = '';
  rate.textContent = '';
  quoteButton.disabled = false;
  quoteButton.hidden = true;
}
function quoteRequest() {
  return {
    deliveryPostalCode:inputs.deliveryPostalCode.value, deliveryState:inputs.deliveryState.value,
    deliveryCity:inputs.deliveryCity.value, deliveryNeighborhood:inputs.nationalNeighborhood.value,
    quantity:inputs.quantity.value,
  };
}
function useManualAddress(show) {
  for (const label of manualFields) label.hidden = !show;
  quoteButton.hidden = !show;
}

function clearPostal() {
  clearTimeout(lookupTimer);
  lookup?.abort();
  lookup = null;
  inputs.deliveryState.value = inputs.deliveryCity.value = inputs.nationalNeighborhood.value = '';
  colonies.disabled = colonies.parentElement.hidden = true;
  region.textContent = '';
  useManualAddress(false);
}

async function postalLookup(cp) {
  const controller = new AbortController();
  lookup = controller;
  const timer = setTimeout(()=>controller.abort(),5000);
  region.textContent='Buscando tu colonia…';
  try {
    const response=await fetch('/api/coffee-postal?cp='+encodeURIComponent(cp),{signal:controller.signal});
    const data=await response.json();
    if (lookup!==controller || cp!==inputs.deliveryPostalCode.value) return;
    if (!response.ok || !data.neighborhoods?.length) throw new Error();
    inputs.deliveryState.value=data.state;
    inputs.deliveryCity.value=data.city;
    region.textContent=data.city+', '+data.state;
    colonies.replaceChildren(new Option('Elige tu colonia',''),...data.neighborhoods.map(n=>new Option(n,n)));
    colonies.disabled = colonies.parentElement.hidden = false;
    if (data.neighborhoods.length===1) {
      colonies.selectedIndex=1;
      inputs.nationalNeighborhood.value=colonies.value;
      requestQuote();
    }
  } catch {
    if (lookup!==controller) return;
    region.textContent='Revisa el código postal o completa tu ubicación.';
    useManualAddress(true);
  } finally {
    clearTimeout(timer);
    if (lookup===controller) lookup=null;
  }
}

function chooseService() {
  const collect = inputs.shippingChoice.value==='point';
  homeOption.classList.toggle('is-selected',!collect);
  pointOption.classList.toggle('is-selected',collect);
  offerRate = collect ? options.pointPost : options;
  points.hidden = inputs.pickupPointId.disabled = !collect;
  const point = options.pointPost?.points.find(p=>p.id===inputs.pickupPointId.value);
  pointAddress.textContent = collect && point ? point.name+' · '+point.address : '';
  inputs.acceptsTerms.checked=false;
  updateTotal();
}

function shippingEstimate(days) {
  if (!Number.isInteger(days) || days < 1) return 'Plazo por confirmar';
  if (days === 1) return '1 día hábil aprox.';
  return 'Hasta ' + days + ' días hábiles aprox.';
}

function showOptions(data,address) {
  options = data;
  const services = [[homeOption,data],[pointOption,data.pointPost]];
  shippingWindow.hidden = services.some(([,s]) => s?.token && (!s.days || s.days > 5));
  for (const [label,service] of services) {
    label.hidden = label.querySelector('input').disabled = !service?.token;
    if (label.hidden) continue;
    service.address=address;
    const carrier = label === homeOption ? service.carrier : 'En un comercio cercano';
    label.querySelector('small').textContent = carrier + ' · ' + shippingEstimate(service.days);
    label.querySelector('b').textContent=pesos(service.fee);
  }
  if (data.pointPost) {
    inputs.pickupPointId.replaceChildren(new Option('Elige dónde recoger',''),
      ...data.pointPost.points.map(p=>new Option(p.name+' · '+p.address,p.id)));
  }
  choices.hidden = choices.disabled = false;
  inputs.shippingChoice.value = data.token ? 'home' : 'point';
  rate.textContent = data.pointUnavailable ? 'No pudimos verificar PuntoPost. Puedes pedir a domicilio o reintentar.' :
    !data.pointPost ? 'Para este envío solo hay entrega a domicilio.' :
    !data.token ? 'Solo hay recogida en PuntoPost para este envío.' : '';
  quoteButton.hidden = !data.pointUnavailable;
  chooseService();
}

function validQuote() {
  return offerRate && offerRate.validUntil>Date.now() && offerRate.address===JSON.stringify(quoteRequest());
}
function currentPack() {
  return coffeePack(product.unitPrice, Number(inputs.quantity.value));
}
function amount() {
  const method = inputs.fulfillmentMethod.value;
  const fee = method==='national' ? offerRate.fee : method==='delivery' ? deliveryFee : 0;
  return Number((currentPack().subtotal + fee).toFixed(2));
}

quoteButton.addEventListener('click',requestQuote);
async function requestQuote(){
  if (inputs.fulfillmentMethod.value!=='national' || Number(inputs.quantity.value)>nationalMax) return;
  if (pendingQuote || busy) return;
  for (const input of nationalFields.querySelectorAll('input')) if (!input.reportValidity()) return;
  resetQuote();
  inputs.acceptsTerms.checked=false;
  const controller = new AbortController();
  pendingQuote = controller;
  const address = JSON.stringify(quoteRequest());
  const timer = setTimeout(()=>controller.abort(),22000);
  quoteButton.disabled = true;
  shippingWindow.hidden = true;
  rate.textContent = 'Consultando paqueterías…';
  updateTotal();
  try {
    const response = await fetch('/api/coffee-shipping-quote',{
      method:'POST',headers:{'Content-Type':'application/json'},body:address,signal:controller.signal,
    });
    const data = await response.json();
    if (pendingQuote!==controller || address!==JSON.stringify(quoteRequest())) return;
    const usable = s => s?.token && Number.isFinite(s.fee) && s.fee>0 && s.validUntil>Date.now();
    if (!usable(data.pointPost) || !data.pointPost.points?.length) delete data.pointPost;
    if (!usable(data)) delete data.token;
    if (!response.ok || (!data.token && !data.pointPost)) {
      rate.textContent = data.error || 'No hay una tarifa vigente. Vuelve a cotizar.';
      return;
    }
    showOptions(data,address);
    expiry = setTimeout(()=>{
      resetQuote();
      quoteButton.hidden = false;
      rate.textContent = 'La tarifa venció. Vuelve a cotizar.';
      updateTotal();
    },Math.min(data.validUntil || Infinity,data.pointPost?.validUntil || Infinity)-Date.now());
  } catch {
    if (pendingQuote===controller) rate.textContent='No pudimos calcular el envío. Vuelve a intentarlo.';
  } finally {
    clearTimeout(timer);
    if (pendingQuote===controller) { pendingQuote=null; quoteButton.disabled=false;
      if (!offerRate) quoteButton.hidden=false; updateTotal(); }
  }
}

function updateTotal() {
  const delivery = form.elements.fulfillmentMethod.value === 'delivery';
  const national = inputs.fulfillmentMethod.value==='national';
  const localOnly = Number(inputs.quantity.value) > nationalMax;
  const tooMany = national && localOnly;
  nationalOption.hidden = !nationalMax || (localOnly && !national);
  nationalOption.querySelector('input').disabled = nationalOption.hidden;
  packLimit.hidden = !nationalMax || !localOnly;
  packLimit.textContent = packLimit.hidden ? '' : 'Solo en Puebla. Envío nacional hasta ' + nationalMax + ' bolsas.';
  const priced = national && !!validQuote() && !tooMany;
  nationalFields.hidden = nationalFields.disabled = !national || tooMany;
  const collect = priced && offerRate===options.pointPost;
  const doorstep = priced && !collect;
  recipient.hidden = recipient.disabled = !priced;
  recipient.querySelector('label').hidden = inputs.deliveryReferences.disabled = collect;
  deliveryFields.hidden = !delivery && !doorstep;
  pickupAddress.hidden = delivery || national;
  form.querySelector('[data-local-only]').hidden = !delivery;
  inputs.deliveryStreet.required = delivery || doorstep;
  inputs.deliveryStreet.disabled = !delivery && !doorstep;
  inputs.deliveryStreet.maxLength = national ? 45 : 160;
  inputs.name.maxLength = national ? 30 : 120;
  inputs.phone.pattern = national ? '(?:\\+?52[ \\(\\)\\-]*)?(?:[ \\(\\)\\-]*[0-9]){10}[ \\(\\)\\-]*' : '\\+?(?:[ \\(\\)\\-]*[0-9]){10,15}[ \\(\\)\\-]*';
  inputs.phone.title = national ? 'Usa 10 dígitos de México.' : 'Escribe tu teléfono con al menos 10 dígitos.';
  inputs.deliveryNeighborhood.required = delivery;
  inputs.deliveryNeighborhood.disabled = !delivery;
  quoteButton.disabled = !!pendingQuote || tooMany;
  if (!product) return;
  submit.disabled = busy || (national && !priced) || (collect && !inputs.pickupPointId.value);
  const { subtotal, savings, bagPrices } = currentPack();
  price.textContent = pesos(subtotal) + ' MXN';
  weight.textContent = (inputs.quantity.value === '1' ? '1 bolsa' : inputs.quantity.value + ' bolsas') + ' de ' + product.weight;
  const deliveryText = national && !priced ? 'Envío por cotizar' :
    delivery || national ? 'Envío ' + pesos(Number((amount()-subtotal).toFixed(2))) : 'Recogida gratis';
  const detail = savings ? bagPrices.map(pesos).join(' + ') + ' · Ahorras ' + pesos(savings) : 'Café ' + pesos(subtotal);
  form.querySelector('[data-breakdown]').textContent = detail + ' · ' + deliveryText;
  total.textContent = national && !priced ? 'Por cotizar' : pesos(amount()) + ' MXN';
}

async function loadProduct() {
  resetQuote();
  product = undefined;
  fields.disabled = true;
  retry.hidden = true;
  setStatus('Consultando disponibilidad…');
  try {
    const offer = await readNaturalProduct();
    if (!offer) {
      fields.hidden = true;
      price.textContent = '';
      retry.hidden = false;
      setStatus('La compra en línea está pausada. Consulta disponibilidad por WhatsApp.');
      return;
    }
    ({ product, deliveryFee, nationalMax } = offer);
    if (!nationalMax && inputs.fulfillmentMethod.value==='national') inputs.fulfillmentMethod.value='pickup';
    deliveryFeeLabel.textContent = '+' + pesos(deliveryFee);
    fields.hidden = false;
    fields.disabled = false;
    document.dispatchEvent(new Event('coffee:available'));
    setStatus('');
    updateTotal();
  } catch {
    fields.hidden = true;
    price.textContent = '';
    retry.hidden = false;
    setStatus('No pudimos consultar el precio. Intenta de nuevo o escríbenos por WhatsApp.', 'error');
  }
}

retry.addEventListener('click', loadProduct);
window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  busy = false;
  submit.disabled = false;
  form.elements.acceptsTerms.checked = false;
  clearPostal();
  inputs.deliveryPostalCode.value='';
  loadProduct();
});

form.addEventListener('input',event=>{
  const field = event.target;
  if (choices.contains(field) || field===inputs.pickupPointId) {
    if (options) chooseService();
    return;
  }
  if (!nationalFields.contains(field) && !['quantity','fulfillmentMethod'].includes(field.name)) return;
  resetQuote();
  setStatus('');
  const national = inputs.fulfillmentMethod.value==='national';
  if (national) inputs.acceptsTerms.checked=false;
  updateTotal();
  if (field===inputs.deliveryPostalCode || field.name==='fulfillmentMethod') {
    clearPostal();
    const cp=inputs.deliveryPostalCode.value;
    if (national && /^\d{5}$/.test(cp)) lookupTimer=setTimeout(()=>postalLookup(cp),230);
  } else if (national) {
    if (field===colonies) inputs.nationalNeighborhood.value=colonies.value;
    if (!manualFields[0].hidden) quoteButton.hidden=false;
    else if (inputs.nationalNeighborhood.value) requestQuote();
  }
});
form.addEventListener('change', updateTotal);
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!product || busy) return;
  if (inputs.fulfillmentMethod.value==='national' && !validQuote()) {
    resetQuote();
    rate.textContent='Vuelve a cotizar el envío.';
    updateTotal();
    return;
  }
  busy = true;
  submit.disabled = true;
  setStatus('Preparando tu pago…');
  const payload = Object.fromEntries(new FormData(form));
  payload.product = 'natural';
  delete payload.shippingChoice;
  if (payload.fulfillmentMethod==='national') {
    payload.quoteToken = offerRate.token;
    payload.deliveryNeighborhood = payload.nationalNeighborhood;
    delete payload.nationalNeighborhood;
  }
  payload.expectedTotal = amount();
  payload.acceptsTerms = form.elements.acceptsTerms.checked;

  fields.disabled = true;
  let redirecting = false;
  try {
    const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(payload)));
    const fingerprint = Array.from(new Uint8Array(bytes),byte => byte.toString(16).padStart(2,'0')).join('');
    try { lastAttempt = JSON.parse(sessionStorage.getItem(draftKey)); } catch (_) { /* Storage is optional. */ }
    if (lastAttempt?.fingerprint !== fingerprint) lastAttempt = {fingerprint,requestId:crypto.randomUUID()};
    try { sessionStorage.setItem(draftKey,JSON.stringify(lastAttempt)); } catch (_) { /* Storage is optional. */ }
    // Campaign changes must not give a retry a new payment identifier.
    try {
      const channel = sessionStorage.getItem('bm-finca-channel');
      if (channel) payload.campaignChannel = channel;
    } catch (_) { /* Checkout also works without browser storage. */ }
    try { payload.meta = window.coffeeMeasurement?.(); } catch { /* Optional measurement */ }
    const response = await fetch('/api/coffee-natural-checkout', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({...payload,requestId:lastAttempt.requestId}),
    });
    const data = await response.json();
    if (response.status === 409) {
      form.elements.acceptsTerms.checked = false;
      await loadProduct();
      if (payload.fulfillmentMethod==='national') quoteButton.hidden=false;
      if (product) setStatus(data.error || 'Cambió el importe. Revisa el total antes de continuar.', 'error');
      return;
    }
    if (!response.ok || !data.orderId) throw new Error(data.error || 'No fue posible iniciar el pago.');
    if (data.checkoutUrl) {
      const url = new URL(data.checkoutUrl);
      if (url.origin !== 'https://www.mercadopago.com.mx' || url.pathname !== '/checkout/v1/redirect' ||
          url.username || url.password || !/^ORD[A-Z0-9]{16,64}$/.test(url.searchParams.get('order_id') || '')) {
        throw new Error('No pudimos verificar el enlace de pago.');
      }
      window.location.assign(url.href);
    } else {
      window.location.assign('/nuestro-cafe/pago/?order=' + encodeURIComponent(data.orderId));
    }
    redirecting = true;
  } catch (error) {
    setStatus(error.message || 'No fue posible iniciar el pago.', 'error');
  } finally {
    if (!redirecting) {
      fields.disabled = !product;
      submit.disabled = false;
      busy = false;
      updateTotal();
    }
  }
});

loadProduct();
