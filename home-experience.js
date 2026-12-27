(() => {
  const $ = selector => document.querySelector(selector);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const connection = navigator.connection;
  const still = () => reduced.matches || connection?.saveData || /2g/.test(connection?.effectiveType);

  function clipOptions(video) {
    const { clip, mobileClip, uhdClip } = video.dataset;
    const compact = connection?.saveData || /[23]g/.test(connection?.effectiveType);
    if (!uhdClip) return [mobileClip && (innerWidth <= 600 || compact) ? mobileClip : clip];
    const pixels = video.clientWidth * devicePixelRatio;
    if (compact || (innerWidth <= 600 && pixels <= 1350)) return [mobileClip];
    return pixels > 2100 ? [uhdClip, clip, mobileClip] : [clip, mobileClip];
  }

  // Only the cover loops. Story clips keep their playback controls.
  function setupFilms() {
    for (const video of document.querySelectorAll('video[data-clip]')) {
      const toggle = video.parentElement.querySelector('.film-toggle');
      const title = video.getAttribute('aria-label');
      let visible = false, manual = false, paused = false, failed = false;
      let sources;
      if (toggle) {
        toggle.append($('#film-icons').content.cloneNode(true));
        toggle.hidden = false;
      }
      function update() {
        if (!toggle) return;
        toggle.classList.toggle('playing', !video.paused);
        toggle.title = failed ? 'Reintentar' : video.ended ? 'Volver a ver' : video.paused ? 'Reproducir' : 'Pausar';
        toggle.setAttribute('aria-label', toggle.title + ': ' + title);
      }
      function play() {
        video.muted = true;
        if (!video.src) {
          if (!sources?.length) sources = clipOptions(video);
          failed = false;
          video.src = sources.shift();
        }
        video.play().catch(update);
      }
      function sync() {
        if (failed) return;
        if (!visible || document.hidden || (!manual && still())) video.pause();
        else if (!paused && !video.ended && video.paused) play();
      }
      toggle?.addEventListener('click', () => {
        manual = true;
        paused = !video.paused;
        if (paused) video.pause();
        else play();
      });
      for (const event of ['play', 'pause', 'ended']) video.addEventListener(event, update);
      video.addEventListener('error', () => {
        // A device may report a large display but fail to decode UHD.
        video.removeAttribute('src');
        video.load();
        if (!sources?.length) {
          failed = true;
          update();
        } else if (manual && !paused && !document.hidden && !window.IntersectionObserver) play();
        else sync();
      });
      window.addEventListener('online', () => {
        if (!failed) return;
        failed = false;
        update();
        sync();
      });
      update();
      if (!window.IntersectionObserver) continue;
      new IntersectionObserver(([entry]) => {
        visible = entry.intersectionRatio >= .25;
        sync();
      }, {threshold: .25}).observe(video);
      document.addEventListener('visibilitychange', sync);
      reduced.addEventListener('change', sync);
      connection?.addEventListener('change', sync);
    }
  }

  function rewardsBanner() {
    const banner = $('#rewards');
    const title = $('#home-rewards-title');
    if (!banner || !title || title.children.length < 2) return;
    const slides = [...title.children];
    let current = 0;
    let visible = !window.IntersectionObserver;
    let timer;

    function sync() {
      clearInterval(timer);
      if (visible && !document.hidden && !still()) timer = setInterval(advance, 5000);
    }

    function advance() {
      if (banner.contains(document.activeElement)) return;
      const previous = current;
      current = (current + 1) % slides.length;
      banner.classList.add('is-rotating');
      slides.forEach((slide, index) => {
        slide.classList.toggle('is-active', index === current);
        slide.classList.toggle('is-previous', index === previous);
        slide.setAttribute('aria-hidden', String(index !== current));
      });
    }

    if (window.IntersectionObserver) {
      new IntersectionObserver(([entry]) => {
        visible = entry.intersectionRatio >= .4;
        sync();
      }, {threshold:.4}).observe(banner);
    }
    document.addEventListener('visibilitychange', sync);
    reduced.addEventListener('change', sync);
    connection?.addEventListener('change', sync);
    sync();
  }

  function onScroll() {
    const cart = $('.pocket-bag');
    const cta = $('.roast .roast-actions');
    const header = $('.site-header');
    const lab = $('.home-lab__art');
    let requested = false;
    function update() {
      requested = false;
      const showCart = cta.getBoundingClientRect().bottom < header.getBoundingClientRect().bottom;
      // Measure the stationary link, not the moving phone, to avoid scroll feedback.
      const box = lab?.getBoundingClientRect();
      if (box) {
        const visible = Math.min(innerHeight, box.bottom) - Math.max(0, box.top);
        const active = lab.classList.contains('in-view');
        const animate = !still() && visible > (active ? 0 : Math.min(box.height, innerHeight) * .28);
        lab.classList.toggle('in-view', animate);
        if (animate) {
          const progress = (box.top + box.bottom - innerHeight) / (innerHeight + box.height);
          lab.style.setProperty('--travel', (progress * 9).toFixed(1) + '%');
          lab.style.setProperty('--lean', (progress * 9).toFixed(1) + 'deg');
        }
      }
      cart.hidden = !showCart || cart.dataset.event === 'click_whatsapp';
    }
    function schedule() {
      if (!requested) requestAnimationFrame(update);
      requested = true;
    }
    addEventListener('scroll', schedule, {passive: true});
    addEventListener('resize', schedule);
    reduced.addEventListener('change', schedule);
    connection?.addEventListener('change', schedule);
    update();
  }

  function hours() {
    const day = new Intl.DateTimeFormat('en-US', {weekday: 'short', timeZone: 'America/Mexico_City'}).format(new Date());
    const today = day === 'Sun' ? 2 : day === 'Sat' ? 1 : 0;
    $('.visit-hours summary span').textContent = 'Hoy · ' + document.querySelectorAll('.visit-hours dd')[today].textContent;
  }

  function choices(group, output, change) {
    const buttons = [...group.querySelectorAll('button')];
    group.hidden = false;
    buttons.forEach((button, index) => button.addEventListener('click', () => {
      if (button.getAttribute('aria-pressed') === 'true') return;
      buttons.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
      group.style.setProperty('--choice', index);
      change(button.dataset);
      output.classList.add('refresh');
    }));
    output.addEventListener('animationend', () => output.classList.remove('refresh'));
  }

  // Use the guide’s catalogue. Keep the initial three links if the request fails.
  document.addEventListener('menu-catalog', ({detail}) => {
    const items = new Map(detail.map(item => [item.id, item]));
    const groups = {
      cafe: ['latte', 'americano', 'brewed-coffee'],
      recetas: ['cappuccino-focus', 'latte-calm', 'tonic-flow'],
      alimentos: ['chilaquiles', 'avo-toast', 'waffles-frutos-rojos'],
    };
    if (!Object.values(groups).flat().every(id => items.has(id))) return;
    const list = $('.home-menu__items');
    function display({category}) {
      list.querySelectorAll('a').forEach((link, i) => {
        const item = items.get(groups[category][i]);
        link.href = '/menu/?producto=' + encodeURIComponent(item.id);
        link.dataset.cta = 'home-' + item.id;
        link.querySelector('strong').textContent = item.name;
        link.querySelector('small').textContent = item.description;
        link.querySelector('b').textContent = '$' + item.price;
      });
    }
    display({category: 'cafe'});
    choices($('.home-menu .segmented'), list, display);
  }, {once: true});

  choices($('.home-lab .segmented'), $('.recipe'), ({cups}) => {
    const dose = Number(cups) * 15;
    const [coffee, water] = document.querySelectorAll('.recipe strong');
    coffee.textContent = dose + ' g';
    water.textContent = dose * 16 + ' g';
    $('[data-cta="home-v60"]').hash = 'method=v60&dose=' + dose + '&ratio=16';
  });

  function bagViewer() {
    const open = $('.bag-stack');
    const controls = $('.spin-controls');
    const status = $('#spin-status');
    const dialog = $('#bag-dialog');
    const stage = $('.bag-stage');
    const help = $('#spin-help');
    const sliders = [controls.querySelector('input'), dialog.querySelector('input')];
    let degrees = 0, renderer, loading, frame, fallback = false;
    open.disabled = false;
    controls.hidden = false;

    // The same model, pre-rendered in 10-degree steps, for devices without WebGL 2.
    async function loadFrames() {
      fallback = true;
      const sprite = new Image();
      sprite.src = '/assets/home/giro-200g.webp';
      await sprite.decode();
      const size = sprite.naturalWidth / 6;
      const tile = document.createElement('canvas');
      tile.width = tile.height = size;
      const ctx = tile.getContext('2d');
      return angle => {
        const index = Math.round(angle / 10) % 36;
        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(sprite, (index % 6) * size, Math.floor(index / 6) * size, size, size, 0, 0, size, size);
        return tile;
      };
    }

    function unavailable() {
      open.querySelectorAll('canvas').forEach(c => { c.hidden = true; });
      stage.querySelector('canvas').hidden = true;
      stage.querySelector('img').hidden = false;
      controls.hidden = sliders[1].hidden = true;
      status.textContent = help.textContent = 'Vista frontal de la bolsa.';
    }

    function draw() {
      frame = 0;
      if (!renderer) return;
      const targets = dialog.open ? [stage] : open.children;
      const size = dialog.open ? 864 : 512;
      try {
        const source = renderer(degrees, size);
        for (const target of targets) {
          const canvas = target.querySelector('canvas');
          const ctx = canvas.getContext('2d');
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
          canvas.hidden = false;
        }
        if (dialog.open) {
          stage.querySelector('img').hidden = true;
          sliders[1].hidden = false;
          help.textContent = '';
          stage.style.setProperty('--floor-scale', .36 + .64 * Math.abs(Math.cos(degrees * Math.PI / 180)));
        }
      } catch {
        renderer.dispose?.();
        renderer = null;
        if (!fallback) loadFrames().then(fn => { renderer = fn; draw(); }).catch(unavailable);
        else unavailable();
      }
    }
    function schedule() {
      if (renderer && !frame) frame = requestAnimationFrame(draw);
    }
    function load() {
      if (loading) return;
      loading = import('/nuestro-cafe/giro.js?v=finca-3d')
        .then(module => module.createBag())
        .catch(loadFrames)
        .then(fn => { renderer = fn; schedule(); })
        .catch(unavailable);
    }
    function turn(angle) {
      degrees = Math.round(angle);
      for (const slider of sliders) {
        slider.value = degrees;
        slider.setAttribute('aria-valuetext', degrees + ' grados');
      }
      load();
      schedule();
    }
    for (const slider of sliders) {
      slider.addEventListener('input', () => turn(slider.valueAsNumber));
      slider.addEventListener('focus', load);
      slider.addEventListener('pointerdown', load);
    }
    open.addEventListener('packchange', schedule);
    open.addEventListener('click', () => {
      if (typeof dialog.showModal !== 'function') return;
      dialog.showModal();
      load();
      schedule();
    });
    $('.bag-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
    });
    dialog.addEventListener('close', () => {
      open.focus({preventScroll: true});
      schedule();
    });

    for (const area of [open, stage]) {
      let start, moved = false;
      area.addEventListener('pointerdown', e => {
        if (!e.isPrimary || e.button !== 0) return;
        load();
        start = { x: e.clientX, angle: degrees };
        moved = false;
        area.setPointerCapture(e.pointerId);
      });
      area.addEventListener('pointermove', e => {
        if (!e.isPrimary || !start || !area.hasPointerCapture(e.pointerId)) return;
        const dx = e.clientX - start.x;
        if (!moved && Math.abs(dx) < 5) return;
        moved = true;
        const angle = start.angle + dx * 360 / Math.min(320, area.clientWidth);
        turn((angle % 360 + 360) % 360);
      });
      area.addEventListener('lostpointercapture', () => { start = null; });
      area.addEventListener('click', e => {
        if (moved && e.detail > 0) e.stopImmediatePropagation();
      }, true);
    }
    if (window.IntersectionObserver && !still()) {
      const near = new IntersectionObserver(entries => {
        if (!entries[0].isIntersecting) return;
        near.disconnect();
        load();
      });
      near.observe(open);
    }
  }

  hours();
  setupFilms();
  rewardsBanner();
  onScroll();
  bagViewer();
})();
