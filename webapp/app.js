(function () {
  const routes = window.QUEST_ROUTES || [window.QUEST_DATA];
  const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;

  const PAGE_TITLES = {
    routes: "Все маршруты",
    quest: "Остановки квеста",
    legend: "Легенда и старт",
    map: "Карта маршрута",
    budget: "Тайминг и бюджет",
    rules: "Правила и фото",
    summary: "Коды, паспорт и отзыв"
  };

  const STORAGE_KEY = "kod_minska_state_v4";

  function makeEmptyProgress() {
    return { activeStopId: 1, visited: {}, solved: {}, checklists: {} };
  }

  let state = {
    currentRouteId: routes[0].id,
    activePage: "routes",
    theme: "dark",
    planB: false,
    peopleCount: 3,
    budgetMode: "free",
    routeProgress: {},
    reviews: []
  };

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && typeof saved === "object") {
      state = { ...state, ...saved };
    }
  } catch (e) {}

  routes.forEach((r) => {
    if (!state.routeProgress[r.id]) {
      state.routeProgress[r.id] = makeEmptyProgress();
    }
  });
  if (!routes.some((r) => r.id === state.currentRouteId)) {
    state.currentRouteId = routes[0].id;
  }

  function getRoute(id = state.currentRouteId) {
    return routes.find((r) => r.id === id) || routes[0];
  }

  function getProg(id = state.currentRouteId) {
    if (!state.routeProgress[id]) state.routeProgress[id] = makeEmptyProgress();
    return state.routeProgress[id];
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {}
  }

  function showToast(msg) {
    const el = document.getElementById("floatingToast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(window.__toastTimer);
    window.__toastTimer = setTimeout(() => el.classList.add("hidden"), 2300);
  }

  function haptic(type = "light") {
    try {
      if (tg && tg.HapticFeedback) {
        if (type === "success") tg.HapticFeedback.notificationOccurred("success");
        else if (type === "error") tg.HapticFeedback.notificationOccurred("error");
        else tg.HapticFeedback.impactOccurred("light");
      }
    } catch (e) {}
  }

  if (tg) {
    tg.ready();
    tg.expand();
  }

  // Theme Switcher
  let mapInstance = null;
  let routeLayerGroup = null;
  let tileLayer = null;

  function applyMapTiles() {
    if (!mapInstance || typeof window.L === "undefined") return;
    if (tileLayer) return;
    tileLayer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors"
    }).addTo(mapInstance);
  }

  function syncThemeUI() {
    const isLight = state.theme === "light";
    document.body.classList.toggle("theme-light", isLight);
    document.getElementById("themeToggle").textContent = isLight ? "☀️" : "🌙";
    document.getElementById("drawerThemeText").textContent = isLight ? "🌙 Тёмная тема" : "☀️ Светлая тема";
    document.getElementById("drawerThemeBadge").textContent = isLight ? "СВЕТЛАЯ" : "ТЁМНАЯ";

    if (tg) {
      try {
        const bg = isLight ? "#eef2f6" : "#070b14";
        tg.setHeaderColor(bg);
        tg.setBackgroundColor(bg);
      } catch (e) {}
    }
    applyMapTiles();
  }

  function toggleTheme() {
    state.theme = state.theme === "dark" ? "light" : "dark";
    saveState();
    haptic("light");
    syncThemeUI();
    showToast(state.theme === "dark" ? "Включена тёмная тема" : "Включена светлая тема");
  }

  document.getElementById("themeToggle").addEventListener("click", toggleTheme);
  document.getElementById("drawerThemeBtn").addEventListener("click", toggleTheme);

  // Mobile Drawer
  const drawer = document.getElementById("drawer");
  const drawerBackdrop = document.getElementById("drawerBackdrop");

  function openDrawer() {
    drawer.classList.add("open");
    drawer.setAttribute("aria-hidden", "false");
    drawerBackdrop.classList.remove("hidden");
  }

  function closeDrawer() {
    drawer.classList.remove("open");
    drawer.setAttribute("aria-hidden", "true");
    drawerBackdrop.classList.add("hidden");
  }

  document.getElementById("openDrawerBtn").addEventListener("click", openDrawer);
  document.getElementById("closeDrawerBtn").addEventListener("click", closeDrawer);
  drawerBackdrop.addEventListener("click", closeDrawer);

  // Audio Guide
  let currentSpeakingStopId = null;
  function stopAudio() {
    if ("speechSynthesis" in window && window.speechSynthesis.speaking) {
      window.speechSynthesis.cancel();
    }
    currentSpeakingStopId = null;
  }

  function playChime() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(523.25, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(659.25, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.36);
    } catch (e) {}
  }

  function toggleAudio(stop) {
    if (!("speechSynthesis" in window)) {
      showToast("Текст аудиогида открыт прямо в карточке");
      return;
    }
    if (currentSpeakingStopId === stop.id && window.speechSynthesis.speaking) {
      stopAudio();
      renderActiveStop();
      if (activeModalStopId) renderStopModalContent(activeModalStopId);
      return;
    }
    stopAudio();
    playChime();
    const utter = new SpeechSynthesisUtterance(stop.audioScript);
    utter.lang = "ru-RU";
    utter.rate = 0.98;
    const ruVoice = window.speechSynthesis.getVoices().find((v) => v.lang && v.lang.toLowerCase().startsWith("ru"));
    if (ruVoice) utter.voice = ruVoice;
    utter.onend = () => {
      currentSpeakingStopId = null;
      renderActiveStop();
      if (activeModalStopId) renderStopModalContent(activeModalStopId);
    };
    utter.onerror = () => {
      currentSpeakingStopId = null;
      renderActiveStop();
      if (activeModalStopId) renderStopModalContent(activeModalStopId);
    };
    currentSpeakingStopId = stop.id;
    window.speechSynthesis.speak(utter);
    renderActiveStop();
    if (activeModalStopId) renderStopModalContent(activeModalStopId);
  }

  // Stop Info Modal Popup
  const stopModal = document.getElementById("stopModal");
  const stopModalBackdrop = document.getElementById("stopModalBackdrop");
  let activeModalStopId = null;

  function closeStopModal() {
    stopModal.classList.add("hidden");
    stopModal.setAttribute("aria-hidden", "true");
    stopModalBackdrop.classList.add("hidden");
    activeModalStopId = null;
  }

  function renderStopModalContent(stopId) {
    const route = getRoute();
    const prog = getProg();
    const stop = route.stops.find((s) => s.id === stopId);
    if (!stop) return;
    const isVisited = !!prog.visited[stop.id];
    const isSpeaking = currentSpeakingStopId === stop.id;
    const gmaps = `https://www.google.com/maps/search/?api=1&query=${stop.lat},${stop.lon}`;
    const ymaps = `https://yandex.by/maps/?pt=${stop.lon},${stop.lat}&z=16&l=map`;

    document.getElementById("stopModalContent").innerHTML = `
      <div class="hero-media">
        <img src="${stop.photo}" alt="${stop.name}" />
        <div class="hero-overlay">
          <div class="hero-top-badges" style="padding-right:42px;">
            <span class="chip chip-emerald">${stop.code}</span>
            <span class="photo-src">${stop.photoCredit}</span>
          </div>
          <div class="hero-title-block">
            <h2>${stop.name}</h2>
            <div class="hero-address">${stop.address}</div>
          </div>
        </div>
      </div>

      <div style="padding:16px;display:flex;flex-direction:column;gap:11px;">
        <div class="meta-strip">
          <span class="meta-pill">⏱ ${stop.durationMinutes} мин ${stop.walkMinutes > 0 ? `(путь ${stop.walkMinutes} мин)` : "(Старт)"}</span>
          <span class="meta-pill">💳 ${state.budgetMode === "free" ? stop.costFree : stop.costPaid}</span>
          <span class="meta-pill">♿ ${stop.accessibility}</span>
        </div>

        ${state.planB ? `<div class="planb-card"><strong>🌧 ${stop.planB.title}</strong>${stop.planB.desc}</div>` : ""}

        <div class="audio-bar">
          <div class="audio-top">
            <button type="button" class="play-btn ${isSpeaking ? "playing" : ""}" id="modalAudioBtn">
              ${isSpeaking ? "⏹ Остановить" : "▶ Аудиоистория"}
            </button>
            <div class="eq-bars ${isSpeaking ? "active" : ""}">
              <span></span><span></span><span></span><span></span>
            </div>
          </div>
          <div class="audio-text">${stop.audioScript}</div>
        </div>

        <div class="story-block">
          <span class="story-label fact">📚 Проверенный факт</span>
          <p>${stop.fact}</p>
        </div>

        <div class="story-block">
          <span class="story-label legend">✨ Легенда квеста (вымысел)</span>
          <p>${stop.legend}</p>
        </div>

        <div class="btn-row">
          <a class="btn btn-ghost btn-sm" href="${ymaps}" target="_blank" rel="noopener">📍 Яндекс.Карты</a>
          <a class="btn btn-ghost btn-sm" href="${gmaps}" target="_blank" rel="noopener">📍 Google Maps</a>
          <button type="button" class="btn btn-ghost btn-sm" id="modalVisitBtn">${isVisited ? "✓ Отмечено" : "Отметить посещение"}</button>
        </div>

        <div class="btn-row" style="margin-top:4px;">
          <button type="button" class="btn btn-primary" style="flex:1;" id="modalGoQuestBtn">Открыть задание этой точки →</button>
        </div>
      </div>
    `;

    document.getElementById("modalAudioBtn").addEventListener("click", () => toggleAudio(stop));
    document.getElementById("modalVisitBtn").addEventListener("click", () => {
      prog.visited[stop.id] = !prog.visited[stop.id];
      if (!prog.visited[stop.id]) delete prog.visited[stop.id];
      saveState();
      haptic("success");
      renderStepper();
      renderTimeline();
      renderActiveStop();
      renderStopModalContent(stop.id);
    });
    document.getElementById("modalGoQuestBtn").addEventListener("click", () => {
      closeStopModal();
      window.__openStop(stop.id);
    });
  }

  function openStopModal(stopId) {
    activeModalStopId = stopId;
    renderStopModalContent(stopId);
    stopModal.classList.remove("hidden");
    stopModal.setAttribute("aria-hidden", "false");
    stopModalBackdrop.classList.remove("hidden");
    haptic("light");
  }

  document.getElementById("closeStopModalBtn").addEventListener("click", closeStopModal);
  stopModalBackdrop.addEventListener("click", closeStopModal);

  // Page Switching
  function switchPage(pageName) {
    state.activePage = pageName;
    saveState();
    document.querySelectorAll(".page-view").forEach((p) => p.classList.remove("active"));
    const targetPage = document.getElementById(`page-${pageName}`);
    if (targetPage) targetPage.classList.add("active");

    document.querySelectorAll(".drawer-item").forEach((b) => {
      b.classList.toggle("active", b.dataset.page === pageName);
    });
    document.getElementById("pageTitle").textContent = PAGE_TITLES[pageName] || "Код Минска";
    closeDrawer();
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (pageName === "routes") renderRoutesCatalog();
    if (pageName === "map" && mapInstance) {
      setTimeout(() => {
        mapInstance.invalidateSize();
        renderMapRoute();
      }, 160);
    }
    if (pageName === "summary") renderSummary();
    if (pageName === "budget") renderCalculator();
  }

  document.querySelectorAll(".drawer-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      haptic("light");
      switchPage(btn.dataset.page);
    });
  });

  document.getElementById("headerRoutesBtn").addEventListener("click", () => {
    haptic("light");
    switchPage("routes");
  });

  document.getElementById("startQuestBtn").addEventListener("click", () => {
    getProg().activeStopId = 1;
    saveState();
    renderStepper();
    renderActiveStop();
    switchPage("quest");
  });
  document.getElementById("openMapFromLegendBtn").addEventListener("click", () => switchPage("map"));

  // Keyboard shortcuts for Desktop PC
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeDrawer();
      closeStopModal();
      return;
    }
    const tag = (document.activeElement && document.activeElement.tagName) || "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
    if (state.activePage === "quest" && !activeModalStopId) {
      const route = getRoute();
      const prog = getProg();
      if (e.key === "ArrowLeft" && prog.activeStopId > 1) {
        window.__openStop(prog.activeStopId - 1);
      } else if (e.key === "ArrowRight" && prog.activeStopId < route.stops.length) {
        window.__openStop(prog.activeStopId + 1);
      }
    }
  });

  // Route Switching
  function selectRoute(routeId, targetPage = "quest") {
    if (!routes.some((r) => r.id === routeId)) return;
    stopAudio();
    state.currentRouteId = routeId;
    saveState();
    haptic("light");
    syncSidebarRoutes();
    syncRouteStaticBlocks();
    syncWeatherUI();
    updateProgress();
    renderMapRoute();
    renderTimeline();
    renderStepper();
    renderActiveStop();
    renderCalculator();
    renderSummary();
    renderRoutesCatalog();
    if (targetPage) switchPage(targetPage);
    showToast(`Выбран маршрут: ${getRoute().shortTitle}`);
  }

  function syncSidebarRoutes() {
    const box = document.getElementById("sidebarRoutePills");
    box.innerHTML = routes
      .map((r, idx) => {
        const active = r.id === state.currentRouteId;
        return `<button type="button" class="drb-pill ${active ? "active" : ""}" data-rid="${r.id}" title="${r.title}">№${idx + 1}</button>`;
      })
      .join("");
    box.querySelectorAll(".drb-pill").forEach((b) => {
      b.addEventListener("click", () => selectRoute(b.dataset.rid, state.activePage === "routes" ? "quest" : state.activePage));
    });
  }

  function syncRouteStaticBlocks() {
    const route = getRoute();
    document.getElementById("legendTitle").textContent = route.title;
    document.getElementById("legendSubtitle").textContent = route.subtitle;
    document.getElementById("legendText").textContent = route.legendIntro;
    document.getElementById("factDisclaimer").textContent = route.factDisclaimer;
    document.getElementById("safetyList").innerHTML = route.safetyRules.map((r) => `<li>${r}</li>`).join("");
    document.getElementById("creditsList").innerHTML = route.stops
      .map((s) => `<li><strong>${s.name}:</strong> ${s.photoCredit}</li>`)
      .join("");
    document.getElementById("drawerRouteName").textContent = route.shortTitle;
    document.getElementById("vaultTitle").textContent = `Сейф кодов: ${route.shortTitle}`;
  }

  // Routes Catalog Page
  function renderRoutesCatalog() {
    const totalTasks = routes.reduce((acc, r) => acc + r.stops.filter((s) => s.task).length, 0);
    const totalSolved = routes.reduce((acc, r) => acc + Object.keys(getProg(r.id).solved).length, 0);
    document.getElementById("routesTotalSolved").textContent = `${totalSolved} / ${totalTasks} ключей`;

    const grid = document.getElementById("routesGrid");
    grid.innerHTML = routes
      .map((r, idx) => {
        const prog = getProg(r.id);
        const solvedCount = Object.keys(prog.solved).length;
        const maxKeys = r.stops.filter((s) => s.task).length;
        const isActive = r.id === state.currentRouteId;
        return `
          <article class="glass-card route-card ${isActive ? "active-route" : ""}">
            <div class="route-cover">
              <img src="${r.coverPhoto}" alt="${r.title}" />
              <div class="route-cover-overlay">
                <div class="route-cover-top">
                  <span class="chip chip-emerald">Маршрут ${idx + 1}</span>
                  <span class="mono-badge">${solvedCount}/${maxKeys} ключей</span>
                </div>
                <h3>${r.title}</h3>
              </div>
            </div>
            <div class="route-card-body">
              <div class="route-card-meta">
                <span class="meta-pill">📍 ${r.badge}</span>
                <span class="meta-pill">⏱ ${r.duration}</span>
                <span class="meta-pill">💳 от 0 BYN</span>
              </div>
              <p class="route-card-desc">${r.legendIntro.slice(0, 155)}...</p>
              <div class="btn-row">
                <button type="button" class="btn btn-primary" style="flex:1;" data-select-route="${r.id}">
                  ${solvedCount > 0 ? "Продолжить квест →" : "Начать маршрут →"}
                </button>
                <button type="button" class="btn btn-ghost btn-sm" data-map-route="${r.id}" title="Посмотреть на карте">🗺</button>
              </div>
            </div>
          </article>
        `;
      })
      .join("");

    grid.querySelectorAll("[data-select-route]").forEach((btn) => {
      btn.addEventListener("click", () => selectRoute(btn.dataset.selectRoute, "quest"));
    });
    grid.querySelectorAll("[data-map-route]").forEach((btn) => {
      btn.addEventListener("click", () => selectRoute(btn.dataset.mapRoute, "map"));
    });
  }

  // Weather Plan B
  const weatherBtn = document.getElementById("weatherToggle");
  function syncWeatherUI() {
    const route = getRoute();
    weatherBtn.classList.toggle("active", state.planB);
    document.getElementById("wtLabel").textContent = state.planB ? "🌧 План Б" : "☀️ Ясно";
    document.getElementById("drawerWeatherState").textContent = state.planB ? "ВКЛ" : "ВЫКЛ";
    const mapChip = document.getElementById("mapModeChip");
    if (mapChip) {
      mapChip.className = state.planB ? "chip chip-blue" : "chip chip-emerald";
      mapChip.textContent = state.planB ? "Крытый режим" : "Пешком";
    }
    document.getElementById("totalTimeBadge").textContent = state.planB
      ? route.mapSummaryPlanB
      : route.mapSummaryWalk;
  }

  function toggleWeather() {
    state.planB = !state.planB;
    saveState();
    haptic("light");
    syncWeatherUI();
    renderTimeline();
    renderActiveStop();
    showToast(state.planB ? "Включён План Б (плохая погода)" : "Обычный прогулочный режим");
  }

  weatherBtn.addEventListener("click", toggleWeather);
  document.getElementById("drawerWeatherBtn").addEventListener("click", toggleWeather);

  // Progress bar
  function updateProgress() {
    const route = getRoute();
    const prog = getProg();
    const maxKeys = route.stops.filter((s) => s.task).length || 5;
    const solvedCount = Object.keys(prog.solved).length;
    const pct = Math.round((solvedCount / maxKeys) * 100);

    const totalTasks = routes.reduce((acc, r) => acc + r.stops.filter((s) => s.task).length, 0);
    const totalSolved = routes.reduce((acc, r) => acc + Object.keys(getProg(r.id).solved).length, 0);

    document.getElementById("progressLabel").textContent = `${solvedCount}/${maxKeys} ключей`;
    document.getElementById("drawerProgressLabel").textContent = `${solvedCount}/${maxKeys}`;
    document.getElementById("pageSubtag").textContent = `${route.shortTitle} • ${solvedCount}/${maxKeys} ключей`;
    document.getElementById("scoreLabel").textContent = `${Math.round((solvedCount / maxKeys) * 100)} / 100`;
    document.getElementById("progressFill").style.width = `${pct}%`;
    document.getElementById("drawerProgressFill").style.width = `${pct}%`;
    document.getElementById("totalKeysBadge").textContent = `Всего по городу: ${totalSolved}/${totalTasks} ключей`;
  }

  // Map
  function initMap() {
    const mapEl = document.getElementById("leafletMap");
    if (typeof window.L === "undefined") {
      mapEl.classList.add("hidden");
      const fb = document.getElementById("mapFallback");
      fb.classList.remove("hidden");
      fb.innerHTML = `<p class="muted">Карта загружается при наличии интернета.</p>`;
      return;
    }

    const route = getRoute();
    mapInstance = L.map("leafletMap", { zoomControl: true }).setView(route.mapCenter || [53.902, 27.56], 13);
    applyMapTiles();
    routeLayerGroup = L.layerGroup().addTo(mapInstance);
    renderMapRoute();
  }

  function renderMapRoute() {
    if (!mapInstance || !routeLayerGroup || typeof window.L === "undefined") return;
    const route = getRoute();
    routeLayerGroup.clearLayers();
    const coords = route.stops.map((s) => [s.lat, s.lon]);
    L.polyline(coords, { color: "#10b981", weight: 4, dashArray: "6 6", opacity: 0.9 }).addTo(routeLayerGroup);

    route.stops.forEach((s) => {
      const icon = L.divIcon({
        className: "custom-div-icon",
        html: `<div class="custom-pin">${s.id}</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      });
      const marker = L.marker([s.lat, s.lon], { icon }).addTo(routeLayerGroup);
      marker.on("click", () => openStopModal(s.id));
    });

    mapInstance.fitBounds(coords, { padding: [28, 28] });
  }

  window.__openStop = function (stopId) {
    getProg().activeStopId = stopId;
    saveState();
    switchPage("quest");
    renderStepper();
    renderActiveStop();
  };

  // Stop Stepper Rail
  function renderStepper() {
    const route = getRoute();
    const prog = getProg();
    const rail = document.getElementById("stopStepper");
    rail.innerHTML = route.stops
      .map((s) => {
        const active = s.id === prog.activeStopId;
        const solved = s.task ? !!prog.solved[s.task.id] : !!prog.visited[s.id];
        const shortName = s.name.split(" ")[0].replace(",", "");
        return `<button type="button" class="rail-pill ${active ? "active" : ""} ${solved ? "solved" : ""}" data-id="${s.id}">
          <span class="rail-num">${solved ? "✓" : s.id}</span>
          <span class="rail-name">${s.id === route.stops.length ? "Финиш" : shortName}</span>
        </button>`;
      })
      .join("");

    rail.querySelectorAll(".rail-pill").forEach((b) => {
      b.addEventListener("click", () => {
        prog.activeStopId = Number(b.dataset.id);
        saveState();
        haptic("light");
        renderStepper();
        renderActiveStop();
      });
    });

    const activeEl = rail.querySelector(".rail-pill.active");
    if (activeEl) activeEl.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }

  // Active Stop Card
  function renderActiveStop() {
    const route = getRoute();
    const prog = getProg();
    const stop = route.stops.find((s) => s.id === prog.activeStopId) || route.stops[0];
    const isVisited = !!prog.visited[stop.id];
    const isSpeaking = currentSpeakingStopId === stop.id;
    const gmaps = `https://www.google.com/maps/search/?api=1&query=${stop.lat},${stop.lon}`;
    const ymaps = `https://yandex.by/maps/?pt=${stop.lon},${stop.lat}&z=16&l=map`;

    let taskHtml = "";
    if (stop.task) {
      const t = stop.task;
      const isSolved = !!prog.solved[t.id];

      if (t.type === "choice") {
        const opts = t.options
          .map((opt, idx) => `<button type="button" class="opt-btn ${isSolved && idx === t.correctIndex ? "correct" : ""}" data-idx="${idx}">${opt}</button>`)
          .join("");
        taskHtml = `
          <div class="task-box">
            <div class="task-head">
              <h3>${t.title}</h3>
              <button type="button" class="hint-toggle" id="hintBtn">💡 Подсказка</button>
            </div>
            <p class="task-prompt">${t.prompt}</p>
            <div class="opt-list" id="optList">${opts}</div>
            <div class="hint-box hidden" id="hintBox">${t.hint}</div>
            ${isSolved ? `<div class="success-box">🔓 ${t.rewardCode} — ${t.successNote}</div>` : `<div class="error-box hidden" id="wrongBox">Не совсем так — попробуйте другой вариант или откройте подсказку.</div>`}
          </div>`;
      } else if (t.type === "checklist") {
        const checkedArr = prog.checklists[t.id] || [];
        const itemsHtml = t.items
          .map((txt, idx) => `<label class="check-item"><input type="checkbox" data-cidx="${idx}" ${checkedArr.includes(idx) ? "checked" : ""} /><span>${txt}</span></label>`)
          .join("");
        taskHtml = `
          <div class="task-box">
            <div class="task-head">
              <h3>${t.title}</h3>
              <button type="button" class="hint-toggle" id="hintBtn">💡 Подсказка</button>
            </div>
            <p class="task-prompt">${t.prompt}</p>
            <div id="chkList">${itemsHtml}</div>
            <div class="hint-box hidden" id="hintBox">${t.hint}</div>
            ${isSolved ? `<div class="success-box">🔓 ${t.rewardCode} — ${t.successNote}</div>` : ""}
          </div>`;
      } else if (t.type === "input") {
        taskHtml = `
          <div class="task-box">
            <div class="task-head">
              <h3>${t.title}</h3>
              <button type="button" class="hint-toggle" id="hintBtn">💡 Подсказка</button>
            </div>
            <p class="task-prompt">${t.prompt}</p>
            <div class="input-row">
              <input type="text" id="taskInput" placeholder="${t.placeholder}" value="${isSolved ? t.expected[0] : ""}" ${isSolved ? "disabled" : ""} />
              <button type="button" class="btn btn-primary" id="checkInputBtn" ${isSolved ? "disabled" : ""}>OK</button>
            </div>
            <div class="hint-box hidden" id="hintBox">${t.hint}</div>
            ${isSolved ? `<div class="success-box">🔓 ${t.rewardCode} — ${t.successNote}</div>` : `<div class="error-box hidden" id="wrongBox">Не совпало — проверьте точную дату в блоке «Проверенный факт».</div>`}
          </div>`;
      }
    } else {
      taskHtml = `
        <div class="task-box">
          <div class="task-head"><h3>🏁 Финал «${route.shortTitle}»</h3></div>
          <p class="task-prompt">Вы дошли до финальной точки! Откройте вкладку «Коды, паспорт и отзыв», чтобы увидеть собранный шифр и оставить отзыв.</p>
          <button type="button" class="btn btn-primary" id="goSummaryBtn">Перейти к кодам и отзыву →</button>
        </div>`;
    }

    const wrap = document.getElementById("activeStopContainer");
    wrap.innerHTML = `
      <article class="glass-card stop-hero-card">
        <div class="hero-media">
          <img src="${stop.photo}" alt="${stop.name}" />
          <div class="hero-overlay">
            <div class="hero-top-badges">
              <span class="chip chip-emerald">${stop.code}</span>
              <span class="photo-src">${stop.photoCredit}</span>
            </div>
            <div class="hero-title-block">
              <h2>${stop.name}</h2>
              <div class="hero-address">${stop.address}</div>
            </div>
          </div>
        </div>

        <div class="stop-body">
          <div class="stop-col">
            <div class="meta-strip">
              <span class="meta-pill">⏱ ${stop.durationMinutes} мин ${stop.walkMinutes > 0 ? `(путь ${stop.walkMinutes} мин)` : "(Старт)"}</span>
              <span class="meta-pill">💳 ${state.budgetMode === "free" ? stop.costFree : stop.costPaid}</span>
              <span class="meta-pill">♿ ${stop.accessibility}</span>
            </div>

            ${state.planB ? `<div class="planb-card"><strong>🌧 ${stop.planB.title}</strong>${stop.planB.desc}</div>` : ""}

            <div class="story-block">
              <span class="story-label fact">📚 Проверенный факт</span>
              <p>${stop.fact}</p>
            </div>

            <div class="story-block">
              <span class="story-label legend">✨ Легенда квеста (вымысел)</span>
              <p>${stop.legend}</p>
            </div>
          </div>

          <div class="stop-col">
            <div class="audio-bar">
              <div class="audio-top">
                <button type="button" class="play-btn ${isSpeaking ? "playing" : ""}" id="audioToggleBtn">
                  ${isSpeaking ? "⏹ Остановить" : "▶ Аудиоистория"}
                </button>
                <div class="eq-bars ${isSpeaking ? "active" : ""}">
                  <span></span><span></span><span></span><span></span>
                </div>
              </div>
              <div class="audio-text">${stop.audioScript}</div>
            </div>

            ${taskHtml}

            <div class="btn-row">
              <a class="btn btn-ghost btn-sm" href="${ymaps}" target="_blank" rel="noopener">📍 Яндекс.Карты</a>
              <a class="btn btn-ghost btn-sm" href="${gmaps}" target="_blank" rel="noopener">📍 Google Maps</a>
              <button type="button" class="btn btn-ghost btn-sm" id="visitBtn">${isVisited ? "✓ Отмечено" : "Отметить посещение"}</button>
            </div>

            <div class="stop-nav-footer">
              <button type="button" class="btn btn-ghost" id="prevStopBtn" ${stop.id === 1 ? "disabled" : ""}>← Назад</button>
              <button type="button" class="btn btn-primary" id="nextStopBtn" ${stop.id === route.stops.length ? "disabled" : ""}>Дальше →</button>
            </div>
          </div>
        </div>
      </article>
    `;

    document.getElementById("audioToggleBtn").addEventListener("click", () => toggleAudio(stop));
    document.getElementById("visitBtn").addEventListener("click", () => {
      prog.visited[stop.id] = !prog.visited[stop.id];
      if (!prog.visited[stop.id]) delete prog.visited[stop.id];
      saveState();
      haptic("success");
      renderStepper();
      renderTimeline();
      renderActiveStop();
    });

    const prevBtn = document.getElementById("prevStopBtn");
    const nextBtn = document.getElementById("nextStopBtn");
    if (prevBtn) prevBtn.addEventListener("click", () => window.__openStop(stop.id - 1));
    if (nextBtn) nextBtn.addEventListener("click", () => window.__openStop(stop.id + 1));

    const hintBtn = document.getElementById("hintBtn");
    if (hintBtn) {
      hintBtn.addEventListener("click", () => document.getElementById("hintBox").classList.toggle("hidden"));
    }

    const goSum = document.getElementById("goSummaryBtn");
    if (goSum) {
      goSum.addEventListener("click", () => {
        prog.visited[stop.id] = true;
        saveState();
        switchPage("summary");
      });
    }

    if (stop.task) {
      const t = stop.task;
      if (t.type === "choice") {
        wrap.querySelectorAll("#optList .opt-btn").forEach((btn) => {
          btn.addEventListener("click", () => {
            if (Number(btn.dataset.idx) === t.correctIndex) {
              prog.solved[t.id] = true;
              prog.visited[stop.id] = true;
              saveState();
              haptic("success");
              playChime();
              updateProgress();
              renderStepper();
              renderTimeline();
              renderActiveStop();
              showToast(`Открыт ${t.rewardCode}!`);
            } else {
              btn.classList.add("wrong");
              haptic("error");
              const wb = document.getElementById("wrongBox");
              if (wb) wb.classList.remove("hidden");
            }
          });
        });
      } else if (t.type === "checklist") {
        wrap.querySelectorAll("#chkList input[type=checkbox]").forEach((cb) => {
          cb.addEventListener("change", () => {
            const arr = new Set(prog.checklists[t.id] || []);
            const cidx = Number(cb.dataset.cidx);
            if (cb.checked) arr.add(cidx);
            else arr.delete(cidx);
            prog.checklists[t.id] = Array.from(arr);
            if (arr.size === t.items.length) {
              prog.solved[t.id] = true;
              prog.visited[stop.id] = true;
              haptic("success");
              playChime();
              showToast(`Открыт ${t.rewardCode}!`);
            }
            saveState();
            updateProgress();
            renderStepper();
            renderTimeline();
            renderActiveStop();
          });
        });
      } else if (t.type === "input") {
        const submitInput = () => {
          const val = (document.getElementById("taskInput").value || "").trim().toLowerCase();
          if (t.expected.includes(val)) {
            prog.solved[t.id] = true;
            prog.visited[stop.id] = true;
            saveState();
            haptic("success");
            playChime();
            updateProgress();
            renderStepper();
            renderTimeline();
            renderActiveStop();
            showToast(`Открыт ${t.rewardCode}!`);
          } else {
            haptic("error");
            const wb = document.getElementById("wrongBox");
            if (wb) wb.classList.remove("hidden");
          }
        };
        const chkBtn = document.getElementById("checkInputBtn");
        const inpEl = document.getElementById("taskInput");
        if (chkBtn) chkBtn.addEventListener("click", submitInput);
        if (inpEl) {
          inpEl.addEventListener("keydown", (ev) => {
            if (ev.key === "Enter") {
              ev.preventDefault();
              submitInput();
            }
          });
        }
      }
    }
  }

  // Timeline
  function renderTimeline() {
    const route = getRoute();
    const prog = getProg();
    const container = document.getElementById("routeTimeline");
    container.innerHTML = route.stops
      .map((s) => {
        const isVis = !!prog.visited[s.id];
        return `
          <div class="tl-item" data-stop="${s.id}">
            <div class="tl-num ${isVis ? "visited" : ""}">${isVis ? "✓" : s.id}</div>
            <div class="tl-body">
              <div class="tl-title">${s.name}</div>
              <div class="tl-meta">${s.address} • ${s.durationMinutes} мин</div>
              ${state.planB ? `<div class="tl-planb">🌧 ${s.planB.title}</div>` : ""}
            </div>
            <span style="color:var(--muted);font-size:16px;">›</span>
          </div>`;
      })
      .join("");

    container.querySelectorAll(".tl-item").forEach((el) => {
      el.addEventListener("click", () => openStopModal(Number(el.dataset.stop)));
    });
  }

  // Budget Calculator
  const peopleRange = document.getElementById("peopleCount");
  peopleRange.value = state.peopleCount;
  peopleRange.addEventListener("input", () => {
    state.peopleCount = Number(peopleRange.value);
    saveState();
    renderCalculator();
  });

  document.querySelectorAll("#budgetModeGroup .mode-pill").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.bmode === state.budgetMode);
    btn.addEventListener("click", () => {
      state.budgetMode = btn.dataset.bmode;
      saveState();
      document.querySelectorAll("#budgetModeGroup .mode-pill").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      renderCalculator();
      renderActiveStop();
    });
  });

  function renderCalculator() {
    const route = getRoute();
    const bm = route.budgetModes;
    document.getElementById("bmodeFreeBtn").textContent = bm.free.label;
    document.getElementById("bmodeStudentBtn").textContent = bm.student.label;
    document.getElementById("bmodeFullBtn").textContent = bm.full.label;

    const n = state.peopleCount;
    document.getElementById("peopleVal").textContent = n;
    const modeData = bm[state.budgetMode] || bm.free;
    const perPerson = modeData.perPerson;

    document.getElementById("budgetTotalChip").textContent = `${perPerson * n} BYN на ${n} чел.`;
    document.getElementById("calcSummary").innerHTML = `<strong>${perPerson} BYN</strong> на 1 чел. • ${modeData.details}`;
    document.getElementById("budgetDurationNote").textContent = `Общая длительность маршрута: ~${route.duration}`;

    document.getElementById("scheduleList").innerHTML = route.schedule
      .map(([t, label]) => `<div class="schedule-item"><strong>${t}</strong><span>${label}</span></div>`)
      .join("");
  }

  // Summary & Feedback
  function renderSummary() {
    const route = getRoute();
    const prog = getProg();
    const taskStops = route.stops.filter((s) => s.task);
    document.getElementById("codesGrid").innerHTML = taskStops
      .map((s) => {
        const unlocked = !!prog.solved[s.task.id];
        return `<div class="code-tile ${unlocked ? "unlocked" : ""}">
          ${unlocked ? `🔓 ${s.task.rewardCode}` : `🔒 Точка ${s.id}`}
        </div>`;
      })
      .join("");

    const p = route.passport;
    document.getElementById("passportList").innerHTML = `
      <div class="passport-item"><strong>Для кого:</strong>${p.forWhom}</div>
      <div class="passport-item"><strong>Потребность:</strong>${p.need}</div>
      <div class="passport-item"><strong>Проверка идеи:</strong>${p.howChecked}</div>
      <div class="passport-item"><strong>Кто поддержит:</strong>${p.whoUses}</div>
      <div class="passport-item"><strong>Ресурсы:</strong>${p.resources}</div>
    `;
    renderReviews();
  }

  function renderReviews() {
    document.getElementById("revCount").textContent = state.reviews.length;
    const list = document.getElementById("savedReviewsList");
    if (state.reviews.length === 0) {
      list.innerHTML = `<p class="muted">Пока нет отзывов. Добавьте минимум 3 реальных отзыва студентов для отчёта.</p>`;
      return;
    }
    list.innerHTML = state.reviews
      .map(
        (r) => `<div class="rev-card">
        <strong>${r.name}</strong> • ★ ${r.rating}/5 <span class="muted">(${r.date}${r.routeTitle ? ` • ${r.routeTitle}` : ""})</span><br/>
        <span>${r.liked}</span>
        ${r.improve ? `<div class="muted" style="margin-top:3px;">Доработать: ${r.improve}</div>` : ""}
      </div>`
      )
      .join("");
  }

  document.getElementById("feedbackForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const route = getRoute();
    const prog = getProg();
    const rev = {
      name: document.getElementById("fbName").value.trim(),
      rating: document.getElementById("fbRating").value,
      liked: document.getElementById("fbLiked").value.trim(),
      improve: document.getElementById("fbImprove").value.trim(),
      routeId: route.id,
      routeTitle: route.shortTitle,
      date: new Date().toLocaleDateString("ru-RU")
    };
    state.reviews.unshift(rev);
    saveState();
    renderReviews();
    haptic("success");

    const status = document.getElementById("fbStatus");
    status.classList.remove("hidden");
    if (tg && typeof tg.sendData === "function" && tg.initDataUnsafe && Object.keys(tg.initDataUnsafe).length > 0) {
      try {
        tg.sendData(JSON.stringify({ type: "quest_feedback", ...rev, solved: Object.keys(prog.solved).length }));
        status.textContent = "✅ Отзыв сохранён и отправлен в Telegram-бота!";
      } catch (err) {
        status.textContent = "✅ Отзыв сохранён в приложении!";
      }
    } else {
      status.textContent = "✅ Отзыв сохранён! Нажмите «Скопировать», чтобы вставить в отчёт.";
    }
    e.target.reset();
  });

  document.getElementById("fbCopyBtn").addEventListener("click", async () => {
    const route = getRoute();
    const rev = state.reviews[0] || {
      name: document.getElementById("fbName").value.trim() || "Студент",
      rating: document.getElementById("fbRating").value,
      liked: document.getElementById("fbLiked").value.trim() || "—",
      improve: document.getElementById("fbImprove").value.trim() || "—",
      routeTitle: route.shortTitle
    };
    const txt = `Отзыв о квесте «${rev.routeTitle || route.shortTitle}»\nУчастник: ${rev.name}\nОценка: ${rev.rating}/5\nПонравилось: ${rev.liked}\nУлучшить: ${rev.improve || "—"}`;
    try {
      await navigator.clipboard.writeText(txt);
      showToast("Текст скопирован!");
    } catch (e) {
      alert(txt);
    }
  });

  window.addEventListener("resize", () => {
    if (mapInstance && state.activePage === "map") {
      mapInstance.invalidateSize();
    }
  });

  // Boot
  syncThemeUI();
  syncSidebarRoutes();
  syncRouteStaticBlocks();
  syncWeatherUI();
  updateProgress();
  initMap();
  renderRoutesCatalog();
  renderTimeline();
  renderStepper();
  renderActiveStop();
  renderCalculator();
  switchPage(state.activePage || "routes");
})();
