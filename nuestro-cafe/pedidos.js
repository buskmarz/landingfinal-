const login = document.querySelector('#staff-coffee-access');
const password = document.querySelector('#staff-coffee-key');
const refresh = document.querySelector('#staff-coffee-refresh');
const status = document.querySelector('#staff-coffee-status');
const list = document.querySelector('#staff-coffee-orders');
const currency = new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'});
let key = '';
let working = false;

function line(tag,text) {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

async function manage(change) {
  if (working) return;
  working = true;
  refresh.disabled = true;
  status.textContent = 'Consultando pedidos…';
  try {
    if (change) await request(change);
    const {orders} = await request();
    login.hidden = true;
    password.value = '';
    refresh.hidden = false;
    status.textContent = orders.length ? '' : 'No hay pedidos pendientes de entrega.';
    list.replaceChildren(...orders.map(order => {
      const row = document.createElement('article');
      row.className = 'coffee-checkout natural-checkout';
      const national = order.fulfillment.method === 'national';
      const delivery = national || order.fulfillment.method === 'delivery';
      const details = order.fulfillment.deliveryAddress;
      row.append(
        line('h2',order.customer.name),
        line('p',order.id + ' · ' + (order.shipping?.point ? 'PuntoPost' : delivery ? 'Entrega' : 'Recoge en La Paz')),
        line('p',order.quantity + (order.quantity === 1 ? ' bolsa' : ' bolsas') + ' · ' + currency.format(order.totalAmount)),
        line('p','WhatsApp ' + order.customer.phone),
      );
      if (details) row.append(line('p',[details.street,details.neighborhood,details.city,details.state,details.postalCode,details.references].filter(Boolean).join(', ')));
      const channel = {instagram:'Instagram',whatsapp:'WhatsApp',google_maps:'Google Maps',barra:'QR de barra'}[order.campaignChannel];
      if (channel) row.append(line('p','Campaña Finca Santa Cruz · ' + channel));
      if (order.notes) row.append(line('p',order.notes));
      if (order.status === 'payment_review') row.append(line('p','Revisar el pago en Mercado Pago.'));
      else {
        if (national) {
          const s = order.shipping;
          if (s.point) row.append(
            line('h3','PuntoPost'),
            line('p','Dejar en ' + s.originPoint.name + ' · ' + s.originPoint.address),
            line('p','El cliente recoge en ' + s.point.name + ' · ' + s.point.address),
            line('p','Revisa el correo de Better Mood para obtener el QR de entrega.')
          );
          row.append(line('p',s.carrier + ' · ' + s.service + ' · ' + currency.format(order.shippingFee)),
            ...s.boxes.map((box,i)=>line('p','Caja ' + (i+1) + ' · ' + [box.length,box.width,box.height].join(' × ') + ' cm · ' + box.weight*1000 + ' g aprox.')));
          if (s.shipmentId) row.append(line('p','Envío ' + s.shipmentId));
          if (s.state === 'review') row.append(line('p','Revisa la incidencia en Skydropx.'));
          if (s.state === 'processing') row.append(line('p','Guía en proceso. Consulta el estado en unos segundos.'));
          if (s.tracking?.length) row.append(line('p','Rastreo ' + s.tracking.join(', ')));
          for (const [i,url] of (s.labels || []).entries()) {
            if (!url.startsWith('https://')) continue;
            const label = line('a','Abrir guía ' + (i+1));
            label.href = url;
            label.target = '_blank';
            label.rel = 'noopener noreferrer';
            label.className = 'btn btn--primary';
            row.append(label);
          }
          const disabled = !s.shipmentId && Date.now()>=s.issueBy;
          if (s.manual) row.append(line('p','Guía registrada por el equipo.'));
          else if (disabled) row.append(line('p','Tarifa vencida. Verifica Mis envíos antes de generar la guía manualmente en Skydropx.'));
          else {
            const action = line('button',s.shipmentId?'Consultar guía':'Comprar guía · ' + currency.format(order.shippingFee));
            action.type='button';
            action.className='btn btn--primary';
            action.addEventListener('click',()=>{
              if (s.shipmentId) return manage({id:order.id,status:'track'});
              if (confirm('¿Comprar la guía de ' + s.carrier + ' por ' + currency.format(order.shippingFee) +
                ' MXN con saldo de Skydropx para el pedido ' + order.id + '? Verifica las cajas y el domicilio.'))
                manage({id:order.id,status:'label',confirmFee:order.shippingFee});
            });
            row.append(action);
          }
          if (s.state !== 'issued') {
            const manual = line('button','Registrar guía ya comprada');
            manual.type='button';
            manual.className='btn';
            manual.addEventListener('click',()=>{
              const carrier=prompt('Verifica primero Mis envíos en Skydropx. ¿Con qué paquetería se compró la guía?',s.carrier)?.trim();
              if (!carrier) return;
              const tracking=prompt('Número de rastreo de la guía existente')?.trim();
              if (tracking && confirm('¿Registrar ' + carrier + ' · ' + tracking + ' sin comprar otra guía?'))
                manage({id:order.id,status:'manual',carrier,tracking});
            });
            row.append(manual);
            return row;
          }
        }
        const ready = order.pickupStatus === 'ready';
        const button = line('button',ready ? 'Marcar entregado' : national ? 'Marcar despachado' : 'Marcar listo');
        button.type = 'button';
        button.className = 'btn btn--primary';
        button.addEventListener('click',()=>manage({id:order.id,status:ready?'fulfilled':'ready'}));
        row.append(button);
      }
      return row;
    }));
  } catch (error) {
    status.textContent = error.message;
    if (error.status === 401) {
      key = '';
      password.value = '';
      list.replaceChildren();
      login.hidden = false;
      refresh.hidden = true;
    }
  } finally {
    working = false;
    refresh.disabled = false;
  }
}

async function request(change) {
  const response = await fetch('/api/coffee-natural-orders-staff',{
    method:change?'POST':'GET',
    headers:{'X-Admin-Secret':key,...(change?{'Content-Type':'application/json'}:{})},
    ...(change?{body:JSON.stringify(change)}:{}),
    cache:'no-store',
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || 'No se pudo consultar la bandeja.'),{status:response.status});
  return data;
}

login.addEventListener('submit',event=>{
  event.preventDefault();
  if (working) return;
  key = password.value;
  manage();
});
refresh.addEventListener('click',()=>manage());
