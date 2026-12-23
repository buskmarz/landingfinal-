(function () {
  const header = document.querySelector('[data-rewards-header]');
  const nav = document.querySelector('[data-rewards-nav]');
  const toggle = document.querySelector('[data-rewards-nav-toggle]');

  toggle?.addEventListener('click', function () {
    const nextOpen = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(nextOpen));
    toggle.setAttribute('aria-label', nextOpen ? 'Cerrar menú' : 'Abrir menú');
    nav?.classList.toggle('is-open', nextOpen);
  });

  nav?.querySelectorAll('a').forEach(function (link) {
    link.addEventListener('click', function () {
      nav.classList.remove('is-open');
      toggle?.setAttribute('aria-expanded', 'false');
      toggle?.setAttribute('aria-label', 'Abrir menú');
    });
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && nav?.classList.contains("is-open")) {
      toggle.click();
      toggle.focus();
    }
  });
  document.addEventListener("click", event => {
    if (nav?.classList.contains("is-open") && !header.contains(event.target)) toggle.click();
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
