(() => {
  const music = document.getElementById("bg-music");
  const button = document.getElementById("toggle-music");
  const icon = document.getElementById("music-icon");

  function syncAudio() {
    button.setAttribute("aria-label", music.paused ? "Reproducir música" : "Pausar música");
    icon.setAttribute("href", "/assets/brand-2027/recorrido.svg#" + (music.paused ? "volume-x" : "volume-2"));
  }
  const play = () => music.play().catch(syncAudio);
  music.addEventListener("playing", syncAudio);
  music.addEventListener("pause", syncAudio);
  button.addEventListener("click", () => music.paused ? play() : music.pause());
  syncAudio();

  const start = document.getElementById("iniciar-musica");
  if (!start) {
    // Only the preceding page in this tab can opt into continuing the music.
    try {
      const resume = sessionStorage.getItem("iniciarMusicaRecorrido") === "true";
      sessionStorage.removeItem("iniciarMusicaRecorrido");
      if (resume) play();
    } catch { /* The play button remains available without storage. */ }
    return;
  }

  function enter() {
    document.getElementById("pantalla-inicial").style.display = "none";
    document.getElementById("contenido-principal").style.display = "block";
    document.getElementById("titulo-recorrido").focus({preventScroll: true});
  }
  document.getElementById("entrar-sin-audio").addEventListener("click", enter);
  start.addEventListener("click", () => {
    enter();
    music.volume = 0;
    play();
    let step = 0;
    const fade = setInterval(() => {
      music.volume = ++step / 20;
      if (step === 10) clearInterval(fade);
    }, 200);
  });
  document.getElementById("ver-recorrido").addEventListener("click", () => {
    try { sessionStorage.setItem("iniciarMusicaRecorrido", String(!music.paused)); }
    catch { /* Continue without audio when storage is unavailable. */ }
  });
})();
