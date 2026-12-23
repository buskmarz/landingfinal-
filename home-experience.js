(() => {
  const $ = selector => document.querySelector(selector);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const connection = navigator.connection;
  const still = () => reduced.matches || connection?.saveData || /2g/.test(connection?.effectiveType);

  // Make each visit to the bar start with a photo, even on browsers blocking video.
  function barFilm() {
    const film = $('[data-hero-rotation]');
    if (!film || !window.IntersectionObserver) return;
    const frames = [...film.children];
    const video = film.querySelector('video');
    let visible = false, timer, run = 0;

    function show(frame) {
      frames.forEach(item => {
        item.classList.toggle('is-current', item === frame);
        item.setAttribute('aria-hidden', String(item !== frame));
      });
    }

    async function play(index, id) {
      if (id !== run) return;
      const frame = frames[index];
      const next = () => play((index + 1) % frames.length, id);
      if (frame === video) {
        video.muted = true;
        if (!video.src) video.src = video.dataset.src;
        let finished = false;
        const advance = () => {
          if (id !== run || finished) return;
          finished = true;
          clearTimeout(timer);
          video.pause();
          next();
        };
        video.onended = advance;
        timer = setTimeout(advance, 4500);
        try {
          await video.play();
          if (id !== run || finished) return;
          clearTimeout(timer);
          show(video);
          timer = setTimeout(advance, 10000);
        } catch { /* Autoplay unavailable. The timer will advance to the photos. */ }
        return;
      }
      frame.loading = 'eager';
      if (!frame.src) frame.src = frame.dataset.src;
      try { await frame.decode(); } catch { /* Keep the last good frame. */ }
      if (id !== run) return;
      if (frame.naturalWidth) show(frame);
      timer = setTimeout(next, 6700);
    }

    function sync() {
      run++;
      clearTimeout(timer);
      video.onended = null;
      video.pause();
      show(frames[0]);
      if (visible && !document.hidden && !still()) play(1, run);
    }
    new IntersectionObserver(([entry]) => {
      visible = entry.intersectionRatio >= .22;
      sync();
    }, {threshold: .22}).observe(film);
    document.addEventListener('visibilitychange', sync);
    reduced.addEventListener('change', sync);
    connection?.addEventListener('change', sync);
  }

  function onScroll() {
    const cart = $('.pocket-bag');
    const cta = $('.roast .roast-actions');
    const header = $('.site-header');
    const pictures = [...document.querySelectorAll('.roast__photo, .home-lab__art img, .story-image img')];
    let requested = false;
    function update() {
      requested = false;
      const showCart = cta.getBoundingClientRect().bottom < header.getBoundingClientRect().bottom;
      const offsets = pictures.map(image => {
        const {top, height} = image.getBoundingClientRect();
        const progress = (innerHeight - 2 * top - height) / (innerHeight + height);
        if (still()) return 0;
        if (Math.abs(progress) > 1) return null;
        return (progress * height * .023).toFixed(1);
      });
      cart.hidden = !showCart || cart.dataset.event === 'click_whatsapp';
      offsets.forEach((offset, i) => {
        if (offset !== null) pictures[i].style.setProperty('--shift', offset + 'px');
      });
    }
    function schedule() {
      if (!requested) requestAnimationFrame(update);
      requested = true;
    }
    addEventListener('scroll', schedule, {passive: true});
    addEventListener('resize', schedule);
    reduced.addEventListener('change', schedule);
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
    const open = $('.spin-open');
    const dialog = $('#bag-dialog');
    if (!dialog.showModal) return;
    const stage = $('.bag-stage');
    const canvas = stage.querySelector('canvas');
    const photo = stage.querySelector('img');
    const slider = dialog.querySelector('input');
    const help = $('#spin-help');
    let model, draw, animation, start;
    open.hidden = false;

    function rotate(value) {
      const angle = Math.round(value);
      slider.value = angle;
      slider.setAttribute('aria-valuetext', angle + ' grados');
      stage.style.setProperty('--floor-scale', .42 + .58 * Math.abs(Math.cos(angle * Math.PI / 180)));
      draw(angle);
    }
    open.addEventListener('click', async () => {
      dialog.showModal();
      try {
        model ??= import('/nuestro-cafe/giro.js').then(module => module.createBag(canvas));
        draw = await model;
        if (!dialog.open) return;
        photo.hidden = true;
        canvas.hidden = slider.hidden = false;
        help.textContent = 'Arrastra la bolsa para girarla.';
        cancelAnimationFrame(animation);
        const began = performance.now();
        function intro(now) {
          const t = still() ? 1 : Math.min(1, (now - began) / 1300);
          rotate(39 * (1 - t) ** 2 * Math.cos(5 * t));
          if (t < 1) animation = requestAnimationFrame(intro);
        }
        intro(began);
      } catch {
        photo.hidden = false;
        canvas.hidden = slider.hidden = true;
        help.textContent = 'Vista frontal de la bolsa.';
        model = null;
      }
    });
    $('.bag-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
    });
    dialog.addEventListener('close', () => cancelAnimationFrame(animation));
    slider.addEventListener('input', () => {
      cancelAnimationFrame(animation);
      rotate(slider.valueAsNumber);
    });
    canvas.addEventListener('pointerdown', event => {
      if (!event.isPrimary) return;
      cancelAnimationFrame(animation);
      canvas.setPointerCapture(event.pointerId);
      start = {x: event.clientX, angle: slider.valueAsNumber};
    });
    canvas.addEventListener('pointermove', event => {
      if (!canvas.hasPointerCapture(event.pointerId) || !event.isPrimary) return;
      const angle = start.angle + (event.clientX - start.x) * 270 / canvas.clientWidth;
      rotate(((angle + 180) % 360 + 360) % 360 - 180);
    });
  }

  hours();
  barFilm();
  onScroll();
  bagViewer();
})();
