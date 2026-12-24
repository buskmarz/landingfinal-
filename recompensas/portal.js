import { initEnrollment } from './enrollment.js?v=rw1';

export function initPortal(rewardsPortalRoot, API_BASE, IS_LOCAL_PREVIEW) {
  const portalForm = rewardsPortalRoot.querySelector("[data-portal-form]");
  const portalStatus = rewardsPortalRoot.querySelector("[data-portal-status]");
  const portalSubmit = rewardsPortalRoot.querySelector("[data-portal-submit]");
  const portalReset = rewardsPortalRoot.querySelector("[data-portal-reset]");
  const portalResults = rewardsPortalRoot.querySelector("[data-portal-results]");
  const portalWallet = rewardsPortalRoot.querySelector("[data-portal-wallet]");
  const portalWalletLinks = rewardsPortalRoot.querySelector("[data-portal-wallet-links]");
  const portalMovements = rewardsPortalRoot.querySelector("[data-portal-movements]");
  const portalFields = {
    name: rewardsPortalRoot.querySelector("[data-portal-name]"),
    phone: rewardsPortalRoot.querySelector("[data-portal-phone]"),
    level: rewardsPortalRoot.querySelector("[data-portal-level]"),
    balance: rewardsPortalRoot.querySelector("[data-portal-balance]"),
    pending: rewardsPortalRoot.querySelector("[data-portal-pending]"),
    monthSpend: rewardsPortalRoot.querySelector("[data-portal-month-spend]"),
    monthEarned: rewardsPortalRoot.querySelector("[data-portal-month-earned]"),
    nextAmount: rewardsPortalRoot.querySelector("[data-portal-next-amount]"),
    nextLabel: rewardsPortalRoot.querySelector("[data-portal-next-label]"),
    progressTitle: rewardsPortalRoot.querySelector("[data-portal-progress-title]"),
    legacyProgress: rewardsPortalRoot.querySelector("[data-portal-legacy-progress]"),
    hybridLoyalty: rewardsPortalRoot.querySelector("[data-portal-loyalty]"),
    stamps: rewardsPortalRoot.querySelector("[data-portal-stamps]"),
    freeDrinks: rewardsPortalRoot.querySelector("[data-portal-free-drinks]"),
    expiry: rewardsPortalRoot.querySelector("[data-portal-expiry]"),
    session: rewardsPortalRoot.querySelector("[data-portal-session]"),
  };
  const PORTAL_STORAGE_KEY = "bmood_rewards_portal_token";
  let currentPortalToken = "";
  let portalSessionRevision = 0;
  let verifiedEmailMode = false;
  let portalModeReady = false;
  const portalEndpoint = () => verifiedEmailMode
    ? '/sistema/api/loyalty-portal'
    : `${API_BASE}/recompensas-consulta`;

  const sendPortalEvent = (eventName, cta = "rewards_portal") => {
    if (IS_LOCAL_PREVIEW || !eventName) return;
    const body = JSON.stringify({
      event: eventName,
      cta,
      path: window.location.pathname,
      href: window.location.origin + window.location.pathname,
    });
    if (navigator.sendBeacon) {
      navigator.sendBeacon(`${API_BASE}/track-event`, new Blob([body], { type: "application/json" }));
      return;
    }
    fetch(`${API_BASE}/track-event`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => {});
  };

  const formatMoney = (value) => {
    const amount = Number(value || 0);
    return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(amount);
  };

  const formatDateTime = (value) => {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("es-MX", {
      dateStyle: "medium",
      timeStyle: "short", timeZone: "America/Mexico_City",
    }).format(date);
  };

  const element = name => rewardsPortalRoot.querySelector(`[data-${name}]`);
  const refresh = element("portal-refresh");
  const qrButton = element("qr-open");
  const qrDialog = element("qr-dialog");
  const toggle = element("ledger-toggle");
  let expires = 0;
  let expirationTimeout;
  let busyWallet = false;
  let latestRead = 0;
  let walletRead = 0;
  let viewedMovements = [];

  const storage = (type, action, value) => {
    try { return window[type][action](PORTAL_STORAGE_KEY, value); } catch { return null; }
  };

  const setPortalStatus = (message, tone = "neutral") => {
    const open = !portalResults.hidden;
    portalStatus.textContent = open ? "" : message;
    const walletStatus = element("wallet-status");
    walletStatus.textContent = open ? message : "";
    portalStatus.dataset.tone = walletStatus.dataset.tone = tone;
    if (tone === "error") (open ? walletStatus : portalStatus).scrollIntoView({block:"nearest"});
  };
  const showAccount = open => {
    rewardsPortalRoot.querySelectorAll("[data-guest]").forEach(node => { node.hidden = open; });
    portalResults.hidden = !open;
    portalReset.hidden = !open || verifiedEmailMode;
    element("enrollment-signout").hidden = !open || !verifiedEmailMode;
  };

  const clearPortalSession = () => {
    portalSessionRevision += 1;
    latestRead++; walletRead++;
    clearTimeout(expirationTimeout); expires = 0;
    currentPortalToken = "";
    storage("localStorage","removeItem");
    storage("sessionStorage","removeItem");
    showAccount(false);
    busyWallet = false;
    refresh.disabled = false;
    qrDialog.close();
    element("portal-qr").removeAttribute("src");
    element("qr-large").removeAttribute("src");
    portalWallet.hidden = true;
    portalWalletLinks.replaceChildren();
    portalMovements.replaceChildren();
    viewedMovements = [];
    for (const name of ["name","phone","level","balance","pending","monthSpend","monthEarned","nextAmount","nextLabel","expiry","session","stamps","freeDrinks"]) {
      portalFields[name].textContent = "";
    }
    for (const name of ["portal-folio","stamp-progress","release","release-time","birthday-copy","benefit-title"]) element(name).textContent = "";
    element("stamp-row").replaceChildren();
    element("pass-drinks").textContent = "";
    element("backup").hidden = true;
  };

  const expireSession = () => {
    if (verifiedEmailMode) rewardsPortalRoot.dispatchEvent(new CustomEvent("enrollment:expired"));
    else clearPortalSession();
    setPortalStatus("Tu sesión terminó. Vuelve a entrar para ver tu tarjeta.");
  };
  const checkExpiry = () => { if (expires && expires <= Date.now()) expireSession(); };
  document.addEventListener("visibilitychange",checkExpiry);
  window.addEventListener("pageshow",event => {
    if (event.persisted && currentPortalToken &&
        storage(verifiedEmailMode ? "sessionStorage" : "localStorage","getItem") !== currentPortalToken) expireSession();
    checkExpiry();
  });

  const svgIcon = name => `<svg aria-hidden="true" class="rw-icon" width="20" height="20"><use href="/recompensas/icons.svg#${name}"></use></svg>`;
  const renderMovements = () => {
    const expanded = toggle.getAttribute("aria-expanded") === "true";
    toggle.hidden = viewedMovements.length <= 3;
    toggle.textContent = expanded ? "Ver menos" : "Ver todos";
    if (!viewedMovements.length) {
      portalMovements.innerHTML = '<p class="empty-history">Aquí aparecerá tu primer movimiento.</p>';
      return;
    }
    const status = { pending:"Por liberarse", available:"", redeemed:"Usado", expired:"Vencido", reversed:"Revertido" };
    const fragment = document.createDocumentFragment();
    for (const movement of expanded ? viewedMovements : viewedMovements.slice(0,3)) {
      const row = document.createElement("article");
      const positive = Number(movement.amount) > 0;
      const icon = movement.movementType === "reverse" ? "Undo2" : movement.status === "pending" ? "Timer" : positive ? "ArrowDownLeft" : "ArrowUpRight";
      row.className = "movement";
      row.innerHTML = `<span class="movement-icon">${svgIcon(icon)}</span><div><strong></strong><time></time><small></small></div><b></b>`;
      row.querySelector("strong").textContent = movement.label || "Movimiento";
      row.querySelector("time").textContent = formatDateTime(movement.at);
      const extra = movement.status === "pending" && movement.availableAt ? "Disponible " + formatDateTime(movement.availableAt)
        : movement.status === "available" && movement.expiresAt ? "Vence " + formatDateTime(movement.expiresAt) : "";
      row.querySelector("small").textContent = [status[movement.status],extra,movement.notes].filter(Boolean).join(" · ");
      row.querySelector("b").textContent = (positive ? "+" : "") + formatMoney(movement.amount);
      row.querySelector("b").classList.toggle("positive", positive && !["reversed","expired","pending"].includes(movement.status));
      fragment.append(row);
    }
    portalMovements.replaceChildren(fragment);
  };
  toggle.addEventListener("click",() => {
    toggle.setAttribute("aria-expanded",String(toggle.getAttribute("aria-expanded") !== "true"));
    renderMovements();
  });
  qrButton.addEventListener("click",() => {
    if (!currentPortalToken) return;
    element("qr-large").src = element("portal-qr").src;
    qrDialog.showModal();
  });
  const walletPassUrl = (passes = [], platform) => {
    const target = String(platform || "").toLowerCase();
    return (Array.isArray(passes) ? passes : []).find((pass) => String(pass.platform || "").toLowerCase() === target && pass.installUrl)?.installUrl || "";
  };

  const walletTarget = (raw,platform) => {
    if (!raw) return null;
    const url = new URL(raw,location.origin);
    if (url.username || url.password) return null;
    if (IS_LOCAL_PREVIEW && url.origin === location.origin && url.pathname === "/wallet-demo") return url.href;
    if (url.protocol !== "https:") return null;
    if (platform === "google") {
      return ["pay.google.com","wallet.google.com","wallet.googleusercontent.com"].includes(url.host) ? url.href : null;
    }
    if (url.host === "app.passcreator.com") return url.href;
    const issuer = url.origin === location.origin || ["bmoodcoffee.com","www.bmoodcoffee.com","tareascontrol.netlify.app"].includes(url.host);
    return issuer && /\/(?:\.netlify\/functions|sistema\/api)\/apple-wallet-pass$/.test(url.pathname)
      && url.searchParams.get("passId") && url.searchParams.get("token") ? url.href : null;
  };

  const renderWalletLinks = async (wallet, token) => {
    const revision = ++walletRead;
    const ua = navigator.userAgent;
    const android = /Android/i.test(ua);
    const iOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    let availability = wallet?.availability;
    if (!availability && verifiedEmailMode) {
      try {
        const res = await fetch(portalEndpoint()+"?view=wallet",{
          headers:{Authorization:"Bearer "+token},credentials:"omit",cache:"no-store",
          referrerPolicy:"no-referrer",signal:AbortSignal.timeout(7000)
        });
        if (res.ok) availability = (await res.json()).availability;
      } catch { /* A web card remains usable when a provider cannot be verified. */ }
    }
    if (revision !== walletRead || token !== currentPortalToken) return;
    const platforms = ["apple","google"].filter(platform => {
      if ((platform === "apple" && android) || (platform === "google" && iOS)) return false;
      return availability?.[platform] === true || (!verifiedEmailMode && Boolean(walletTarget(walletPassUrl(wallet?.passes,platform), platform)));
    });
    portalWalletLinks.replaceChildren();
    for (const platform of platforms) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.walletPlatform = platform;
      button.setAttribute("aria-label","Agregar a " + (platform === "apple" ? "Apple" : "Google") + " Wallet");
      if (platform === "google") {
        button.className = "wallet-google";
        button.innerHTML = '<img src="/recompensas/google-wallet.svg" alt="Agregar a Google Wallet" width="239" height="55">';
      } else {
        button.className = "wallet-apple";
        button.innerHTML = svgIcon("Wallet") + "<span>Agregar a Apple Wallet</span>";
      }
      portalWalletLinks.append(button);
    }
    portalWallet.hidden = !platforms.length;
    if (!platforms.length && qrButton.hidden) {
      element("portal-wallet-note").textContent = "No pudimos cargar la tarjeta. Actualiza tu saldo para reintentar.";
    }
  };

  const issueWalletPass = async (platform) => {
    if (!currentPortalToken) {
      setPortalStatus("Primero consulta tu saldo.", "error");
      return;
    }
    if (busyWallet || refresh.disabled) return;
    busyWallet = true;
    const target = platform === "apple" ? "apple" : "google";
    const revision = portalSessionRevision;
    const token = currentPortalToken;

    portalWalletLinks.querySelectorAll("button").forEach(node => node.disabled = true);
    setPortalStatus(target === "apple" ? "Preparando Apple Wallet..." : "Preparando Google Wallet...");
    try {
      const res = await fetch(portalEndpoint(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: target === "apple" ? "issue_apple_wallet" : "issue_google_wallet", token }),
        credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(30000),
      });
      const data = await res.json().catch(() => ({}));
      if (revision !== portalSessionRevision || token !== currentPortalToken) return;
      if (res.status === 401) return expireSession();
      if (!res.ok || !data?.ok) throw new Error(data.error || "No se pudo generar tu tarjeta digital.");
      if (data.customer) renderPortalCustomer(data, currentPortalToken, { skipScroll: true, keepWallet: true });
      const installUrl = walletTarget(data.installUrl || walletPassUrl(data.customer?.wallet?.passes, target),target);
      if (!installUrl) throw new Error("No se recibió el enlace de Wallet.");
      sendPortalEvent("wallet_issue_success", target);
      setPortalStatus("Tarjeta lista. Abriendo Wallet...", "success");
      window.location.href = installUrl;
    } catch (error) {
      if (revision !== portalSessionRevision || token !== currentPortalToken) return;
      sendPortalEvent("wallet_issue_error", target);
      const connectionError = ["TimeoutError", "AbortError", "TypeError"].includes(error.name);
      setPortalStatus(connectionError ? "No pudimos conectar con Wallet. Intenta de nuevo; tu cuenta sigue guardada." : error.message || "No se pudo generar tu tarjeta digital.", "error");
    } finally {
      if (token === currentPortalToken) {
        busyWallet = false;
        portalWalletLinks.querySelectorAll("button").forEach(node => node.disabled = false);
      }
    }
  };

  const renderPortalCustomer = (payload, token, options = {}) => {
    const customer = payload?.customer;
    if (!customer) return;
    const profile = customer.profile || {};
    const hybrid = profile.loyaltyProgram === "hybrid";
    const publicCustomer = customer.customer || {};
    const sessionExpiresAt = payload.sessionExpiresAt ? formatDateTime(payload.sessionExpiresAt) : "";

    if (portalFields.name) portalFields.name.textContent = publicCustomer.name || "Cliente Better Mood";
    if (portalFields.phone) portalFields.phone.textContent = publicCustomer.phoneMasked || "";
    if (portalFields.level) {
      const levelName = profile.cashbackLevelLabel || "Bronce";
      const pct = profile.cashbackPct ? `${Number(profile.cashbackPct).toFixed(2)}% de saldo` : "";
      portalFields.level.textContent = hybrid ? (profile.cashbackPct != null ? `${Number(profile.cashbackPct)}% de cashback` : "Rewards") : pct ? `${levelName} · ${pct}` : levelName;
    }
    if (portalFields.balance) portalFields.balance.textContent = formatMoney(profile.availableCashbackBalance);
    if (portalFields.pending) portalFields.pending.textContent = formatMoney(profile.pendingCashbackBalance);
    if (portalFields.monthSpend) portalFields.monthSpend.textContent = formatMoney(profile.currentMonthEligibleSpend);
    if (portalFields.monthEarned) portalFields.monthEarned.textContent = formatMoney(profile.currentMonthCashbackEarned);
    if (portalFields.hybridLoyalty) portalFields.hybridLoyalty.toggleAttribute("hidden", !hybrid);
    if (portalFields.legacyProgress) portalFields.legacyProgress.hidden = hybrid;
    if (portalFields.stamps) portalFields.stamps.textContent = hybrid
      ? `${Number(profile.currentProgressVisits || 0)} de ${Number(profile.visitsPerReward || 6)}`
      : "0 de 6";
    if (portalFields.freeDrinks) portalFields.freeDrinks.textContent = hybrid
      ? String(Number(profile.availableRewardsCount || 0))
      : "0";
    if (portalFields.progressTitle) portalFields.progressTitle.textContent = hybrid ? "Sellos" : "Progreso de nivel";
    if (portalFields.nextAmount) portalFields.nextAmount.textContent = hybrid
      ? `${Number(profile.currentProgressVisits || 0)} de ${Number(profile.visitsPerReward || 6)}`
      : formatMoney(profile.amountToNextTier);
    if (portalFields.nextLabel) {
      portalFields.nextLabel.textContent = hybrid
        ? `${Number(profile.availableRewardsCount || 0)} bebidas gratis disponibles`
        : profile.nextTierLabel
        ? `Te faltan ${formatMoney(profile.amountToNextTier)} para ${profile.nextTierLabel}.`
        : "Ya estás en el nivel más alto.";
    }
    if (portalFields.expiry) {
      portalFields.expiry.textContent = customer.promo?.nearestExpiry
        ? `Próximo vencimiento: ${formatDateTime(customer.promo.nearestExpiry)}`
        : "Sin vencimientos cercanos.";
    }
    if (portalFields.session) {
      portalFields.session.textContent = sessionExpiresAt
        ? `Sesión hasta ${sessionExpiresAt}.`
        : "";
    }

    if (token !== currentPortalToken) {
      portalSessionRevision++;
      latestRead++;
      currentPortalToken = token;
      portalWallet.hidden = true;
      portalWalletLinks.replaceChildren();
      toggle.setAttribute("aria-expanded","false");
      element("backup").hidden = !payload.canProtectAccess || !rewardsPortalRoot.hasAttribute("data-email-active");
      storage(verifiedEmailMode ? "sessionStorage" : "localStorage","setItem",token);
    }
    if (payload.sessionExpiresAt) {
      clearTimeout(expirationTimeout);
      expires = Date.parse(payload.sessionExpiresAt);
      if (!Number.isFinite(expires) || expires <= Date.now()) { expireSession(); return; }
      expirationTimeout = setTimeout(expireSession, expires - Date.now());
    }
    const count = Number(profile.currentProgressVisits || 0);
    const goal = Number(profile.visitsPerReward || 6);
    const left = Math.max(0,goal-count);
    const free = Number(profile.availableRewardsCount || 0);
    element("pass-drinks").textContent = free + (free === 1 ? " bebida" : " bebidas");
    const birthday = customer.promo?.birthday;
    const pending = Number(profile.pendingCashbackBalance || 0);
    portalFields.balance.classList.toggle("long-amount", portalFields.balance.textContent.length > 8);
    element("stamp-row").replaceChildren();
    if (hybrid && goal > 0 && goal <= 12) {
      for (let n = 0; n < goal; n++) {
        const stamp = document.createElement("span");
        stamp.className = n < count ? "stamp filled" : "stamp";
        element("stamp-row").append(stamp);
      }
    }
    const nextDrink = left === 1 ? "Falta 1 sello para tu bebida gratis" : `Faltan ${left} sellos para tu bebida gratis`;
    element("stamp-progress").textContent = !left ? "¡Meta alcanzada!" : free > 0
      ? `Próxima en ${left} ${left === 1 ? "sello" : "sellos"}`
      : nextDrink;
    element("release").textContent = pending ? `+${formatMoney(pending)} en espera` : "";
    element("release-time").textContent = pending && customer.promo?.nextRelease ? "Próxima liberación: " + formatDateTime(customer.promo.nextRelease) : "";
    element("benefit").hidden = free <= 0;
    element("benefit-title").textContent = hybrid ? (free === 1 ? "1 bebida disponible" : free + " bebidas disponibles")
      : free + (free === 1 ? " recompensa disponible" : " recompensas disponibles");
    element("reward-count").hidden = !hybrid;
    element("birthday-perk").hidden = !birthday?.rewardLabel || !(birthday.isBirthdayToday || birthday.daysUntilBirthday <= 7);
    element("birthday-copy").textContent = birthday?.rewardLabel
      ? (birthday.isBirthdayToday ? "¡Feliz cumpleaños! Pregunta en caja por tu " : "En tu cumpleaños, pregunta por tu ") + birthday.rewardLabel + "."
      : "";
    element("portal-folio").textContent = publicCustomer.cardFolio || "";
    const validQr = /^data:image\/(gif|png);base64,[a-zA-Z0-9+/=]+$/.test(publicCustomer.qrImage || "");
    qrButton.hidden = !validQr;
    if (validQr) element("portal-qr").src = publicCustomer.qrImage;
    else element("portal-qr").removeAttribute("src");
    element("portal-wallet-note").textContent = validQr ? "Muestra el QR en caja." : "Guarda tu tarjeta para usarla en caja.";
    viewedMovements = Array.isArray(customer.movements) ? customer.movements : [];
    renderMovements();
    showAccount(true);
    if (!options.keepWallet) void renderWalletLinks(customer.wallet,token);
    if (!options.skipScroll) {
      window.scrollTo(0,0);
      document.getElementById("results-title").focus({preventScroll:true});
    }
  };

  const loadPortalSession = async (token, options = {}) => {
    if (!token || busyWallet) return false;
    const revision = ++latestRead;
    refresh.disabled = true;
    try {
      const res = await fetch(portalEndpoint(), {
        headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
        cache: "no-store", credentials:"omit", referrerPolicy: "no-referrer",signal:AbortSignal.timeout(20000)
      });
      const data = await res.json().catch(() => ({}));
      if (revision !== latestRead) return false;
      if (res.status === 401 || res.status === 403) { expireSession(); return false; }
      if (res.status === 429) {
        if (!currentPortalToken) element("retry-access").hidden = false;
        setPortalStatus("Demasiadas consultas. Espera unos minutos y vuelve a intentar.", "error");
        return false;
      }
      if (!res.ok || !data?.ok || !data.customer) throw new Error("No se pudo abrir tu consulta.");
      renderPortalCustomer(data, token, {skipScroll:options.refresh});
      if (!options.silent) setPortalStatus("Saldo actualizado.", "success");
      return true;
    } catch {
      if (revision !== latestRead) return false;
      if (!currentPortalToken) element("retry-access").hidden = false;
      setPortalStatus(currentPortalToken ? "Sin conexión. Mostramos tu última consulta. Actualiza para reintentar." : "No pudimos recuperar la sesión. Reintenta sin registrarte de nuevo.", "error");
      return false;
    } finally {
      refresh.disabled = false;
    }
  };
  refresh.addEventListener("click", () => loadPortalSession(currentPortalToken,{refresh:true}));

  portalForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!portalModeReady || verifiedEmailMode) return;
    const formData = new FormData(portalForm);
    const payload = {
      phone: String(formData.get("phone") || "").trim(),
      birthdayDay: String(formData.get("birthdayDay") || "").trim(),
      birthdayMonth: String(formData.get("birthdayMonth") || "").trim(),
    };

    if (!payload.phone || !payload.birthdayDay || !payload.birthdayMonth) {
      setPortalStatus("Captura teléfono, día y mes.", "error");
      return;
    }

    sendPortalEvent("rewards_check_start", "portal_form");
    const revision = portalSessionRevision;
    setPortalStatus("Consultando saldo...");
    if (portalSubmit) portalSubmit.disabled = true;

    try {
      const res = await fetch(`${API_BASE}/recompensas-consulta`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (revision !== portalSessionRevision) return;
      if (!res.ok || !data?.ok || !data?.token) {
        throw new Error(data.error || "No pudimos validar tus datos.");
      }
      renderPortalCustomer(data, data.token);
      sendPortalEvent("rewards_check_success", "portal_form");
      setPortalStatus("Consulta lista.", "success");
    } catch (error) {
      if (revision !== portalSessionRevision) return;
      clearPortalSession();
      sendPortalEvent("rewards_check_error", "portal_form");
      setPortalStatus(error.message || "No pudimos validar tus datos.", "error");
    } finally {
      if (portalSubmit) portalSubmit.disabled = false;
    }
  });

  portalReset?.addEventListener("click", () => {
    portalForm?.reset();
    currentPortalToken = "";
    clearPortalSession();
    sendPortalEvent("rewards_session_close", "portal_reset");
    setPortalStatus("Consulta cerrada. Puedes volver a ingresar tus datos cuando quieras.");
  });

  portalWalletLinks?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-wallet-platform]");
    if (!button) return;
    event.preventDefault();
    issueWalletPass(button.getAttribute("data-wallet-platform"));
  });

  rewardsPortalRoot.addEventListener('enrollment:signout', clearPortalSession);
  return initEnrollment({
    root: rewardsPortalRoot, setStatus:setPortalStatus,
    restoreSession: () => loadPortalSession(storage("sessionStorage","getItem"), {silent:true}),
    getToken: () => currentPortalToken,
    onSession: data => renderPortalCustomer(data, data.token),
    onMode: enabled => {
      verifiedEmailMode = enabled;
      portalModeReady = true;
      if (enabled) { storage("localStorage","removeItem"); return; }
      const token = storage("localStorage","getItem");
      if (token) loadPortalSession(token, {silent:true});
    }
  });
}
