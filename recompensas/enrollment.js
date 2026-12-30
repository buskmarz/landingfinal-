// Keep enrollment on the branded origin so the browser does not need a cross-origin preflight.
export const LOYALTY_API = "/sistema/api";

export async function initEnrollment({ root, setStatus, onSession, onMode, restoreSession, getToken }) {
  const mount = root.querySelector('[data-enrollment-root]');
  const legacy = root.querySelector('[data-portal-form]');
  if (!mount || !legacy) return;
  legacy.hidden = true;
  const page = root.ownerDocument || document;
  let quickRegistration = false;
  let whatsappRequired = false;
  let emailAvailable = false;
  const applyProgramCopy = (active, status = {}) => {
    const minimum = active && Number.isSafeInteger(status.stampMinimumCents) && status.stampMinimumCents > 0
      ? '$' + (status.stampMinimumCents / 100).toLocaleString('es-MX') : '';
    const threshold = page.querySelector('[data-stamp-minimum]');
    if (threshold) {
      threshold.hidden = !minimum;
      threshold.textContent = minimum ? '1 sello desde ' + minimum : '';
    }
    root.dataset.loyaltyProgram = active ? 'hybrid' : 'legacy';
    page.querySelectorAll('[data-program-copy]').forEach(node => {
      const copy = node.getAttribute(active ? 'data-copy-hybrid' : 'data-copy-legacy');
      if (copy) node.textContent = copy.replace('{pct}', String(status.cashbackPercent ?? 5))
        .replace('{minimum}', minimum ? ' al pagar desde ' + minimum + ' en una compra elegible, sin propina ni la parte pagada con cashback' : ' con compra elegible');
    });
  };
  applyProgramCopy(false);
  const request = async (endpoint, body) => {
    let response;
    try { response = await fetch(`${LOYALTY_API}/${endpoint}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body), credentials: 'omit', referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(20000)
    }); } catch { throw new Error('No pudimos conectar. Revisa tu conexión e intenta de nuevo; conservamos tus datos.'); }
    const data = await response.json().catch(() => ({error:'El servicio no respondió correctamente. Intenta de nuevo.'}));
    if (!response.ok) {
      const error = new Error(data.error || 'No pudimos completar la solicitud. Intenta de nuevo.');
      error.code = data.code; error.status = response.status;
      throw error;
    }
    return data;
  };
  try {
    const response = await fetch(`${LOYALTY_API}/loyalty-enrollment-auth?action=status`, {
      credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error('No pudimos verificar la disponibilidad. Recarga para reintentar.');
    const status = await response.json();
    quickRegistration = status.quickRegistrationAvailable === true;
    whatsappRequired = quickRegistration && status.whatsappRequired === true;
    emailAvailable = status.registrationAvailable === true;
    root.toggleAttribute('data-email-active',emailAvailable);
    if (typeof status.emailVerificationRequired !== 'boolean') throw new Error('Servicio temporalmente no disponible.');
    applyProgramCopy(status.hybridProgramActive === true, status);
    root.querySelectorAll('[data-hybrid-only]').forEach(node => node.hidden = !status.hybridProgramActive);
    const timing = root.querySelector('[data-timing]');
    if (status.hybridProgramActive && status.activationDelayHours > 0 && status.expirationDays > 0) {
      timing.textContent = `Se libera en ${Number(status.activationDelayHours)} horas y vence ${Number(status.expirationDays)} días después de activarse.`;
      if (Number.isSafeInteger(status.maxCashbackCents) && status.maxCashbackCents > 0) {
        const cap = (status.maxCashbackCents / 100).toLocaleString('es-MX', { style:'currency', currency:'MXN' });
        timing.textContent += ` Máximo ${cap} de cashback por ticket.`;
      }
      timing.hidden = false;
    }
    setStatus('');
    onMode(status.emailVerificationRequired);
    if (!status.emailVerificationRequired) { legacy.hidden = false; return; }
    if (!status.registrationAvailable && !quickRegistration) throw new Error('El acceso no está disponible por ahora. Intenta más tarde.');
  } catch {
    setStatus('No pudimos abrir Rewards. Revisa tu conexión.', 'error');
    root.querySelector('[data-retry-access]').hidden = false;
    return;
  }

  const heading = root.querySelector('#lookup-title');
  mount.innerHTML = `
    <form class="enrollment-form" data-enrollment-form>
      <fieldset class="enrollment-modes"><legend class="enrollment-sr">Acceso a tu cuenta</legend>
        <label><input type="radio" name="mode" value="register" checked><span>Crear tarjeta</span></label>
        <label><input type="radio" name="mode" value="login"><span>Ya tengo cuenta</span></label>
      </fieldset>
      <fieldset data-enrollment-fields>
        <label class="rewards-field" data-register-only><span>Nombre</span><input name="name" autocomplete="given-name" placeholder="Tu nombre" enterkeyhint="next" maxlength="100" required></label>
        <div class="enrollment-phone">
          <label for="mobile">Celular</label>
          <div class="phone-line">
            <label class="dial-code">
              <span class="enrollment-sr">País y código</span>
              <span data-dial aria-hidden="true">+52</span><svg aria-hidden="true" class="rw-icon" width="20" height="20"><use href="/recompensas/icons.svg#ChevronDown"></use></svg>
              <select name="countryCode" autocomplete="tel-country-code"><option value="52">México (+52)</option><option value="1">EE. UU. / Canadá (+1)</option><option value="57">Colombia (+57)</option><option value="54">Argentina (+54)</option><option value="51">Perú (+51)</option><option value="56">Chile (+56)</option><option value="34">España (+34)</option><option value="other">Otro país</option></select>
            </label>
            <input id="mobile" name="phone" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="10 dígitos" maxlength="24" required aria-describedby="phone-help">
          </div>
          <label class="rewards-field" data-country-custom hidden><span>Código de país</span><input name="customCountryCode" type="tel" inputmode="tel" placeholder="Ej. +44" maxlength="4" disabled></label>
          <p class="enrollment-sr" id="phone-help">Escribe los 10 dígitos, sin +52.</p>
        </div>
        <button class="button button--outline" type="button" data-resume hidden>Reabrir en esta pestaña</button>
        <label class="rewards-field" data-email-field><span>Correo electrónico</span><input name="email" type="email" autocomplete="email" autocapitalize="none" spellcheck="false" maxlength="254" required></label>
        <details data-register-only data-birthday-details><summary><svg aria-hidden="true" class="rw-icon" width="20" height="20"><use href="/recompensas/icons.svg#Gift"></use></svg> Cumpleaños <small>Opcional</small></summary><fieldset class="enrollment-birthday"><legend class="enrollment-sr">Cumpleaños</legend>
          <label class="rewards-field"><span>Día</span><input name="birthdayDay" type="number" inputmode="numeric" min="1" max="31"></label>
          <label class="rewards-field"><span>Mes</span><select name="birthdayMonth"><option value="">Seleccionar</option>${['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'].map((name,index)=>`<option value="${index+1}">${name}</option>`).join('')}</select></label><p class="enrollment-birthday-note">Solo día y mes para tu beneficio de cumpleaños.</p>
        </fieldset></details>
        <label class="enrollment-check" data-register-only><input name="privacyAccepted" type="checkbox" required><span>Acepto el <a href="/aviso-privacidad.html" target="_blank" rel="noopener noreferrer">aviso de privacidad</a>.</span></label>
        <label class="enrollment-check" data-register-only><input name="marketingAccepted" type="checkbox"><span>Quiero recibir promociones por correo. Opcional.</span></label>
      </fieldset>
      <div data-code-fields hidden><label class="rewards-field"><span>Código de tu correo</span><input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" disabled></label><p data-code-destination></p></div>
      <div class="enrollment-actions"><button class="button button--primary" type="submit" data-enrollment-submit>Enviar código</button><button class="button button--outline" type="button" data-enrollment-restart hidden>Cambiar datos</button><button class="button button--outline" type="button" data-enrollment-resend hidden>Reenviar código</button></div>
    </form>
    <button class="button button--outline" type="button" data-enrollment-link hidden>Recuperar o activar mi tarjeta</button>
    <div class="enrollment-pending" data-enrollment-pending hidden>
      <h3>Conserva tu tarjeta y saldo</h3>
      <p>Para recuperar una tarjeta anterior, adjunta su archivo original de Apple Wallet (.pkpass). No sirve una captura, el QR ni el folio.</p>
      <label class="rewards-field"><span>Tu tarjeta Apple Wallet</span><input type="file" accept=".pkpass,application/vnd.apple.pkpass" data-recovery-file></label>
      <button class="button button--primary" type="button" data-recovery-submit>Recuperar mi cuenta</button>
      <details><summary>No tengo el archivo</summary><p>Busca el archivo original en Archivos o en el correo con el que recibiste la tarjeta. Si ya verificaste un correo, vuelve a entrar con ese correo. Si no tienes ninguno, <a href="https://wa.me/message/WQWEEODGY6H2P1">solicita ayuda</a> para proteger tu saldo.</p><button class="button button--outline" type="button" data-enrollment-check>Revisar mi acceso</button></details>
      <button class="button button--outline" type="button" data-enrollment-new>Volver a empezar</button>
    </div>`;
  mount.hidden = false;
  const form = mount.querySelector('form');
  const fields = mount.querySelector('[data-enrollment-fields]');
  const modeFields = mount.querySelector('.enrollment-modes');
  const codeFields = mount.querySelector('[data-code-fields]');
  const codeInput = form.elements.code;
  const submit = mount.querySelector('[data-enrollment-submit]');
  const resume = mount.querySelector('[data-resume]');
  const restart = mount.querySelector('[data-enrollment-restart]');
  const resend = mount.querySelector('[data-enrollment-resend]');
  let resendAt = 0;
  const pending = mount.querySelector('[data-enrollment-pending]');
  const signout = root.querySelector('[data-enrollment-signout]');
  const linkAccount = mount.querySelector('[data-enrollment-link]');
  let busy = false, challengeId = '', emailProof = '', enrollment = null, mode = 'register';
  let deviceKey = '';
  let registeredHere = false;
  try {
    deviceKey = sessionStorage.getItem('bmc-rewards-device') || '';
    registeredHere = /^[a-f0-9]{64}$/.test(deviceKey) && sessionStorage.getItem('bmc-rewards-created') === '1';
  } catch {}
  // A tab may retry a lost registration response. Explicit logout rotates the key.
  const prepareDevice = () => {
    if (!/^[a-f0-9]{64}$/.test(deviceKey)) {
      deviceKey = Array.from(crypto.getRandomValues(new Uint8Array(32)),value=>value.toString(16).padStart(2,'0')).join('');
      try { sessionStorage.setItem('bmc-rewards-device',deviceKey); } catch {}
    }
  };
  form.addEventListener('invalid', event => {
    const disclosure = event.target.closest('details');
    if (disclosure) disclosure.open = true;
  }, true);
  const readBirthday = data => {
    const dayText = String(data.get('birthdayDay') || '').trim();
    const monthText = String(data.get('birthdayMonth') || '').trim();
    if (!dayText && !monthText) return {birthdayDay:undefined,birthdayMonth:undefined};
    const birthdayDay = Number(dayText), birthdayMonth = Number(monthText);
    const date = new Date(Date.UTC(2000,birthdayMonth-1,birthdayDay));
    if (!dayText || !monthText || !Number.isInteger(birthdayDay) || !Number.isInteger(birthdayMonth) || birthdayMonth<1 || birthdayMonth>12 || birthdayDay<1 || date.getUTCMonth()!==birthdayMonth-1 || date.getUTCDate()!==birthdayDay) throw new Error('Completa el día y mes de nacimiento, o deja ambos en blanco.');
    return {birthdayDay,birthdayMonth};
  };
  const country = form.elements.countryCode;
  const customCountry = form.elements.customCountryCode;
  const applyCountry = () => {
    const other = country.value === 'other';
    mount.querySelector('[data-dial]').textContent = other ? 'Otro' : '+' + country.value;
    mount.querySelector('[data-country-custom]').hidden = !other;
    customCountry.disabled = !other; customCountry.required = other;
    form.elements.phone.placeholder = country.value === '52' ? '10 dígitos' : 'Número local';
    mount.querySelector('#phone-help').textContent = country.value === '52' ? 'Escribe los 10 dígitos, sin +52.' : 'Escribe el número sin el código de país.';
  };
  const readPhone = data => {
    const prefix = String(country.value === 'other' ? data.get('customCountryCode') || '' : country.value).trim().replace(/^\+/, '');
    let national = String(data.get('phone') || '').replace(/[\s()-]/g,'');
    if (!/^[1-9]\d{0,2}$/.test(prefix)) throw new Error('Revisa el código de país.');
    // Allow a complete number pasted by the user or phone autofill, without doubling its prefix.
    if (national.startsWith('+')) {
      if (!national.startsWith(`+${prefix}`)) throw new Error('Elige el país que corresponde a tu número.');
      national = national.slice(prefix.length+1);
    } else if (prefix === '52' && /^52\d{10}$/.test(national)) {
      national = national.slice(2);
    }
    if (prefix === '52' && !/^\d{10}$/.test(national)) throw new Error('Escribe los 10 dígitos de tu celular.');
    const phone = `+${prefix}${national}`;
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new Error('Revisa tu número de celular.');
    return phone;
  };
  country.addEventListener('change',applyCountry);
  applyCountry();
  const applyMode = () => {
    mode = form.elements.mode.value;
    if (heading) heading.textContent = mode === 'register' ? 'Únete a Rewards' : 'Inicia sesión';
    mount.querySelectorAll('[data-register-only]').forEach(container => {
      container.hidden = mode !== 'register';
      container.querySelectorAll('input,select').forEach(input=>input.disabled=mode!=='register');
    });
    const quick = quickRegistration && mode === 'register' && !emailProof;
    resume.hidden = mode !== 'login' || !registeredHere || !!challengeId;
    mount.querySelector('[data-email-field]').hidden = quick;
    form.elements.email.disabled = quick; form.elements.email.required = !quick;
    form.elements.marketingAccepted.closest('label').hidden = quick || mode !== 'register';
    form.elements.marketingAccepted.disabled = quick || mode !== 'register';
    if (!challengeId) submit.textContent = quick ? (whatsappRequired ? 'Recibir código por WhatsApp' : 'Crear mi tarjeta') : 'Enviar código';
    if (mode === 'login' && !emailAvailable) {
      mount.querySelector('[data-email-field]').hidden = true;
      form.elements.email.disabled = true;
      setStatus('El acceso por correo no está disponible. Puedes usar tu tarjeta guardada.', 'error');
    }
    submit.hidden = mode === 'login' && !emailAvailable;
  };
  const setBusy = value => {
    busy = value;
    form.setAttribute('aria-busy',String(value));
    submit.disabled = value; restart.disabled = value; resend.disabled = value;
    modeFields.disabled = value || Boolean(challengeId);
    fields.inert = value;
    pending.querySelectorAll('button').forEach(button=>button.disabled=value);
  };
  const reset = () => {
    challengeId = ''; emailProof = ''; enrollment = null;
    resend.hidden = true; pending.querySelector('[data-recovery-file]').value = '';
    form.hidden = false; pending.hidden = true; signout.hidden = true;
    linkAccount.hidden = true;
    fields.disabled = false; fields.hidden = false; modeFields.disabled = false; modeFields.hidden = false;
    form.elements.phone.readOnly = false; form.elements.email.readOnly = false;
    country.disabled = false; customCountry.readOnly = false; applyCountry();
    codeFields.hidden = true; codeInput.disabled = true; codeInput.required = false; codeInput.value = '';
    restart.hidden = true; submit.textContent = 'Enviar código'; applyMode(); setStatus('');
  };
  const login = async () => {
    const session = await request('loyalty-portal', {phone:enrollment.phone,emailProof});
    if (!session.ok || !session.token || !session.customer) throw new Error('No pudimos abrir tu cuenta. Solicita apoyo en sucursal.');
    form.hidden = true; pending.hidden = true; signout.hidden = false;
    emailProof = ''; challengeId = ''; form.reset();
    onSession(session); setStatus('');
  };
  const openThisCard = async phone => {
    const session = await request('loyalty-portal',{phone,deviceKey});
    if (!session.ok || !session.token || !session.customer) throw new Error('No pudimos abrir tu tarjeta. Intenta nuevamente.');
    form.hidden = true; pending.hidden = true; signout.hidden = false;
    form.reset(); enrollment = null; challengeId = ''; codeInput.value = '';
    onSession(session); setStatus('');
  };
  resume.addEventListener('click', async () => {
    if (busy || !registeredHere || !deviceKey || challengeId) return;
    setBusy(true); setStatus('Abriendo tu tarjeta...');
    try { await openThisCard(readPhone(new FormData(form))); }
    catch (error) { setStatus(error.status === 401 ? 'No pudimos verificar esta tarjeta. Usa tu correo de recuperación.' : error.message,'error'); }
    finally { setBusy(false); }
  });
  const complete = async () => {
    if (mode === 'register') {
      const result = await request('loyalty-enrollment-auth',{action:'register',emailProof,enrollment});
      if (result.status === 'staff_link_required') { form.hidden = true; pending.hidden = false; setStatus('Tu saldo sigue protegido. Recupera el acceso con tu tarjeta.'); return; }
      if (result.status !== 'ready') throw new Error('El registro no quedó confirmado. Intenta nuevamente.');
    }
    await login();
  };
  const whatsappSignup = () => whatsappRequired && mode === 'register' && !emailProof;
  const sendCode = async () => {
    const whatsapp = whatsappSignup();
    const body = whatsapp ? { action:'request_whatsapp', enrollment, deviceKey } : { action:'request', email:enrollment.email };
    const result = await request('loyalty-enrollment-auth',body);
    if (!result.challengeId) throw new Error('No se confirmó el envío del código.');
    challengeId = result.challengeId; resendAt = Date.now() + 60_000;
    fields.disabled = true; fields.hidden = true; modeFields.disabled = true; modeFields.hidden = true;
    codeFields.hidden = false; codeInput.disabled = false; codeInput.required = true; codeInput.value = '';
    codeFields.querySelector('label span').textContent = whatsapp ? 'Código de WhatsApp' : 'Código de tu correo';
    mount.querySelector('[data-code-destination]').textContent = whatsapp
      ? `Revisa WhatsApp en ${enrollment.phone}. El código vence en 10 minutos.`
      : `Enviado a ${enrollment.email}. Vence en 10 minutos.`;
    restart.hidden = false; resend.hidden = false;
    submit.textContent = whatsapp ? 'Verificar y crear tarjeta' : 'Entrar a mi cuenta';
    setStatus(whatsapp ? '' : 'Revisa tu correo, incluida la carpeta de spam.');
    codeInput.focus();
  };
  const createCard = async () => {
    const result = await request('loyalty-enrollment-auth',{action:'register_quick',enrollment,deviceKey,
      ...(whatsappRequired ? {challengeId,code:codeInput.value} : {})});
    if (result.status === 'recovery_required') {
      form.elements.mode.value = 'login'; reset();
      setStatus('No pudimos crear una tarjeta nueva con estos datos. Usa tu correo verificado para entrar.','error');
      return;
    }
    if (result.status !== 'ready') throw new Error('No se confirmó el registro. Intenta nuevamente.');
    registeredHere = true;
    try { sessionStorage.setItem('bmc-rewards-created','1'); } catch {}
    await openThisCard(enrollment.phone);
  };
  form.addEventListener('change', event => {
    if (event.target.name !== 'mode') return;
    setStatus('');
    applyMode();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (busy || !form.reportValidity()) return;
    setBusy(true); setStatus('Procesando...');
    try {
      if (!challengeId) {
        const data = new FormData(form);
        const phone = readPhone(data);
        enrollment = {name:String(data.get('name')||'').trim(),phone,email:String(data.get('email')||'').trim().toLowerCase(),...readBirthday(data),privacyAccepted:data.get('privacyAccepted')==='on',marketingAccepted:data.get('marketingAccepted')==='on'};
        if (mode === 'register' && !enrollment.name) throw new Error('Escribe tu nombre.');
        if (quickRegistration && mode === 'register') {
          prepareDevice();
          if (whatsappRequired) await sendCode();
          else await createCard();
          return;
        }
        if (!emailAvailable) throw new Error('El acceso por correo no está disponible. Usa tu tarjeta guardada.');
        await sendCode();
      } else if (whatsappSignup()) {
        await createCard();
      } else {
        if (emailProof && mode === 'register' && !fields.disabled) {
          const data = new FormData(form);
          enrollment = {...enrollment, name:String(data.get('name')||'').trim(),
            ...readBirthday(data),
            privacyAccepted:data.get('privacyAccepted')==='on',marketingAccepted:data.get('marketingAccepted')==='on'};
        }
        if (!emailProof) {
          const result = await request('loyalty-enrollment-auth',{action:'verify',challengeId,code:codeInput.value});
          if (!result.emailProof) throw new Error('No se pudo verificar el código.');
          emailProof = result.emailProof;
        }
        await complete();
      }
    } catch (error) {
      if (emailProof && mode === 'login' && error.code === 'account_not_linked') linkAccount.hidden = false;
      if (error.status === 401 && emailProof) { reset(); setStatus('Tu código venció. Solicita uno nuevo para continuar.', 'error'); return; }
      if (error.status === 401) { codeInput.value = ''; codeInput.focus(); }
      setStatus(error.message || 'No pudimos completar la solicitud.', 'error');
    }
    finally { setBusy(false); }
  });
  restart.addEventListener('click',reset);
  resend.addEventListener('click',async()=>{
    if (busy || !enrollment) return;
    if (Date.now()<resendAt) { setStatus(`Puedes reenviar en ${Math.ceil((resendAt-Date.now())/1000)} segundos.`); return; }
    setBusy(true);
    try {
      await sendCode();
      emailProof = '';
      setStatus(whatsappSignup() ? 'Revisa el último código de WhatsApp.' : 'Nuevo código enviado. Revisa tu correo.','success');
    } catch(error) {setStatus(error.message,'error');} finally {setBusy(false);}
  });
  pending.querySelector('[data-recovery-submit]').addEventListener('click',async()=>{
    if (busy || !emailProof || !enrollment) return;
    const file=pending.querySelector('[data-recovery-file]').files[0];
    if (!file || !/\.pkpass$/i.test(file.name) || file.size>1_000_000) {setStatus('Elige tu archivo .pkpass original (máximo 1 MB).','error'); return;}
    setBusy(true); setStatus('Verificando tu tarjeta...');
    try {
      const walletPass=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(new Error('No pudimos leer la tarjeta.'));reader.readAsDataURL(file);});
      const result=await request('loyalty-enrollment-auth',{action:'recover_wallet',emailProof,enrollment,walletPass});
      if(result.status!=='ready')throw new Error('No se confirmó el acceso.');
      pending.querySelector('[data-recovery-file]').value=''; await login();
    }catch(error){if(error.status===401)reset();setStatus(error.status===401?'Tu código venció. Solicita uno nuevo.':error.message,'error');}finally{setBusy(false);}
  });
  mount.querySelector('[data-enrollment-new]').addEventListener('click',reset);
  mount.querySelector('[data-enrollment-check]').addEventListener('click',async()=>{
    if (busy) return; setBusy(true);
    try { await complete(); } catch(error) { if (error.status === 401) reset(); setStatus(error.status === 401 ? 'Tu código venció. Solicita uno nuevo.' : error.message || 'Solicita un nuevo código para continuar.','error'); } finally {setBusy(false);}
  });
  const backup = root.querySelector('[data-backup]');
  const backupForm = backup.querySelector('form');
  const backupNote = backup.querySelector('[data-backup-note]');
  const backupEmail = backupForm.elements.backupEmail;
  const backupCode = backupForm.elements.backupCode;
  const backupSubmit = backupForm.querySelector('[type=submit]');
  const backupReset = backupForm.querySelector('[type=reset]');
  let backupChallenge = '';
  const resetBackup = () => {
    backupChallenge = ''; backupEmail.readOnly = false; backupCode.required = false;
    backupCode.disabled = true; backupCode.parentElement.hidden = true;
    backupSubmit.textContent = 'Enviar código'; backupNote.textContent = ''; backupReset.hidden = true;
    backupSubmit.disabled = false; backupReset.disabled = false;
  };
  backupForm.addEventListener('reset',resetBackup);
  backupForm.addEventListener('submit',async event => {
    event.preventDefault();
    const token = getToken();
    if (!token || backupSubmit.disabled || !backupForm.reportValidity()) return;
    backupSubmit.disabled = true; backupReset.disabled = true;
    backupNote.textContent = 'Un momento…';
    try {
      if (!backupChallenge) {
        if (!emailAvailable) throw new Error('El servicio de correo no está disponible ahora.');
        backupEmail.readOnly = true;
        const result = await request('loyalty-enrollment-auth',{action:'request',email:backupEmail.value.trim().toLowerCase()});
        if (token !== getToken()) return;
        if (!result.challengeId) throw new Error('No se confirmó el envío del código.');
        backupChallenge = result.challengeId;
        backupCode.disabled = false; backupCode.parentElement.hidden = false; backupCode.required = true;
        backupSubmit.textContent = 'Confirmar correo'; backupReset.hidden = false;
        backupNote.textContent = 'Revisa tu correo. El código vence en 10 minutos.';
        backupCode.focus();
        return;
      }
      const proof = await request('loyalty-enrollment-auth',{action:'verify',challengeId:backupChallenge,code:backupCode.value});
      if (token !== getToken()) return;
      if (!proof.emailProof) throw new Error('Solicita un código nuevo.');
      const session = await request('loyalty-portal',{action:'protect_access',token,deviceKey,emailProof:proof.emailProof});
      if (token !== getToken()) return;
      if (!session.ok || !session.token || !session.customer) throw new Error('No pudimos confirmar el acceso.');
      backupForm.reset(); backup.open = false;
      registeredHere = false; deviceKey = '';
      try { sessionStorage.removeItem('bmc-rewards-device'); sessionStorage.removeItem('bmc-rewards-created'); } catch {}
      onSession(session);
      setStatus('Correo verificado. Ya puedes recuperar tu tarjeta.', 'success');
    } catch(error) {
      if (token !== getToken()) return;
      if (!backupChallenge) backupEmail.readOnly = false;
      backupNote.textContent = error.message;
    } finally {
      if (token === getToken()) { backupSubmit.disabled = false; backupReset.disabled = false; }
    }
  });
  const closeSession = event => {
    root.dispatchEvent(new CustomEvent('enrollment:signout'));
    if (event.type !== 'enrollment:expired' || !registeredHere) {
      try { sessionStorage.removeItem('bmc-rewards-device'); sessionStorage.removeItem('bmc-rewards-created'); } catch {}
      registeredHere = false; deviceKey = '';
    }
    form.reset(); backupForm.reset(); backup.open = false;
    if (registeredHere) form.elements.mode.value = 'login';
    mount.querySelector('[data-birthday-details]').open = false;
    reset(); window.scrollTo(0,0);
  };
  signout.addEventListener('click',closeSession);
  root.addEventListener('enrollment:expired',closeSession);
  // A verified existing email can finish enrollment without asking for another code.
  linkAccount.addEventListener('click', () => {
    linkAccount.hidden = true;
    form.elements.mode.value = 'register'; applyMode();
    fields.disabled = false; fields.hidden = false; modeFields.disabled = true;
    form.elements.phone.readOnly = true; form.elements.email.readOnly = true;
    country.disabled = true; customCountry.readOnly = true;
    codeFields.hidden = true; codeInput.required = false;
    submit.textContent = 'Activar mi acceso';
    setStatus('Completa tus datos. Tu correo ya está verificado.');
    form.elements.name.focus();
  });
  page.querySelectorAll('[data-enrollment-mode]').forEach(button => button.addEventListener('click', () => {
    if (busy || challengeId || emailProof || form.hidden) return;
    form.elements.mode.value = button.dataset.enrollmentMode; applyMode();
  }));
  if (location.hash === '#mi-tarjeta' || registeredHere) form.elements.mode.value = 'login';
  applyMode();
  if (restoreSession && await restoreSession()) {
    form.hidden = true; signout.hidden = false;
    setStatus('');
  }
}
