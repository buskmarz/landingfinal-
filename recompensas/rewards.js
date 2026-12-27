(function () {
  const nav = document.querySelector('[data-rewards-nav]');
  const toggle = document.querySelector('[data-rewards-nav-toggle]');

  function setOpen(open) {
    toggle?.setAttribute('aria-expanded', String(open));
    toggle?.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
    nav?.classList.toggle('is-open', open);
  }

  toggle?.addEventListener('click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'));

  nav?.querySelectorAll('a').forEach(function (link) {
    link.addEventListener('click', () => setOpen(false));
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && nav?.classList.contains("is-open")) {
      setOpen(false);
      toggle.focus();
    }
  });
  function dismissOutsideNav(event) {
    if (nav?.classList.contains('is-open') && !nav.contains(event.target) && !toggle?.contains(event.target)) {
      setOpen(false);
    }
  }
  document.addEventListener('pointerup', dismissOutsideNav, true);
  document.addEventListener('click', dismissOutsideNav, true);
  document.addEventListener('focusin', dismissOutsideNav);
  window.matchMedia('(max-width: 820px)').addEventListener('change', () => setOpen(false));
  window.addEventListener('pageshow', event => {
    if (event.persisted) setOpen(false);
  });
  document.querySelector("[data-retry-access]")?.addEventListener("click", () => location.reload());
  document.querySelector("[data-benefit] a")?.addEventListener("click", event => {
    const options = document.getElementById("opciones-bebida");
    if (!options) return;
    event.preventDefault();
    options.open = true;
    options.querySelector("summary").focus({preventScroll:true});
    options.scrollIntoView({block:"center"});
  });
})();
