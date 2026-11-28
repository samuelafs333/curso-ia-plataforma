/* IA Pocket — Motor Principal Mobile-First (100% Offline, Vanilla JS) */
(function () {
  const DATA = window.APP_DATA;
  const MODULES = DATA.modules;
  const LESSONS = DATA.lessons;
  const FLASHCARDS = DATA.flashcards;
  const GLOSSARY = DATA.glossary;

  // Helpers seguros de persistência
  function safeGet(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }
  function safeSet(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {}
  }

  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function escHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Estado pessoal salvo no celular
  const state = {
    tab: 'home',
    done: safeGet('iap_done', {}),           // { "0.1": true }
    favs: safeGet('iap_favs', {}),           // { "0.1": true }
    notes: safeGet('iap_notes', {}),         // { "0.1": "minha anotação" }
    lastLesson: safeGet('iap_last', '0.1'),
    openMods: safeGet('iap_open_mods', { 0: true }), // Acordeão: M0 aberto inicialmente
    trilhaFilter: 'all',                     // all | pending | fav | done
    trilhaQuery: '',
    readingId: null,                         // null = lista; "0.1" = leitor aberto
    fontSizeIdx: safeGet('iap_font', 1),     // 0=14px, 1=15px, 2=17px, 3=19px
    theme: safeGet('iap_theme', 'dark'),
    dailyGoal: safeGet('iap_goal', 2),
    activity: safeGet('iap_activity', {}),   // { "2026-11-28": 3 }
    fcMastered: safeGet('iap_fc_mastered', {}),
    fcMod: 'all',
    fcList: [...FLASHCARDS],
    fcIdx: 0,
    fcFlipped: false,
    cardsSub: 'flashcards',                  // flashcards | glossary
    glossQuery: '',
    glossMod: 'all',
    activeLab: 1,
    lab1Idx: 0,
    lab4Level: 1,
    quizSession: null,                       // { title, items, idx, score, answered, selected }
    bestScores: safeGet('iap_best_scores', {})
  };

  let deferredPrompt = null;
  const FONT_SIZES = [14, 15, 17, 19];

  // Toast
  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  // Tema e Fonte
  function applyTheme() {
    const isLight = state.theme === 'light';
    document.documentElement.classList.toggle('light', isLight);
    const btn = document.getElementById('btn-theme');
    if (btn) btn.textContent = isLight ? '🌙' : '☀️';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isLight ? '#f4f7fb' : '#090d16');
  }

  window.toggleTheme = function () {
    state.theme = state.theme === 'light' ? 'dark' : 'light';
    safeSet('iap_theme', state.theme);
    applyTheme();
  };

  function applyFontSize() {
    const px = FONT_SIZES[state.fontSizeIdx] || 15;
    document.documentElement.style.setProperty('--font-read', px + 'px');
  }

  window.cycleFontSize = function () {
    state.fontSizeIdx = (state.fontSizeIdx + 1) % FONT_SIZES.length;
    safeSet('iap_font', state.fontSizeIdx);
    applyFontSize();
    showToast(`Texto de leitura: ${FONT_SIZES[state.fontSizeIdx]}px`);
  };

  // Streak & Atividade Diária
  function recordStudyToday() {
    const t = todayStr();
    state.activity[t] = (state.activity[t] || 0) + 1;
    safeSet('iap_activity', state.activity);
  }

  function calcStreak() {
    let streak = 0;
    const d = new Date();
    for (let i = 0; i < 365; i++) {
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (state.activity[key] > 0) {
        streak++;
        d.setDate(d.getDate() - 1);
      } else if (i === 0) {
        // Ainda não concluiu hoje, checa ontem
        d.setDate(d.getDate() - 1);
      } else {
        break;
      }
    }
    return streak;
  }

  // Navegação por Abas
  window.switchTab = function (tab) {
    state.tab = tab;
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    document.getElementById('view-' + tab).classList.add('active');
    document.querySelectorAll('.nav-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tab);
    });

    const isReading = tab === 'trilha' && state.readingId !== null;
    document.getElementById('reader-bar').classList.toggle('show', isReading);
    document.getElementById('app-main').classList.toggle('reader-open', isReading);

    const titles = {
      home: ['IA Pocket', 'Seu app pessoal de estudos'],
      trilha: ['Trilha de Aulas', '8 módulos • 128 aulas'],
      labs: ['Labs Interativos', '8 simuladores práticos'],
      cards: ['Flashcards & Glossário', 'Revisão ativa offline'],
      prova: ['Modo Prova', 'Teste seus conhecimentos']
    };
    const [t, s] = titles[tab] || ['IA Pocket', ''];
    document.getElementById('top-title').textContent = t;
    document.getElementById('top-sub').textContent = s;

    if (tab === 'home') renderHome();
    if (tab === 'trilha') renderTrilha();
    if (tab === 'labs') renderLabs();
    if (tab === 'cards') renderCards();
    if (tab === 'prova') renderProva();
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  // ==================== 1. HOME ====================
  function greeting() {
    const h = new Date().getHours();
    if (h < 12) return 'Bom dia';
    if (h < 18) return 'Boa tarde';
    return 'Boa noite';
  }

  function renderHome() {
    const doneCount = Object.values(state.done).filter(Boolean).length;
    const pct = Math.round((doneCount / LESSONS.length) * 100);
    const todayCount = state.activity[todayStr()] || 0;
    const goalPct = Math.min(100, Math.round((todayCount / state.dailyGoal) * 100));
    const streak = calcStreak();
    const masteredCount = Object.values(state.fcMastered).filter(Boolean).length;

    const last = LESSONS.find((l) => l.id === state.lastLesson) || LESSONS[0];
    const favLessons = LESSONS.filter((l) => state.favs[l.id]);
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

    document.getElementById('view-home').innerHTML = `
      <div class="card card-hero">
        <div class="section-label">${greeting()} • Continuar estudando</div>
        <div class="h2">Aula ${last.id} — ${escHtml(last.titulo)}</div>
        <div class="muted" style="margin-bottom:12px">${escHtml(last.moduloTitulo)} • ~${last.readMin} min</div>
        <button class="btn btn-primary btn-block" onclick="openLesson('${last.id}')">▶ Retomar Aula Agora</button>
      </div>

      <div class="stats-grid">
        <div class="stat-box">
          <div class="stat-num">${pct}%</div>
          <div class="stat-lbl">${doneCount}/${LESSONS.length} aulas</div>
        </div>
        <div class="stat-box">
          <div class="stat-num">${streak}d</div>
          <div class="stat-lbl">Sequência 🔥</div>
        </div>
        <div class="stat-box">
          <div class="stat-num">${masteredCount}</div>
          <div class="stat-lbl">Cards ✓</div>
        </div>
      </div>

      <div class="card">
        <div class="row">
          <div>
            <div class="section-label" style="margin-bottom:2px">Meta Diária Pessoal</div>
            <div class="h3">${todayCount} de ${state.dailyGoal} ${state.dailyGoal === 1 ? 'aula' : 'aulas'} hoje ${todayCount >= state.dailyGoal ? '🎉' : ''}</div>
          </div>
          <select class="select" style="width:auto;padding:6px 10px;font-size:12px" onchange="setDailyGoal(this.value)" aria-label="Meta diária">
            ${[1, 2, 3, 5].map((g) => `<option value="${g}" ${state.dailyGoal === g ? 'selected' : ''}>${g}/dia</option>`).join('')}
          </select>
        </div>
        <div class="prog-track"><div class="prog-fill" style="width:${goalPct}%"></div></div>
        <div class="muted">Conclua aulas para manter sua sequência diária ativa.</div>
      </div>

      <div class="card" style="border:1px solid rgba(139,92,246,0.35);background:linear-gradient(135deg,rgba(139,92,246,0.1),rgba(59,130,246,0.05))">
        <div class="row" style="margin-bottom:6px">
          <div>
            <div class="h3" style="display:flex;align-items:center;gap:6px"><span>🤖</span> Tutor Gemini no Chat</div>
            <div class="muted">Estude conversando no celular: tire dúvidas, responda perguntas e valide cada módulo.</div>
          </div>
        </div>
        <div style="display:flex;gap:8px;margin-top:10px">
          <button class="btn btn-primary btn-sm" onclick="copyGeminiPrompt()" style="flex:1">📋 Copiar Prompt Mestre</button>
          <a href="./TUTOR_GEMINI.md" target="_blank" class="btn btn-sm" style="text-decoration:none;display:inline-flex;align-items:center">Abrir Guia ↗</a>
        </div>
      </div>

      ${!isStandalone ? `
      <div class="card">
        <div class="row">
          <div>
            <div class="h3">📲 Instalar no Celular (App Offline)</div>
            <div class="muted">Abre em tela cheia com ícone próprio e funciona sem internet.</div>
          </div>
          <button class="btn btn-primary btn-sm" onclick="triggerInstall()">Instalar</button>
        </div>
      </div>` : ''}

      <div class="card">
        <div class="row" style="margin-bottom:8px">
          <div class="section-label" style="margin:0">⭐ Aulas Favoritas (${favLessons.length})</div>
          <button class="btn btn-sm" onclick="openQuickTrilha('fav')">Ver todas</button>
        </div>
        ${favLessons.length === 0
          ? `<div class="muted">Toque na estrela ⭐ dentro de qualquer aula para salvar aqui seus tópicos preferidos ou ganchos de palestra.</div>`
          : favLessons.slice(0, 5).map((l) => `
              <button class="lesson-item" onclick="openLesson('${l.id}')">
                <span class="lesson-id-pill">${l.id}</span>
                <span class="lesson-title-txt">${escHtml(l.titulo)}</span>
                <span>›</span>
              </button>`).join('')
        }
      </div>

      <div class="card">
        <div class="section-label">Progresso por Módulo</div>
        ${MODULES.map((m) => {
          const ms = LESSONS.filter((l) => l.modulo === m.num);
          const md = ms.filter((l) => state.done[l.id]).length;
          const mp = Math.round((md / ms.length) * 100);
          return `
            <div style="margin-bottom:10px;cursor:pointer" onclick="jumpToModule(${m.num})">
              <div class="row" style="font-size:13px">
                <strong>M${m.num} — ${escHtml(m.title)}</strong>
                <span class="muted">${md}/${ms.length}</span>
              </div>
              <div class="prog-track" style="height:6px;margin:4px 0 0"><div class="prog-fill" style="width:${mp}%"></div></div>
            </div>`;
        }).join('')}
      </div>

      <div class="card">
        <div class="section-label">Backup & Opções</div>
        <div class="row-wrap">
          <button class="btn btn-sm" onclick="exportBackup()">⬇ Exportar Progresso</button>
          <button class="btn btn-sm" onclick="openImportModal()">⬆ Importar Backup</button>
          <a class="btn btn-sm" href="../">🖥 Versão Desktop</a>
        </div>
      </div>
    `;
  }

  window.setDailyGoal = function (v) {
    state.dailyGoal = parseInt(v, 10) || 2;
    safeSet('iap_goal', state.dailyGoal);
    renderHome();
    showToast(`Meta diária: ${state.dailyGoal} aula(s)/dia`);
  };

  window.openQuickTrilha = function (filter) {
    state.trilhaFilter = filter;
    state.readingId = null;
    switchTab('trilha');
  };

  window.jumpToModule = function (modNum) {
    state.readingId = null;
    state.trilhaFilter = 'all';
    state.trilhaQuery = '';
    MODULES.forEach((m) => { state.openMods[m.num] = (m.num === modNum); });
    safeSet('iap_open_mods', state.openMods);
    switchTab('trilha');
  };

  // ==================== 2. TRILHA & LEITOR ====================
  function renderTrilha() {
    const listWrap = document.getElementById('trilha-list-wrap');
    const readerWrap = document.getElementById('trilha-reader-wrap');
    const readerBar = document.getElementById('reader-bar');
    const appMain = document.getElementById('app-main');

    if (state.readingId) {
      listWrap.style.display = 'none';
      readerWrap.style.display = 'block';
      readerBar.classList.add('show');
      appMain.classList.add('reader-open');
      renderLessonReader(state.readingId);
      return;
    }

    listWrap.style.display = 'block';
    readerWrap.style.display = 'none';
    readerBar.classList.remove('show');
    appMain.classList.remove('reader-open');

    const q = state.trilhaQuery.trim().toLowerCase();
    const filterFn = (l) => {
      if (state.trilhaFilter === 'pending' && state.done[l.id]) return false;
      if (state.trilhaFilter === 'done' && !state.done[l.id]) return false;
      if (state.trilhaFilter === 'fav' && !state.favs[l.id]) return false;
      if (q && !(l.titulo.toLowerCase().includes(q) || l.id.includes(q))) return false;
      return true;
    };

    let modsHtml = '';
    let matchCount = 0;

    MODULES.forEach((m) => {
      const allM = LESSONS.filter((l) => l.modulo === m.num);
      const filteredM = allM.filter(filterFn);
      if ((q || state.trilhaFilter !== 'all') && filteredM.length === 0) return;
      matchCount += filteredM.length;
      const doneM = allM.filter((l) => state.done[l.id]).length;
      const isOpen = (q || state.trilhaFilter !== 'all') ? true : Boolean(state.openMods[m.num]);

      modsHtml += `
        <div class="mod-card ${isOpen ? 'open' : ''}">
          <button type="button" class="mod-head" onclick="toggleMod(${m.num})">
            <div class="mod-head-left">
              <span class="chev">▶</span>
              <div>
                <div class="mod-name">${escHtml(m.short)} — ${escHtml(m.title)}</div>
              </div>
            </div>
            <span class="mod-badge">${doneM}/${allM.length}</span>
          </button>
          <div class="mod-body">
            ${filteredM.map((l) => {
              const isDone = Boolean(state.done[l.id]);
              const isFav = Boolean(state.favs[l.id]);
              return `
                <button type="button" class="lesson-item ${isDone ? 'done' : ''}" onclick="openLesson('${l.id}')">
                  <span class="lesson-id-pill">${l.id}</span>
                  <span class="lesson-title-txt">${escHtml(l.titulo)}</span>
                  <span style="flex-shrink:0;font-size:13px">${isFav ? '⭐ ' : ''}${isDone ? '✓' : '›'}</span>
                </button>`;
            }).join('')}
          </div>
        </div>
      `;
    });

    listWrap.innerHTML = `
      <div style="margin-bottom:10px">
        <input type="search" class="input" id="trilha-search-in" placeholder="Buscar entre as 128 aulas..." value="${escHtml(state.trilhaQuery)}" oninput="onTrilhaSearch(this.value)">
      </div>
      <div class="chips">
        ${[
          ['all', 'Todas (128)'],
          ['pending', 'Pendentes'],
          ['fav', '⭐ Favoritas'],
          ['done', '✓ Concluídas']
        ].map(([k, lbl]) => `<button class="chip ${state.trilhaFilter === k ? 'active' : ''}" onclick="setTrilhaFilter('${k}')">${lbl}</button>`).join('')}
      </div>
      <div class="row" style="margin-bottom:12px">
        <button class="btn btn-sm" style="flex:1" onclick="collapseAllMods()">▲ Minimizar Todos</button>
        <button class="btn btn-sm" style="flex:1" onclick="expandAllMods()">▼ Expandir Todos</button>
      </div>
      ${matchCount === 0
        ? `<div class="card" style="text-align:center"><div class="muted">Nenhuma aula encontrada com esse filtro.</div></div>`
        : modsHtml}
    `;
  }

  window.onTrilhaSearch = function (val) {
    state.trilhaQuery = val;
    renderTrilha();
    const inp = document.getElementById('trilha-search-in');
    if (inp) { inp.focus(); inp.setSelectionRange(val.length, val.length); }
  };

  window.setTrilhaFilter = function (f) {
    state.trilhaFilter = f;
    renderTrilha();
  };

  window.toggleMod = function (num) {
    state.openMods[num] = !state.openMods[num];
    safeSet('iap_open_mods', state.openMods);
    renderTrilha();
  };

  window.collapseAllMods = function () {
    MODULES.forEach((m) => { state.openMods[m.num] = false; });
    safeSet('iap_open_mods', state.openMods);
    renderTrilha();
    showToast('Todos os módulos minimizados');
  };

  window.expandAllMods = function () {
    MODULES.forEach((m) => { state.openMods[m.num] = true; });
    safeSet('iap_open_mods', state.openMods);
    renderTrilha();
    showToast('Todos os módulos expandidos');
  };

  window.openLesson = function (id) {
    const lesson = LESSONS.find((l) => l.id === id);
    if (!lesson) return;
    state.readingId = id;
    state.lastLesson = id;
    state.openMods[lesson.modulo] = true;
    safeSet('iap_last', id);
    safeSet('iap_open_mods', state.openMods);
    if (state.tab !== 'trilha') {
      switchTab('trilha');
    } else {
      renderTrilha();
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  };

  window.closeReader = function () {
    state.readingId = null;
    renderTrilha();
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  function renderLessonReader(id) {
    const l = LESSONS.find((x) => x.id === id);
    if (!l) return;
    const isDone = Boolean(state.done[l.id]);
    const isFav = Boolean(state.favs[l.id]);
    const myNote = state.notes[l.id] || '';

    document.getElementById('top-title').textContent = `Aula ${l.id}`;
    document.getElementById('top-sub').textContent = `Módulo ${l.modulo} • ~${l.readMin} min`;

    const doneBtn = document.getElementById('reader-done-btn');
    doneBtn.textContent = isDone ? 'Concluída ✓' : 'Concluir ✓';
    doneBtn.className = isDone ? 'btn btn-sm btn-success' : 'btn btn-sm btn-primary';

    document.getElementById('trilha-reader-wrap').innerHTML = `
      <div class="reader-top">
        <button class="btn btn-sm" onclick="closeReader()">← Trilha</button>
        <button class="btn btn-sm" onclick="toggleFav('${l.id}')">${isFav ? '⭐ Favorita' : '☆ Favoritar'}</button>
      </div>

      <div class="card">
        <div class="section-label">${escHtml(l.moduloTitulo)}</div>
        <h2 class="h2">${escHtml(l.titulo)}</h2>
        <div class="muted" style="margin-bottom:14px">Aula ${l.id} • Leitura estimada: ${l.readMin} min</div>

        <div class="prose">${l.explicacao}</div>

        <div class="callout callout-warn">
          <div class="section-label" style="color:var(--warning)">🎤 Analogia para Palco</div>
          <div class="prose">${l.analogia}</div>
        </div>

        <div class="callout callout-err">
          <div class="section-label" style="color:var(--error)">⚡ Mitos vs. Realidade</div>
          <div class="prose">${l.mitos}</div>
        </div>

        <div class="callout callout-ok">
          <div class="section-label" style="color:var(--success)">🎯 Pontos-Chave para Memorizar</div>
          <div class="prose">${l.pontosChave}</div>
        </div>
      </div>

      <div class="card">
        <div class="section-label">📝 Minhas Anotações da Aula</div>
        <textarea class="textarea" placeholder="Escreva aqui seus insights, exemplos ou ideias de palco para esta aula (salvo no seu celular)..." oninput="saveNote('${l.id}', this.value)">${escHtml(myNote)}</textarea>
      </div>

      <div class="card">
        <div class="section-label">✅ Quiz Rápido da Aula</div>
        <div class="h3" style="margin-bottom:10px">${l.quiz.pergunta}</div>
        <div id="lesson-quiz-opts">
          ${l.quiz.alternativas.map((a) => `
            <button type="button" class="quiz-opt" onclick="answerLessonQuiz('${l.id}', '${a.letra}', this)">
              <strong>${a.letra})</strong> <span>${a.texto}</span>
            </button>`).join('')}
        </div>
        <div id="lesson-quiz-fb"></div>
      </div>
    `;
  }

  window.answerLessonQuiz = function (lessonId, letter, btnEl) {
    const l = LESSONS.find((x) => x.id === lessonId);
    if (!l) return;
    const opts = document.querySelectorAll('#lesson-quiz-opts .quiz-opt');
    opts.forEach((b) => { b.disabled = true; b.classList.remove('correct', 'wrong'); });

    const ok = letter === l.quiz.gabarito;
    btnEl.classList.add(ok ? 'correct' : 'wrong');
    if (!ok) {
      opts.forEach((b) => {
        if (b.textContent.trim().startsWith(l.quiz.gabarito + ')')) b.classList.add('correct');
      });
    }
    const fb = document.getElementById('lesson-quiz-fb');
    fb.innerHTML = `<div class="quiz-fb ${ok ? 'ok' : 'bad'}"><strong>${ok ? 'Correto! 🎉' : `Quase lá! Gabarito: ${l.quiz.gabarito}`}</strong><br>${l.quiz.justificativa}</div>`;
  };

  window.saveNote = function (id, txt) {
    if (txt.trim()) state.notes[id] = txt;
    else delete state.notes[id];
    safeSet('iap_notes', state.notes);
  };

  window.toggleFav = function (id) {
    state.favs[id] = !state.favs[id];
    if (!state.favs[id]) delete state.favs[id];
    safeSet('iap_favs', state.favs);
    renderLessonReader(id);
    showToast(state.favs[id] ? 'Salva em Favoritas ⭐' : 'Removida das Favoritas');
  };

  window.toggleCurrentLessonDone = function () {
    const id = state.readingId;
    if (!id) return;
    const nowDone = !state.done[id];
    if (nowDone) {
      state.done[id] = true;
      recordStudyToday();
      showToast(`Aula ${id} concluída! ✓`);
    } else {
      delete state.done[id];
      showToast(`Aula ${id} marcada como pendente`);
    }
    safeSet('iap_done', state.done);
    renderLessonReader(id);
  };

  window.navLesson = function (delta) {
    const idx = LESSONS.findIndex((l) => l.id === state.readingId);
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= LESSONS.length) {
      showToast(delta < 0 ? 'Você já está na primeira aula' : 'Parabéns! Última aula do curso 🎉');
      return;
    }
    openLesson(LESSONS[nextIdx].id);
  };

  // ==================== 3. LABS INTERATIVOS (8 LABS) ====================
  const LAB1_SCENARIOS = [
    { t: 'Pix sem Saldo', d: 'Transferir R$ 100 com saldo de R$ 50.', trad: 'BLOQUEADO (100% determinístico: SE saldo >= valor). Ideal usar software tradicional!', ia: 'Analisaria perfil/crédito probabilístico. Regras bancárias exatas exigem código tradicional.' },
    { t: 'Cachorro de Óculos', d: 'Foto de um cachorro usando óculos escuros.', trad: 'FALHA: impossível listar regras fixas de pixels para cada raça e acessório.', ia: '98% Cachorro! Rede neural reconhece orelhas, focinho e textura por padrões.' },
    { t: 'E-mail Irônico', d: '"Adorei seu atraso de 3 dias. Maravilhoso."', trad: 'POSITIVO (erro!): detectou palavras literais "Adorei" e "Maravilhoso".', ia: '94% Irritação! Atenção contextual cruza "atraso" com adjetivos irônicos.' },
    { t: 'Folha de Pagamento', d: 'Calcular descontos exatos de INSS e IRRF.', trad: 'PERFEITO: 100% exato seguindo fórmulas fiscais da lei.', ia: 'NÃO RECOMENDADO: usar IA probabilística em conta fiscal exata gera risco de erro.' }
  ];

  const HIERARCHY = {
    1: { t: '1. Inteligência Artificial (IA)', d: 'Guarda-chuva amplo (desde 1956): qualquer sistema que imite tarefas cognitivas, incluindo regras lógicas.', ex: 'Xadrez Deep Blue, rotas GPS, sistemas especialistas.' },
    2: { t: '2. Machine Learning (ML)', d: 'Subconjunto da IA onde o computador aprende padrões diretamente de dados sem regras escritas à mão.', ex: 'Filtro de spam, detecção de fraude em cartão, recomendação.' },
    3: { t: '3. Deep Learning (DL)', d: 'Subconjunto do ML que usa redes neurais profundas com muitas camadas ocultas.', ex: 'Reconhecimento facial, transcrição de voz, carros autônomos.' },
    4: { t: '4. IA Generativa (GenAI)', d: 'Subconjunto do DL capaz de criar conteúdo novo original (texto, código, imagem, áudio e vídeo).', ex: 'Gemini, ChatGPT, Claude, Midjourney, Veo.' }
  };

  const LAB_NAMES = [
    [1, '1. Regras vs IA'],
    [2, '2. Neurônio'],
    [3, '3. Overfitting'],
    [4, '4. Hierarquia'],
    [5, '5. Tokens & Temp'],
    [6, '6. VRAM & Quant'],
    [7, '7. Prompt 5P'],
    [8, '8. Custo & ROI']
  ];

  function renderLabs() {
    const el = document.getElementById('view-labs');
    el.innerHTML = `
      <div class="chips" style="margin-bottom:8px">
        ${LAB_NAMES.map(([n, lbl]) => `<button class="chip ${state.activeLab === n ? 'active' : ''}" onclick="setActiveLab(${n})">${lbl}</button>`).join('')}
      </div>
      <div id="lab-stage"></div>
    `;
    renderLabStage(state.activeLab);
  }

  window.setActiveLab = function (n) {
    state.activeLab = n;
    renderLabs();
  };

  function renderLabStage(n) {
    const s = document.getElementById('lab-stage');
    if (n === 1) {
      const sc = LAB1_SCENARIOS[state.lab1Idx];
      s.innerHTML = `
        <div class="card">
          <div class="section-label">Lab 1 • Módulo 0</div>
          <div class="h2">Software Tradicional vs. IA</div>
          <div class="chips">${LAB1_SCENARIOS.map((x, i) => `<button class="chip ${i === state.lab1Idx ? 'active' : ''}" onclick="setLab1(${i})">${x.t}</button>`).join('')}</div>
          <p class="muted">${sc.d}</p>
          <div class="callout"><div class="section-label">Código Tradicional (SE-ENTÃO)</div><div>${sc.trad}</div></div>
          <div class="callout callout-ok"><div class="section-label" style="color:var(--success)">IA Probabilística</div><div>${sc.ia}</div></div>
        </div>`;
    } else if (n === 2) {
      s.innerHTML = `
        <div class="card">
          <div class="section-label">Lab 2 • Módulo 1</div>
          <div class="h2">Neurônio Artificial ("Vou à Praia?")</div>
          <div class="row-wrap" style="margin:10px 0">
            <label class="btn btn-sm" style="flex:1"><input type="checkbox" id="l2-x1" checked onchange="calcLab2()"> ☀️ Sol (x₁)</label>
            <label class="btn btn-sm" style="flex:1"><input type="checkbox" id="l2-x2" checked onchange="calcLab2()"> 📅 Fim de semana (x₂)</label>
          </div>
          <div class="bar-row"><div class="row"><span>Peso Sol (w₁)</span><strong id="l2-w1v">5.0</strong></div><input id="l2-w1" type="range" min="-10" max="10" step="0.5" value="5" class="range" oninput="calcLab2()"></div>
          <div class="bar-row"><div class="row"><span>Peso FDS (w₂)</span><strong id="l2-w2v">2.0</strong></div><input id="l2-w2" type="range" min="-10" max="10" step="0.5" value="2" class="range" oninput="calcLab2()"></div>
          <div class="bar-row"><div class="row"><span>Viés / Bias (b)</span><strong id="l2-bv">-6.0</strong></div><input id="l2-b" type="range" min="-12" max="12" step="0.5" value="-6" class="range" oninput="calcLab2()"></div>
          <div id="l2-out" class="callout" style="text-align:center"></div>
        </div>`;
      calcLab2();
    } else if (n === 3) {
      s.innerHTML = `
        <div class="card">
          <div class="section-label">Lab 3 • Módulo 1</div>
          <div class="h2">Underfitting vs. Bom Ajuste vs. Overfitting</div>
          <div class="row"><span>Complexidade do Modelo</span><strong id="l3-deg">3 (Ideal)</strong></div>
          <input id="l3-sl" type="range" min="1" max="10" value="3" class="range" oninput="calcLab3()">
          <svg id="l3-svg" viewBox="0 0 360 180" style="width:100%;height:auto;border-radius:12px;background:var(--surface-2);border:1px solid var(--border)"></svg>
          <div class="row" style="font-size:12px;margin-top:6px"><span style="color:var(--success)">● Pontos de Treino</span><span style="color:var(--warning)">▲ Pontos de Teste</span></div>
          <div id="l3-out" class="callout" style="margin-top:10px"></div>
        </div>`;
      calcLab3();
    } else if (n === 4) {
      const h = HIERARCHY[state.lab4Level];
      s.innerHTML = `
        <div class="card">
          <div class="section-label">Lab 4 • Módulo 1</div>
          <div class="h2">Hierarquia da IA (Toque nas camadas)</div>
          <svg viewBox="0 0 280 280" style="width:100%;max-width:250px;display:block;margin:8px auto">
            <circle cx="140" cy="140" r="130" fill="var(--surface-2)" stroke="${state.lab4Level===1?'var(--primary)':'var(--border)'}" stroke-width="${state.lab4Level===1?3:2}" onclick="setLab4(1)" style="cursor:pointer"/>
            <text x="140" y="30" text-anchor="middle" fill="var(--text)" font-size="12" font-weight="700" pointer-events="none">Inteligência Artificial</text>
            <circle cx="140" cy="145" r="96" fill="var(--surface)" stroke="${state.lab4Level===2?'var(--primary)':'var(--border)'}" stroke-width="${state.lab4Level===2?3:2}" onclick="setLab4(2)" style="cursor:pointer"/>
            <text x="140" y="70" text-anchor="middle" fill="var(--text)" font-size="12" font-weight="700" pointer-events="none">Machine Learning</text>
            <circle cx="140" cy="152" r="64" fill="var(--surface-2)" stroke="${state.lab4Level===3?'var(--accent)':'var(--border)'}" stroke-width="${state.lab4Level===3?3:2}" onclick="setLab4(3)" style="cursor:pointer"/>
            <text x="140" y="109" text-anchor="middle" fill="var(--text)" font-size="12" font-weight="700" pointer-events="none">Deep Learning</text>
            <circle cx="140" cy="160" r="32" fill="var(--primary)" onclick="setLab4(4)" style="cursor:pointer"/>
            <text x="140" y="164" text-anchor="middle" fill="#ffffff" font-size="12" font-weight="800" pointer-events="none">GenAI</text>
          </svg>
          <div class="callout"><div class="h3">${h.t}</div><p style="margin:6px 0">${h.d}</p><div class="muted"><strong>Exemplos:</strong> ${h.ex}</div></div>
        </div>`;
    } else if (n === 5) {
      s.innerHTML = `
        <div class="card">
          <div class="section-label">Lab 5 • Módulo 2</div>
          <div class="h2">Tokenizador & Temperatura</div>
          <label class="muted">Digite uma frase para ver fatiamento em tokens:</label>
          <input id="l5-txt" class="input" style="margin:6px 0" value="Inteligência Artificial transforma empresas!" oninput="calcLab5()">
          <div id="l5-tokens" style="margin:8px 0"></div>
          <div id="l5-count" class="muted" style="margin-bottom:14px"></div>
          <div class="row"><span>Temperatura (Criatividade)</span><strong id="l5-tv">0.7</strong></div>
          <input id="l5-t" type="range" min="0.05" max="1.5" step="0.05" value="0.7" class="range" oninput="calcLab5()">
          <div class="muted" style="margin-bottom:8px">Próxima palavra para: <em>"O céu hoje está muito..."</em></div>
          <div id="l5-probs"></div>
        </div>`;
      calcLab5();
    } else if (n === 6) {
      s.innerHTML = `
        <div class="card">
          <div class="section-label">Lab 6 • Módulo 3</div>
          <div class="h2">Calculadora de VRAM & Quantização</div>
          <div style="margin-bottom:10px">
            <label class="muted">Tamanho do Modelo (Parâmetros)</label>
            <select id="l6-b" class="select" style="margin-top:4px" onchange="calcLab6()">
              <option value="3">3B (Compacto — notebooks comuns)</option>
              <option value="8" selected>8B (Llama / Gemma / Qwen)</option>
              <option value="14">14B (Intermediário forte)</option>
              <option value="32">32B (Alta qualidade local)</option>
              <option value="70">70B (Pesado / Servidor)</option>
            </select>
          </div>
          <div style="margin-bottom:12px">
            <label class="muted">Precisão / Quantização</label>
            <select id="l6-q" class="select" style="margin-top:4px" onchange="calcLab6()">
              <option value="2">FP16 (16-bit original)</option>
              <option value="1">INT8 / Q8 (8-bit)</option>
              <option value="0.55" selected>INT4 / Q4 (4-bit GGUF — Recomendado)</option>
            </select>
          </div>
          <div id="l6-out"></div>
        </div>`;
      calcLab6();
    } else if (n === 7) {
      s.innerHTML = `
        <div class="card">
          <div class="section-label">Lab 7 • Módulo 4</div>
          <div class="h2">Construtor de Prompt (5 Pilares)</div>
          <div class="chips">
            <button class="chip" onclick="presetLab7('vendas')">Preset: Vendas</button>
            <button class="chip" onclick="presetLab7('palestra')">Preset: Palestra</button>
            <button class="chip" onclick="presetLab7('contrato')">Preset: Contrato</button>
          </div>
          <div style="display:grid;gap:8px;margin:8px 0">
            <input id="l7-p" class="input" placeholder="1. Persona (ex: Atue como consultor...)" oninput="calcLab7()">
            <input id="l7-c" class="input" placeholder="2. Contexto (quem é você e o cenário)" oninput="calcLab7()">
            <input id="l7-t" class="input" placeholder="3. Tarefa (verbo claro de ação)" oninput="calcLab7()">
            <input id="l7-r" class="input" placeholder="4. Restrições (o que NÃO fazer)" oninput="calcLab7()">
            <input id="l7-f" class="input" placeholder="5. Formato (Tabela, JSON, tópicos)" oninput="calcLab7()">
          </div>
          <div class="row" style="margin:8px 0"><span class="muted">Força do Prompt</span><strong id="l7-score">0/5</strong></div>
          <pre id="l7-preview" class="callout" style="white-space:pre-wrap;font-family:inherit;font-size:13px"></pre>
          <button class="btn btn-primary btn-block" onclick="copyLab7()">📋 Copiar Prompt Pronto</button>
        </div>`;
      presetLab7('palestra');
    } else if (n === 8) {
      s.innerHTML = `
        <div class="card">
          <div class="section-label">Lab 8 • Módulo 6</div>
          <div class="h2">Custo de API & ROI Corporativo</div>
          <div style="display:grid;gap:10px;margin:10px 0">
            <div><div class="row"><span>Execuções/mês</span><strong id="l8-nv">5.000</strong></div><input id="l8-n" type="range" min="500" max="50000" step="500" value="5000" class="range" oninput="calcLab8()"></div>
            <div><label class="muted">Nível do Modelo</label>
              <select id="l8-m" class="select" style="margin-top:4px" onchange="calcLab8()">
                <option value="0.15,0.60" selected>Econômico / Flash ($0.15 in / $0.60 out)</option>
                <option value="1.25,5.00">Intermediário ($1.25 in / $5.00 out)</option>
                <option value="3.00,15.00">Fronteira / Raciocínio ($3.00 in / $15.00 out)</option>
              </select>
            </div>
            <div><div class="row"><span>Horas economizadas/mês</span><strong id="l8-hv">80h</strong></div><input id="l8-h" type="range" min="5" max="400" step="5" value="80" class="range" oninput="calcLab8()"></div>
            <div><div class="row"><span>Valor da hora (R$)</span><strong id="l8-rv">R$ 60</strong></div><input id="l8-r" type="range" min="20" max="250" step="10" value="60" class="range" oninput="calcLab8()"></div>
          </div>
          <div id="l8-out"></div>
        </div>`;
      calcLab8();
    }
  }

  window.setLab1 = function (i) { state.lab1Idx = i; renderLabStage(1); };
  window.setLab4 = function (lvl) { state.lab4Level = lvl; renderLabStage(4); };

  window.calcLab2 = function () {
    const x1 = document.getElementById('l2-x1').checked ? 1 : 0;
    const x2 = document.getElementById('l2-x2').checked ? 1 : 0;
    const w1 = parseFloat(document.getElementById('l2-w1').value);
    const w2 = parseFloat(document.getElementById('l2-w2').value);
    const b = parseFloat(document.getElementById('l2-b').value);
    document.getElementById('l2-w1v').textContent = w1.toFixed(1);
    document.getElementById('l2-w2v').textContent = w2.toFixed(1);
    document.getElementById('l2-bv').textContent = b.toFixed(1);
    const z = x1 * w1 + x2 * w2 + b;
    const sig = 1 / (1 + Math.exp(-z));
    const pct = Math.round(sig * 100);
    const go = sig >= 0.5;
    const out = document.getElementById('l2-out');
    out.className = 'callout ' + (go ? 'callout-ok' : 'callout-err');
    out.innerHTML = `<div class="stat-num">${pct}%</div><div class="h3">${go ? '🏖️ VOU À PRAIA (Ativado)' : '🏠 FICAR EM CASA (Inibido)'}</div><div class="muted">z = (${x1}×${w1}) + (${x2}×${w2}) + (${b}) = ${z.toFixed(1)}</div>`;
  };

  window.calcLab3 = function () {
    const deg = parseInt(document.getElementById('l3-sl').value, 10);
    let label = '', diag = '', cls = 'callout-ok', path = '';
    if (deg <= 2) {
      label = `${deg} (Simples demais)`;
      diag = '<strong>Underfitting:</strong> A linha reta ignora a curva real dos dados. Erro alto no treino e no teste!';
      cls = 'callout-warn';
      path = 'M 25 148 L 335 45';
    } else if (deg <= 5) {
      label = `${deg} (Ideal)`;
      diag = '<strong>Generalização Ideal:</strong> Captura o padrão verdadeiro sem decorar o ruído. Acerta tanto treino quanto teste!';
      cls = 'callout-ok';
      path = 'M 25 145 Q 150 135 200 85 T 335 32';
    } else {
      label = `${deg} (Complexo demais)`;
      diag = '<strong>Overfitting:</strong> A curva ziguezagueia para passar em cada ponto de treino, mas erra feio nos triângulos de teste!';
      cls = 'callout-err';
      path = 'M 25 145 L 65 128 L 105 142 L 145 92 L 185 112 L 225 60 L 265 95 L 305 32 L 335 70';
    }
    document.getElementById('l3-deg').textContent = label;
    document.getElementById('l3-out').className = 'callout ' + cls;
    document.getElementById('l3-out').innerHTML = diag;
    const trainPts = [[45,140],[85,132],[125,115],[165,102],[205,82],[245,62],[285,48],[320,38]];
    const testPts = [[65,136],[145,108],[225,72],[305,40]];
    document.getElementById('l3-svg').innerHTML = `
      <line x1="20" y1="160" x2="345" y2="160" stroke="var(--border)" stroke-width="1"/>
      <line x1="20" y1="15" x2="20" y2="160" stroke="var(--border)" stroke-width="1"/>
      <path d="${path}" fill="none" stroke="var(--primary)" stroke-width="3" stroke-linecap="round"/>
      ${trainPts.map(([x,y]) => `<circle cx="${x}" cy="${y}" r="4.5" fill="var(--success)"/>`).join('')}
      ${testPts.map(([x,y]) => `<polygon points="${x},${y-5} ${x-5},${y+5} ${x+5},${y+5}" fill="var(--warning)"/>`).join('')}
    `;
  };

  window.calcLab5 = function () {
    const txt = document.getElementById('l5-txt').value || '';
    const tokens = [];
    txt.split(/(\s+|[.,!?;:])/).filter(Boolean).forEach((part) => {
      if (part.trim().length > 6) {
        for (let i = 0; i < part.length; i += 4) tokens.push(part.slice(i, i + 4));
      } else if (part.trim()) {
        tokens.push(part);
      }
    });
    const colors = ['rgba(56,189,248,.18)', 'rgba(129,140,248,.20)', 'rgba(34,197,94,.18)', 'rgba(245,158,11,.18)'];
    document.getElementById('l5-tokens').innerHTML = tokens.map((t, i) => `<span class="token-pill" style="background:${colors[i % colors.length]}">${escHtml(t)}</span>`).join('');
    const words = txt.trim() ? txt.trim().split(/\s+/).length : 0;
    document.getElementById('l5-count').textContent = `Palavras: ${words} • Tokens estimados: ~${tokens.length}`;

    const T = parseFloat(document.getElementById('l5-t').value);
    document.getElementById('l5-tv').textContent = T.toFixed(2);
    const logits = [['azul', 3.4], ['nublado', 2.8], ['bonito', 2.1], ['estrelado', 1.4], ['roxo', 0.2]];
    const exps = logits.map(([, v]) => Math.exp(v / T));
    const sum = exps.reduce((a, b) => a + b, 0);
    document.getElementById('l5-probs').innerHTML = logits.map(([w], i) => {
      const p = Math.round((exps[i] / sum) * 100);
      return `<div class="bar-row"><div class="row" style="font-size:13px"><span>"${w}"</span><strong>${p}%</strong></div><div class="bar-bg"><div class="bar-fg" style="width:${p}%"></div></div></div>`;
    }).join('');
  };

  window.calcLab6 = function () {
    const b = parseFloat(document.getElementById('l6-b').value);
    const q = parseFloat(document.getElementById('l6-q').value);
    const vram = (b * q * 1.2).toFixed(1);
    const targets = [
      ['GPU 8 GB (RTX comum)', 8],
      ['GPU 16 GB / Mac 16 GB', 16],
      ['GPU 24 GB (RTX 3090/4090)', 24],
      ['Mac 32–36 GB Unificada', 32],
      ['Servidor GPU Cloud 80 GB', 80]
    ];
    document.getElementById('l6-out').innerHTML = `
      <div class="callout" style="text-align:center">
        <div class="muted">VRAM recomendada (com folga de contexto)</div>
        <div class="stat-num" style="font-size:28px">${vram} GB</div>
      </div>
      ${targets.map(([name, cap]) => {
        const fits = parseFloat(vram) <= cap;
        return `<div class="row" style="padding:8px 0;border-bottom:1px solid var(--border);font-size:13px"><span>${name}</span><strong style="color:${fits ? 'var(--success)' : 'var(--error)'}">${fits ? '✓ Roda bem' : '✕ Não cabe'}</strong></div>`;
      }).join('')}
    `;
  };

  window.presetLab7 = function (type) {
    const presets = {
      vendas: ['Atue como especialista em vendas B2B consultivas.', 'Tenho uma empresa de serviços para clínicas e recebi um lead que achou caro.', 'Escreva uma resposta empática quebrando a objeção de preço focando em ROI.', 'Sem clichês agressivos; máximo 120 palavras.', 'Mensagem pronta para WhatsApp em 3 parágrafos curtos.'],
      palestra: ['Atue como educador e palestrante especialista em IA para humanos.', 'Vou falar 45 min para 80 gestores que têm medo de perder espaço para IA.', 'Crie uma abertura envolvente com 2 analogias simples sobre LLMs e RAG.', 'Evite siglas técnicas sem explicação.', 'Roteiro em tópicos com tempo estimado por bloco.'],
      contrato: ['Atue como revisor jurídico rigoroso (apoio preliminar).', 'Recebi um contrato de prestação de serviços de software de 15 páginas.', 'Liste cláusulas de multa, rescisão, SLA e privacidade LGPD com possíveis riscos.', 'Responda apenas com base no texto; se não achar, diga "Não encontrado".', 'Tabela: Cláusula | Resumo | Nível de Risco.']
    };
    const p = presets[type];
    ['l7-p','l7-c','l7-t','l7-r','l7-f'].forEach((id, i) => { document.getElementById(id).value = p[i]; });
    calcLab7();
  };

  window.calcLab7 = function () {
    const vals = ['l7-p','l7-c','l7-t','l7-r','l7-f'].map((id) => (document.getElementById(id).value || '').trim());
    const filled = vals.filter(Boolean).length;
    document.getElementById('l7-score').textContent = `${filled}/5 pilares`;
    const labels = ['PERSONA', 'CONTEXTO', 'TAREFA', 'RESTRIÇÕES', 'FORMATO'];
    document.getElementById('l7-preview').textContent = vals.map((v, i) => v ? `[${labels[i]}]\n${v}` : '').filter(Boolean).join('\n\n') || 'Preencha os pilares acima...';
  };

  window.copyLab7 = function () {
    const txt = document.getElementById('l7-preview').textContent;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(() => showToast('Prompt copiado! 📋')).catch(() => showToast('Selecione o texto para copiar'));
    } else {
      showToast('Selecione o texto acima para copiar');
    }
  };

  window.calcLab8 = function () {
    const n = parseInt(document.getElementById('l8-n').value, 10);
    const [inP, outP] = document.getElementById('l8-m').value.split(',').map(Number);
    const hrs = parseInt(document.getElementById('l8-h').value, 10);
    const rate = parseInt(document.getElementById('l8-r').value, 10);
    document.getElementById('l8-nv').textContent = n.toLocaleString('pt-BR');
    document.getElementById('l8-hv').textContent = `${hrs}h`;
    document.getElementById('l8-rv').textContent = `R$ ${rate}`;

    // 1000 tokens entrada + 300 tokens saída por execução
    const usd = ((n * 1000) / 1e6) * inP + ((n * 300) / 1e6) * outP;
    const brl = usd * 5.6;
    const econ = hrs * rate;
    const roi = brl > 0 ? Math.round(((econ - brl) / brl) * 100) : 0;

    document.getElementById('l8-out').innerHTML = `
      <div class="stats-grid" style="margin-top:8px">
        <div class="stat-box"><div class="stat-num" style="font-size:16px">R$ ${brl.toFixed(0)}</div><div class="stat-lbl">API/mês ($${usd.toFixed(1)})</div></div>
        <div class="stat-box"><div class="stat-num" style="font-size:16px">R$ ${econ.toLocaleString('pt-BR')}</div><div class="stat-lbl">Valor liberado</div></div>
        <div class="stat-box"><div class="stat-num" style="font-size:16px">${roi}%</div><div class="stat-lbl">ROI estimado</div></div>
      </div>
    `;
  };

  // ==================== 4. FLASHCARDS & GLOSSÁRIO ====================
  function renderCards() {
    const el = document.getElementById('view-cards');
    const isFc = state.cardsSub === 'flashcards';
    const masteredTotal = Object.values(state.fcMastered).filter(Boolean).length;

    let body = '';
    if (isFc) {
      const fc = state.fcList[state.fcIdx] || FLASHCARDS[0];
      const isM = Boolean(state.fcMastered[fc.id]);
      body = `
        <div class="row" style="margin-bottom:10px">
          <select class="select" style="flex:1" onchange="filterFcMod(this.value)">
            <option value="all" ${state.fcMod==='all'?'selected':''}>Todos os Módulos (${FLASHCARDS.length})</option>
            ${MODULES.map((m) => `<option value="${m.num}" ${String(state.fcMod)===String(m.num)?'selected':''}>Módulo ${m.num} — ${escHtml(m.title)}</option>`).join('')}
          </select>
          <button class="btn btn-sm" onclick="shuffleFc()">🔀</button>
        </div>
        <div class="row muted" style="margin-bottom:8px">
          <span>Cartão ${state.fcIdx + 1} de ${state.fcList.length}</span>
          <span>Dominados: ${masteredTotal}/${FLASHCARDS.length}</span>
        </div>
        <div class="flashcard ${state.fcFlipped ? 'flipped' : ''}" onclick="flipFc()">
          <div class="row"><span class="lesson-id-pill">Módulo ${fc.modulo}</span><span class="muted">${isM ? '✓ Dominado' : 'Toque para virar'}</span></div>
          <div class="flashcard-txt">${escHtml(state.fcFlipped ? fc.verso : fc.frente)}</div>
          <div class="section-label" style="margin:0;color:${state.fcFlipped ? 'var(--success)' : 'var(--primary)'}">${state.fcFlipped ? 'RESPOSTA' : 'CONCEITO'}</div>
        </div>
        <div class="row" style="margin-top:12px">
          <button class="btn btn-sm" onclick="stepFc(-1)">← Ant</button>
          <button class="btn btn-sm" onclick="markFc(false)">Revisar</button>
          <button class="btn btn-sm btn-success" onclick="markFc(true)">Dominei ✓</button>
          <button class="btn btn-sm" onclick="stepFc(1)">Próx →</button>
        </div>
      `;
    } else {
      const q = state.glossQuery.trim().toLowerCase();
      const list = GLOSSARY.filter((g) => {
        if (state.glossMod !== 'all' && g.modulo !== `Módulo ${state.glossMod}`) return false;
        if (q && !(g.termo.toLowerCase().includes(q) || g.definicao.toLowerCase().includes(q))) return false;
        return true;
      });
      body = `
        <div style="display:grid;gap:8px;margin-bottom:12px">
          <input type="search" id="gloss-in" class="input" placeholder="Buscar termo técnico..." value="${escHtml(state.glossQuery)}" oninput="onGlossSearch(this.value)">
          <select class="select" onchange="onGlossMod(this.value)">
            <option value="all" ${state.glossMod==='all'?'selected':''}>Todos os Módulos (${GLOSSARY.length})</option>
            ${MODULES.map((m) => `<option value="${m.num}" ${String(state.glossMod)===String(m.num)?'selected':''}>Módulo ${m.num}</option>`).join('')}
          </select>
        </div>
        ${list.length === 0 ? `<div class="card muted" style="text-align:center">Nenhum termo encontrado.</div>` : list.map((g) => `
          <div class="card">
            <div class="row" style="margin-bottom:6px"><strong>${escHtml(g.termo)}</strong><span class="lesson-id-pill">${escHtml(g.modulo)}</span></div>
            <div style="font-size:14px;margin-bottom:8px">${escHtml(g.definicao)}</div>
            <div class="muted"><strong>Analogia:</strong> ${escHtml(g.analogia)}</div>
          </div>`).join('')}
      `;
    }

    el.innerHTML = `
      <div class="row" style="margin-bottom:12px">
        <button class="btn btn-sm ${isFc ? 'btn-primary' : ''}" style="flex:1" onclick="setCardsSub('flashcards')">🃏 Flashcards (${FLASHCARDS.length})</button>
        <button class="btn btn-sm ${!isFc ? 'btn-primary' : ''}" style="flex:1" onclick="setCardsSub('glossary')">📖 Glossário (${GLOSSARY.length})</button>
      </div>
      ${body}
    `;
  }

  window.setCardsSub = function (sub) { state.cardsSub = sub; renderCards(); };
  window.flipFc = function () { state.fcFlipped = !state.fcFlipped; renderCards(); };
  window.stepFc = function (d) {
    state.fcFlipped = false;
    state.fcIdx = (state.fcIdx + d + state.fcList.length) % state.fcList.length;
    renderCards();
  };
  window.markFc = function (ok) {
    const fc = state.fcList[state.fcIdx];
    if (ok) state.fcMastered[fc.id] = true;
    else delete state.fcMastered[fc.id];
    safeSet('iap_fc_mastered', state.fcMastered);
    stepFc(1);
  };
  window.filterFcMod = function (m) {
    state.fcMod = m;
    state.fcList = m === 'all' ? [...FLASHCARDS] : FLASHCARDS.filter((f) => String(f.modulo) === String(m));
    state.fcIdx = 0;
    state.fcFlipped = false;
    renderCards();
  };
  window.shuffleFc = function () {
    for (let i = state.fcList.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [state.fcList[i], state.fcList[j]] = [state.fcList[j], state.fcList[i]];
    }
    state.fcIdx = 0;
    state.fcFlipped = false;
    renderCards();
    showToast('Flashcards embaralhados 🔀');
  };
  window.onGlossSearch = function (v) {
    state.glossQuery = v;
    renderCards();
    const inp = document.getElementById('gloss-in');
    if (inp) { inp.focus(); inp.setSelectionRange(v.length, v.length); }
  };
  window.onGlossMod = function (m) { state.glossMod = m; renderCards(); };

  // ==================== 5. MODO PROVA (1 POR TELA) ====================
  function renderProva() {
    const el = document.getElementById('view-prova');
    const ses = state.quizSession;

    if (!ses) {
      el.innerHTML = `
        <div class="card card-hero">
          <div class="section-label">Simulado Mobile</div>
          <div class="h2">Treine uma questão por tela</div>
          <div class="muted" style="margin-bottom:14px">Escolha um treino rápido para o celular ou teste um módulo específico.</div>
          <div style="display:grid;gap:8px">
            <button class="btn btn-primary btn-block" onclick="startQuiz('quick10')">⚡ Treino Rápido (10 aleatórias)</button>
            <button class="btn btn-block" onclick="startQuiz('quick25')">🎯 Desafio (25 aleatórias)</button>
            <button class="btn btn-block" onclick="startQuiz('all')">🏆 Simulado Completo (128 questões)</button>
          </div>
        </div>
        <div class="card">
          <div class="section-label">Provas por Módulo</div>
          <div style="display:grid;gap:8px">
            ${MODULES.map((m) => {
              const best = state.bestScores['m' + m.num];
              return `<button class="lesson-item" style="border:1px solid var(--border)" onclick="startQuiz('m${m.num}')">
                <span class="lesson-id-pill">M${m.num}</span>
                <span class="lesson-title-txt">${escHtml(m.title)}</span>
                <span class="muted">${best !== undefined ? `Recorde: ${best}%` : 'Iniciar ›'}</span>
              </button>`;
            }).join('')}
          </div>
        </div>
      `;
      return;
    }

    if (ses.idx >= ses.items.length) {
      const pct = Math.round((ses.score / ses.items.length) * 100);
      if (ses.key && (state.bestScores[ses.key] === undefined || pct > state.bestScores[ses.key])) {
        state.bestScores[ses.key] = pct;
        safeSet('iap_best_scores', state.bestScores);
      }
      el.innerHTML = `
        <div class="card" style="text-align:center;padding:24px 16px">
          <div class="section-label">Resultado Final</div>
          <div class="stat-num" style="font-size:44px">${pct}%</div>
          <div class="h2">${ses.score} de ${ses.items.length} acertos</div>
          <p class="muted">${pct >= 80 ? 'Excelente domínio! Você está pronto para ensinar e aplicar.' : pct >= 60 ? 'Bom caminho! Revise os flashcards dos erros para cravar 100%.' : 'Vale revisar as aulas desse módulo com calma e refazer o teste!'}</p>
          <div style="display:grid;gap:8px;margin-top:16px">
            <button class="btn btn-primary btn-block" onclick="startQuiz('${ses.key}')">🔄 Refazer Prova</button>
            <button class="btn btn-block" onclick="exitQuiz()">← Escolher outra prova</button>
          </div>
        </div>
      `;
      return;
    }

    const item = ses.items[ses.idx];
    const pctBar = Math.round(((ses.idx + 1) / ses.items.length) * 100);

    el.innerHTML = `
      <div class="row" style="margin-bottom:8px">
        <button class="btn btn-sm" onclick="exitQuiz()">✕ Sair</button>
        <span class="muted"><strong>${ses.idx + 1}</strong> / ${ses.items.length} • Acertos: ${ses.score}</span>
      </div>
      <div class="prog-track" style="margin-bottom:14px"><div class="prog-fill" style="width:${pctBar}%"></div></div>
      <div class="card">
        <div class="section-label">Aula ${item.id} • Módulo ${item.modulo}</div>
        <div class="h3" style="margin-bottom:14px">${item.quiz.pergunta}</div>
        ${item.quiz.alternativas.map((a) => {
          let cls = '';
          if (ses.answered) {
            if (a.letra === item.quiz.gabarito) cls = 'correct';
            else if (a.letra === ses.selected) cls = 'wrong';
          }
          return `<button type="button" class="quiz-opt ${cls}" ${ses.answered ? 'disabled' : ''} onclick="answerProva('${a.letra}')"><strong>${a.letra})</strong> <span>${a.texto}</span></button>`;
        }).join('')}
        ${ses.answered ? `
          <div class="quiz-fb ${ses.selected === item.quiz.gabarito ? 'ok' : 'bad'}">
            <strong>${ses.selected === item.quiz.gabarito ? 'Correto! ✓' : `Incorreto (Gabarito: ${item.quiz.gabarito})`}</strong><br>
            ${item.quiz.justificativa}
          </div>
          <button class="btn btn-primary btn-block" style="margin-top:12px" onclick="nextProva()">
            ${ses.idx + 1 === ses.items.length ? 'Ver Resultado Final 🏆' : 'Próxima Questão →'}
          </button>
        ` : ''}
      </div>
    `;
  }

  window.startQuiz = function (mode) {
    let pool = [...LESSONS];
    if (mode.startsWith('m')) {
      const m = parseInt(mode.slice(1), 10);
      pool = LESSONS.filter((l) => l.modulo === m);
    } else if (mode === 'quick10' || mode === 'quick25') {
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      pool = pool.slice(0, mode === 'quick10' ? 10 : 25);
    }
    state.quizSession = { key: mode, items: pool, idx: 0, score: 0, answered: false, selected: null };
    renderProva();
  };

  window.answerProva = function (letter) {
    const ses = state.quizSession;
    if (!ses || ses.answered) return;
    ses.answered = true;
    ses.selected = letter;
    if (letter === ses.items[ses.idx].quiz.gabarito) ses.score++;
    renderProva();
  };

  window.nextProva = function () {
    const ses = state.quizSession;
    if (!ses) return;
    ses.idx++;
    ses.answered = false;
    ses.selected = null;
    renderProva();
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  window.exitQuiz = function () {
    state.quizSession = null;
    renderProva();
  };

  // ==================== INSTALAÇÃO PWA & BACKUP ====================
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    const topBtn = document.getElementById('btn-install-top');
    if (topBtn) topBtn.style.display = 'inline-flex';
  });

  window.triggerInstall = function () {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then((choice) => {
        if (choice.outcome === 'accepted') showToast('App instalado no celular! 🎉');
        deferredPrompt = null;
        document.getElementById('btn-install-top').style.display = 'none';
      });
      return;
    }
    openModal(`
      <div class="row" style="margin-bottom:10px"><div class="h2">📲 Instalar IA Pocket no Celular</div><button class="icon-btn" onclick="closeModal()">✕</button></div>
      <div class="callout">
        <div class="h3">🍎 No iPhone (Safari)</div>
        <ol style="padding-left:18px;margin:6px 0;font-size:14px">
          <li>Toque no ícone <strong>Compartilhar</strong> (quadrado com seta para cima) na barra inferior.</li>
          <li>Role para baixo e toque em <strong>"Adicionar à Tela de Início"</strong>.</li>
          <li>Toque em <strong>Adicionar</strong> — pronto! O app abre em tela cheia e offline.</li>
        </ol>
      </div>
      <div class="callout">
        <div class="h3">🤖 No Android (Chrome)</div>
        <ol style="padding-left:18px;margin:6px 0;font-size:14px">
          <li>Toque nos <strong>3 pontinhos (⋮)</strong> no canto superior direito.</li>
          <li>Toque em <strong>"Instalar aplicativo"</strong> ou <strong>"Adicionar à tela inicial"</strong>.</li>
        </ol>
      </div>
      <button class="btn btn-primary btn-block" onclick="closeModal()">Entendi!</button>
    `);
  };

  window.exportBackup = function () {
    const payload = {
      exportedAt: new Date().toISOString(),
      done: state.done,
      favs: state.favs,
      notes: state.notes,
      lastLesson: state.lastLesson,
      dailyGoal: state.dailyGoal,
      activity: state.activity,
      fcMastered: state.fcMastered,
      bestScores: state.bestScores
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ia-pocket-backup-${todayStr()}.json`;
    a.click();
    showToast('Backup baixado! ⬇');
  };

  window.openImportModal = function () {
    openModal(`
      <div class="row" style="margin-bottom:10px"><div class="h2">⬆ Restaurar Backup</div><button class="icon-btn" onclick="closeModal()">✕</button></div>
      <p class="muted">Selecione o arquivo <code>.json</code> exportado anteriormente para restaurar seu progresso e anotações.</p>
      <input type="file" accept=".json" class="input" style="margin:12px 0" onchange="importBackupFile(this)">
    `);
  };

  window.importBackupFile = function (input) {
    const file = input.files && input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const d = JSON.parse(reader.result);
        if (d.done) { state.done = d.done; safeSet('iap_done', d.done); }
        if (d.favs) { state.favs = d.favs; safeSet('iap_favs', d.favs); }
        if (d.notes) { state.notes = d.notes; safeSet('iap_notes', d.notes); }
        if (d.lastLesson) { state.lastLesson = d.lastLesson; safeSet('iap_last', d.lastLesson); }
        if (d.activity) { state.activity = d.activity; safeSet('iap_activity', d.activity); }
        if (d.fcMastered) { state.fcMastered = d.fcMastered; safeSet('iap_fc_mastered', d.fcMastered); }
        if (d.bestScores) { state.bestScores = d.bestScores; safeSet('iap_best_scores', d.bestScores); }
        closeModal();
        renderHome();
        showToast('Progresso restaurado com sucesso! ✓');
      } catch (_) {
        showToast('Arquivo de backup inválido');
      }
    };
    reader.readAsText(file);
  };

  function openModal(html) {
    document.getElementById('modal-body').innerHTML = html;
    document.getElementById('modal-bg').classList.add('open');
  }
  window.copyGeminiPrompt = async function () {
    try {
      const res = await fetch('./TUTOR_GEMINI.md');
      if (res.ok) {
        const text = await res.text();
        await navigator.clipboard.writeText(text);
        showToast('📋 Prompt copiado! Cole no chat do Gemini.');
        return;
      }
    } catch (_) {}
    window.open('./TUTOR_GEMINI.md', '_blank');
  };

  // Inicialização + Service Worker Offline
  applyTheme();
  applyFontSize();
  renderHome();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
})();
