// Measurement is optional. Never initialize on payment return URLs containing a private order ID.
(() => {
  const panel = document.querySelector('[data-meta-choice]');
  if (!panel || location.origin !== 'https://bmoodcoffee.com' ||
      !['/nuestro-cafe/', '/nuestro-cafe/comprar/'].includes(location.pathname) ||
      navigator.globalPrivacyControl || navigator.doNotTrack === '1') return;
  const key = 'bm-meta-v1';
  const id = '1098766229126267';
  let started = false;
  function preference() {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function start() {
    if (started || preference() !== 'yes') return;
    started = true;
    const fbq = window.fbq = function(...args) {
      if (fbq.callMethod) fbq.callMethod(...args);
      else fbq.queue.push(args);
    };
    window._fbq = fbq;
    fbq.queue = [];
    fbq.loaded = true;
    fbq.version = '2.0';
    fbq('set','autoConfig',false,id);
    fbq('init',id);
    fbq('track','PageView');
    const item = {content_type:'product',content_ids:['BMC-NATURAL']};
    const fields = document.querySelector('[data-order-fields]');
    if (!fields) fbq('track','ViewContent',item);
    else if (!fields.disabled) fbq('track','InitiateCheckout',item);
    else document.addEventListener('coffee:available',()=>{
      if (preference() === 'yes') fbq('track','InitiateCheckout',item);
    },{once:true});
    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://connect.facebook.net/en_US/fbevents.js';
    document.head.append(script);
  }
  function refresh() {
    const selected = preference();
    panel.hidden = false;
    panel.querySelector('details').open = !selected;
    if (selected === 'yes') start();
    else if (started) window.fbq('consent','revoke');
  }
  panel.addEventListener('click',e=>{
    const choice = e.target.dataset.choice;
    if (!choice) return;
    try { localStorage.setItem(key,choice); } catch { panel.hidden = true; return; }
    if (choice === 'no') {
      for (const name of ['_fbp','_fbc']) {
        document.cookie = name + '=; Max-Age=0; Path=/; Secure';
        document.cookie = name + '=; Max-Age=0; Path=/; Domain=bmoodcoffee.com; Secure';
      }
    } else if (started) window.fbq('consent','grant');
    refresh();
  });
  window.addEventListener('storage',e=>{ if (!e.key || e.key===key) refresh(); });
  window.addEventListener('pageshow',refresh);
  window.coffeeMeasurement = () => {
    if (preference() !== 'yes') return;
    const cookie = name => document.cookie.split('; ').find(c=>c.startsWith(name+'='))?.split('=')[1];
    return {consent:true,fbp:cookie('_fbp'),fbc:cookie('_fbc')};
  };
  refresh();
})();
