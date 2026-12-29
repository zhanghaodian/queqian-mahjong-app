'use strict';

(() => {
  // ---------------- State ----------------
  const state = {
    packs: [],
    categories: {},
    rules: [],
    soundEnabled: true,
    activeTab: 'solo',
    networkInfo: { shareBaseUrl: window.location.origin, isLocalhost: false, lanIps: [] },

    // Solo mode state
    soloMode: 'single', // 'single' | 'four'
    soloSelectedPacks: new Set(),
    soloUsedIds: new Set(),
    soloCurrentRule: null,
    soloCovered: false,
    soloFourSeats: [
      { seat: '东', rule: null, open: false },
      { seat: '南', rule: null, open: false },
      { seat: '西', rule: null, open: false },
      { seat: '北', rule: null, open: false }
    ],
    soloHistory: [],

    // Live room state
    roomCode: null,
    playerId: null,
    room: null,
    roomCovered: false,
    eventSource: null,

    // Scoreboard state
    scoreboard: {
      players: [
        { seat: '东', name: '东家', score: 0 },
        { seat: '南', name: '南家', score: 0 },
        { seat: '西', name: '西家', score: 0 },
        { seat: '北', name: '北家', score: 0 }
      ],
      ledger: [],
      settleType: 'zimo', // 'zimo' | 'dianpao' | 'gang' | 'custom'
      lastLoserIdx: null
    },

    // Penalty wheel state
    wheel: {
      preset: 'water',
      itemsByPreset: null,
      targetIdx: 'all', // 0..3 | 'all'
      rotation: 0,
      spinning: false,
      lastResult: null,
      history: []
    },

    // Voice scoreboard state
    voice: {
      listening: false,
      processing: false,
      supported: false,
      recognition: null,
      mediaRecorder: null,
      mediaStream: null,
      audioChunks: [],
      recordStartedAt: 0,
      recordCanceled: false,
      geminiKey: '',
      geminiModel: 'gemini-3.5-flash-lite',
      autoCommit: false,
      pending: null,
      finalizedInSession: false
    }
  };

  const SEAT_NAMES = ['东', '南', '西', '北'];
  const WHEEL_PRESETS = {
    water: [
      '🥤 喝两大口水',
      '🧋 干完半杯饮料',
      '😇 欧皇免喝！指定一人喝',
      '💧 喝一口并夸下家一句',
      '🤝 挑一人碰杯共饮一口',
      '🚰 帮全场倒满水/茶',
      '🤚 下局只能左手端杯喝',
      '🔥 下次点炮双倍喝水'
    ],
    drink: [
      '🍺 豪爽喝半杯',
      '🥂 干完这一杯',
      '🛡️ 免死金牌（存着抵一次）',
      '💞 找一人喝交杯酒',
      '👈👉 左右邻居各陪喝一口',
      '🗣️ 真心话或喝一杯',
      '🎉 全场举杯共饮一口',
      '👑 给当前赢家敬一杯'
    ],
    dare: [
      '🏋️ 原地做 10 个深蹲',
      '🐓 模仿公鸡打鸣 3 声',
      '🧍 下局全程站着打完',
      '🍀 安全过关！欧皇逃生',
      '💖 真诚夸在场每人 1 句',
      '💪 做 5 个扩胸运动',
      '👀 下局开局明牌 3 张',
      '🎭 霸总语气念下局首张牌'
    ]
  };
  const WHEEL_COLORS = [
    { bg: '#FFFDF7', text: '#163D30' },
    { bg: '#1F6B50', text: '#FFFDF7' },
    { bg: '#F7E7C4', text: '#6E450A' },
    { bg: '#C63628', text: '#FFFDF7' },
    { bg: '#E6F0FA', text: '#1A456F' },
    { bg: '#2B5E8E', text: '#FFFDF7' },
    { bg: '#FDECE8', text: '#9A251B' },
    { bg: '#B48224', text: '#FFFDF7' }
  ];
  const STORAGE_KEYS = {
    roomSession: 'queqian_room_session_v1',
    soloHistory: 'queqian_solo_history_v1',
    nickname: 'queqian_nickname_v1',
    scoreboard: 'queqian_scoreboard_v1',
    wheel: 'queqian_wheel_v1',
    voiceAutoCommit: 'queqian_voice_auto_v1',
    geminiApiKey: 'queqian_gemini_api_key_v1',
    geminiModel: 'queqian_gemini_model_v1'
  };

  // ---------------- Audio (Subtle Mahjong Tile Clack) ----------------
  let audioCtx = null;
  function playTileSound(type = 'draw') {
    if (!state.soundEnabled) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume();

      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();

      if (type === 'global') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(280, now);
        osc.frequency.exponentialRampToValueAtTime(110, now + 0.18);
        gain.gain.setValueAtTime(0.22, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      } else if (type === 'tick') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(880, now);
        osc.frequency.exponentialRampToValueAtTime(340, now + 0.028);
        gain.gain.setValueAtTime(0.09, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
      } else if (type === 'win') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.setValueAtTime(659.25, now + 0.09);
        osc.frequency.setValueAtTime(783.99, now + 0.18);
        gain.gain.setValueAtTime(0.18, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      } else {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(type === 'flip' ? 680 : 520, now);
        osc.frequency.exponentialRampToValueAtTime(type === 'flip' ? 920 : 260, now + 0.06);
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      }

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.36);
    } catch (_) {
      // Ignore audio errors
    }
  }

  // ---------------- Utilities ----------------
  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(msg, isError = false) {
    const container = $('toastContainer');
    const el = document.createElement('div');
    el.className = `toast${isError ? ' error' : ''}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s';
      setTimeout(() => el.remove(), 260);
    }, 2400);
  }

  async function apiFetch(url, options = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `请求失败 (${res.status})`);
    }
    return data;
  }

  function formatTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  function getPackName(packId) {
    const p = state.packs.find((item) => item.id === packId);
    return p ? p.shortName : '自定义';
  }

  function getCategoryInfo(catId) {
    return state.categories[catId] || { label: '整活规则', color: 'jade' };
  }

  function renderSlipHtml(rule, { isVoided = false, extraLabel = '' } = {}) {
    const cat = getCategoryInfo(rule.category);
    const packName = getPackName(rule.pack);
    const variantClass = rule.isGlobal ? 'is-global' : (rule.category === 'lucky' ? 'is-lucky' : '');
    const voidClass = isVoided ? 'is-voided' : '';

    return `
      <article class="mahjong-slip ${variantClass} ${voidClass}">
        <div class="slip-top-meta">
          <div class="slip-badges">
            <span class="stamp-badge stamp-${escapeHtml(cat.color)}">${escapeHtml(cat.label)}</span>
            <span class="stamp-badge stamp-neutral">${escapeHtml(packName)}</span>
            ${rule.isGlobal ? '<span class="stamp-badge stamp-crimson">⚡ 全场霸王条</span>' : ''}
          </div>
          ${extraLabel ? `<span class="stamp-badge stamp-neutral">${escapeHtml(extraLabel)}</span>` : ''}
        </div>
        <p class="slip-text">${escapeHtml(rule.text)}</p>
        ${rule.tip ? `<p class="slip-tip">💡 ${escapeHtml(rule.tip)}</p>` : ''}
      </article>
    `;
  }

  // ---------------- Data Loading ----------------
  async function loadInitialData() {
    const [rulesData, netData] = await Promise.all([
      apiFetch('/api/rules'),
      apiFetch('/api/network-info').catch(() => state.networkInfo)
    ]);

    state.packs = rulesData.packs || [];
    state.categories = rulesData.categories || {};
    state.rules = rulesData.rules || [];
    state.networkInfo = netData;

    if (state.soloSelectedPacks.size === 0) {
      for (const p of state.packs) {
        if (p.defaultEnabled) state.soloSelectedPacks.add(p.id);
      }
    }

    // Load saved nickname & solo history
    try {
      const savedName = localStorage.getItem(STORAGE_KEYS.nickname);
      if (savedName) {
        $('hostNickname').value = savedName;
        $('playerNickname').value = savedName;
      }
      const savedHist = JSON.parse(localStorage.getItem(STORAGE_KEYS.soloHistory) || '[]');
      if (Array.isArray(savedHist)) state.soloHistory = savedHist.slice(0, 30);
    } catch (_) {}

    loadToolsPersistence();
    populateFilterDropdowns();
    renderAll();

    // Check URL query (?room=1234) or saved room session
    const params = new URLSearchParams(window.location.search);
    const urlRoom = params.get('room');
    if (urlRoom) {
      switchTab('room');
      $('joinRoomCode').value = urlRoom.trim();
      await tryRestoreRoom(urlRoom.trim());
    } else {
      await tryRestoreRoom(null);
    }
  }

  function populateFilterDropdowns() {
    const packSel = $('rulePackFilter');
    const currentPack = packSel.value;
    packSel.innerHTML = '<option value="all">全部规则包</option>' +
      state.packs.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('');
    if (currentPack) packSel.value = currentPack;

    const catSel = $('ruleCategoryFilter');
    const currentCat = catSel.value;
    catSel.innerHTML = '<option value="all">全部分类</option>' +
      Object.entries(state.categories)
        .map(([k, v]) => `<option value="${escapeHtml(k)}">${escapeHtml(v.label)}</option>`)
        .join('');
    if (currentCat) catSel.value = currentCat;
  }

  // ---------------- Tab Switching ----------------
  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      const active = btn.dataset.tab === tab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `panel-${tab}`);
    });
    if (tab === 'tools') {
      drawPenaltyWheel();
    }
  }

  // ---------------- Solo Mode Logic ----------------
  function getSoloPool() {
    return state.rules.filter((r) => r.enabled && state.soloSelectedPacks.has(r.pack));
  }

  function drawFromSoloPool(count) {
    const pool = getSoloPool();
    if (pool.length === 0) {
      showToast('当前选中的规则包里没有已启用的规则，请先勾选规则包', true);
      return null;
    }

    let available = pool.filter((r) => !state.soloUsedIds.has(r.id));
    let reshuffled = false;
    if (available.length < count) {
      state.soloUsedIds.clear();
      available = [...pool];
      reshuffled = true;
    }

    // Fisher-Yates
    for (let i = available.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [available[i], available[j]] = [available[j], available[i]];
    }

    const picked = [];
    for (let i = 0; i < count; i++) {
      const item = available[i % available.length];
      picked.push(item);
      state.soloUsedIds.add(item.id);
    }

    if (reshuffled && state.soloHistory.length > 0) {
      showToast('签筒余签不足，已自动洗签重开新一轮！');
    }
    return picked;
  }

  function pushSoloHistory(rule, label) {
    state.soloHistory.unshift({
      text: rule.text,
      category: rule.category,
      pack: rule.pack,
      label,
      at: new Date().toISOString()
    });
    state.soloHistory = state.soloHistory.slice(0, 30);
    try {
      localStorage.setItem(STORAGE_KEYS.soloHistory, JSON.stringify(state.soloHistory));
    } catch (_) {}
  }

  function renderSolo() {
    // Render pack pills
    const pillsEl = $('soloPackPills');
    pillsEl.innerHTML = state.packs.map((p) => {
      const enabledCount = state.rules.filter((r) => r.pack === p.id && r.enabled).length;
      const active = state.soloSelectedPacks.has(p.id);
      return `
        <button class="pack-pill ${active ? 'active' : ''}" data-solo-pack="${escapeHtml(p.id)}">
          <span>${escapeHtml(p.shortName)}</span>
          <span class="pill-num">${enabledCount}</span>
        </button>
      `;
    }).join('');

    const pool = getSoloPool();
    const usedInPool = pool.filter((r) => state.soloUsedIds.has(r.id)).length;
    const remaining = Math.max(0, pool.length - usedInPool);
    $('soloCylinderBadge').textContent = `签筒余签 ${remaining} / ${pool.length}`;

    // Single vs Four view toggle
    $('soloSingleView').classList.toggle('hidden', state.soloMode !== 'single');
    $('soloFourView').classList.toggle('hidden', state.soloMode !== 'four');
    $('soloStageHint').textContent = state.soloMode === 'single'
      ? '每把随机抽 1 张不重复规则，抽完自动洗签'
      : '一次为四家各发 1 张私密纸条，点击各自方位掀开/盖住防偷看';

    // Render single slip
    const stageEl = $('soloSlipStage');
    if (!state.soloCurrentRule) {
      stageEl.innerHTML = `
        <div class="slip-empty">
          <div class="empty-tiles" aria-hidden="true">
            <span class="mini-tile">中</span>
            <span class="mini-tile">發</span>
            <span class="mini-tile">白</span>
          </div>
          <p class="empty-title">签筒已就绪，点击下方摇出一张本局纸条</p>
          <p class="empty-desc">已内置你照片里的全部 29 条原版纸条 + 小红书高能整活扩充包</p>
        </div>
      `;
      $('soloToggleCoverBtn').classList.add('hidden');
      $('soloCopyBtn').classList.add('hidden');
    } else if (state.soloCovered) {
      stageEl.innerHTML = `
        <div class="slip-cover" id="soloRevealCoverCard">
          <div class="slip-cover-glyph">雀</div>
          <div class="slip-cover-title">纸条已盖住（防偷看）</div>
          <div class="slip-cover-sub">点击卡片重新掀开查看</div>
        </div>
      `;
      $('soloToggleCoverBtn').classList.remove('hidden');
      $('soloToggleCoverBtn').textContent = '掀开纸条';
      $('soloCopyBtn').classList.remove('hidden');
    } else {
      stageEl.innerHTML = renderSlipHtml(state.soloCurrentRule);
      $('soloToggleCoverBtn').classList.remove('hidden');
      $('soloToggleCoverBtn').textContent = '盖住防偷看';
      $('soloCopyBtn').classList.remove('hidden');
    }

    // Render four-seat grid
    const hasFourDealt = state.soloFourSeats.some((s) => s.rule);
    $('soloCoverAllBtn').classList.toggle('hidden', !hasFourDealt);
    $('soloRevealAllBtn').classList.toggle('hidden', !hasFourDealt);

    $('soloFourGrid').innerHTML = state.soloFourSeats.map((s, idx) => {
      if (!s.rule) {
        return `
          <div class="seat-slip-card" data-seat-idx="${idx}">
            <div class="seat-slip-head">
              <div class="seat-compass"><span class="compass-chip">${s.seat}</span> ${s.seat}家</div>
              <span class="stamp-badge stamp-neutral">待发签</span>
            </div>
            <div class="seat-slip-hidden-state">点击下方按钮给四家发纸条</div>
            <div class="seat-slip-foot"><span>准备就绪</span></div>
          </div>
        `;
      }
      if (!s.open) {
        return `
          <div class="seat-slip-card" data-seat-idx="${idx}">
            <div class="seat-slip-head">
              <div class="seat-compass"><span class="compass-chip">${s.seat}</span> ${s.seat}家私密纸条</div>
              <span class="stamp-badge stamp-jade">已领签</span>
            </div>
            <div class="seat-slip-hidden-state">
              <div style="font-size:22px;margin-bottom:4px;">🀄</div>
              点击掀开查看（看完再点即可盖住）
            </div>
            <div class="seat-slip-foot"><span>防偷看模式</span><span>点击翻牌</span></div>
          </div>
        `;
      }
      const cat = getCategoryInfo(s.rule.category);
      const variant = s.rule.isGlobal ? 'is-global' : (s.rule.category === 'lucky' ? 'is-lucky' : '');
      return `
        <div class="seat-slip-card open ${variant}" data-seat-idx="${idx}">
          <div class="seat-slip-head">
            <div class="seat-compass"><span class="compass-chip">${s.seat}</span> ${s.seat}家</div>
            <span class="stamp-badge stamp-${escapeHtml(cat.color)}">${escapeHtml(cat.label)}</span>
          </div>
          <div class="seat-slip-body">${escapeHtml(s.rule.text)}</div>
          <div class="seat-slip-foot">
            <span>${escapeHtml(getPackName(s.rule.pack))}</span>
            <span>点击盖住防偷看</span>
          </div>
        </div>
      `;
    }).join('');

    // Render history
    $('soloHistoryCount').textContent = `${state.soloHistory.length} 条`;
    const histEl = $('soloHistoryList');
    if (state.soloHistory.length === 0) {
      histEl.innerHTML = '<div class="empty-inline">还没有抽签记录，快开第一局吧！</div>';
    } else {
      histEl.innerHTML = state.soloHistory.map((h) => {
        const cat = getCategoryInfo(h.category);
        return `
          <div class="history-item">
            <div>
              <span class="stamp-badge stamp-${escapeHtml(cat.color)}" style="margin-right:6px;">${escapeHtml(h.label || cat.label)}</span>
              <span class="history-text">${escapeHtml(h.text)}</span>
            </div>
            <span class="history-meta">${formatTime(h.at)}</span>
          </div>
        `;
      }).join('');
    }
  }

  // ---------------- Live Multiplayer Room Logic ----------------
  function saveRoomSession(code, playerId) {
    try {
      if (code && playerId) {
        localStorage.setItem(STORAGE_KEYS.roomSession, JSON.stringify({ code, playerId }));
      } else {
        localStorage.removeItem(STORAGE_KEYS.roomSession);
      }
    } catch (_) {}
  }

  async function tryRestoreRoom(urlRoomCode) {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.roomSession) || 'null');
      if (!saved || !saved.code || !saved.playerId) return;
      if (urlRoomCode && saved.code !== urlRoomCode) return;

      const data = await apiFetch(`/api/rooms/${encodeURIComponent(saved.code)}?playerId=${encodeURIComponent(saved.playerId)}`);
      if (data.room && data.room.me) {
        enterRoom(saved.code, saved.playerId, data.room);
      } else {
        saveRoomSession(null, null);
      }
    } catch (_) {
      saveRoomSession(null, null);
    }
  }

  function enterRoom(code, playerId, initialRoom) {
    state.roomCode = code;
    state.playerId = playerId;
    state.room = initialRoom;
    state.roomCovered = false;
    saveRoomSession(code, playerId);

    // Update URL cleanly without reloading
    const nextUrl = `${window.location.pathname}?room=${encodeURIComponent(code)}`;
    window.history.replaceState({}, '', nextUrl);

    connectRoomSSE();
    renderRoom();
  }

  function leaveRoom() {
    if (state.eventSource) {
      state.eventSource.close();
      state.eventSource = null;
    }
    state.roomCode = null;
    state.playerId = null;
    state.room = null;
    saveRoomSession(null, null);
    window.history.replaceState({}, '', window.location.pathname);
    renderRoom();
    showToast('已退出牌桌');
  }

  function connectRoomSSE() {
    if (state.eventSource) {
      state.eventSource.close();
      state.eventSource = null;
    }
    if (!state.roomCode || !state.playerId) return;

    const url = `/api/rooms/${encodeURIComponent(state.roomCode)}/events?playerId=${encodeURIComponent(state.playerId)}`;
    const es = new EventSource(url);
    state.eventSource = es;

    es.onopen = () => {
      const badge = $('sseStatusBadge');
      if (badge) badge.textContent = '● 实时同步中';
    };

    es.onmessage = (evt) => {
      try {
        const nextRoom = JSON.parse(evt.data);
        const prevRound = state.room ? state.room.round : 0;
        const hadGlobal = Boolean(state.room && state.room.globalEvent);
        state.room = nextRoom;

        if (nextRoom.round > prevRound) {
          state.roomCovered = false;
          playTileSound('draw');
          showToast(`第 ${nextRoom.round} 局新纸条已送达！`);
        } else if (!hadGlobal && nextRoom.globalEvent) {
          playTileSound('global');
          showToast('⚡ 有人拍桌亮出全场霸王条！', true);
        }
        renderRoom();
      } catch (_) {}
    };

    es.onerror = () => {
      const badge = $('sseStatusBadge');
      if (badge) badge.textContent = '○ 重连中…';
    };
  }

  function renderRoomLobbyPacks() {
    const container = $('createRoomPacks');
    container.innerHTML = state.packs.map((p) => {
      const count = state.rules.filter((r) => r.pack === p.id && r.enabled).length;
      return `
        <label class="pack-check">
          <input type="checkbox" name="roomPack" value="${escapeHtml(p.id)}" ${p.defaultEnabled ? 'checked' : ''} />
          <span>${escapeHtml(p.shortName)} (${count})</span>
        </label>
      `;
    }).join('');
  }

  function renderRoom() {
    const inRoom = Boolean(state.room && state.roomCode);
    $('roomActiveDot').classList.toggle('hidden', !inRoom);
    $('roomLobbyView').classList.toggle('hidden', inRoom);
    $('roomActiveView').classList.toggle('hidden', !inRoom);

    if (!inRoom) {
      renderRoomLobbyPacks();
      return;
    }

    const room = state.room;
    const me = room.me;
    const isHost = Boolean(me && room.hostId === me.id);

    // Top bar
    $('activeRoomCode').textContent = room.code;
    $('activeRoomRound').textContent = room.round === 0 ? '等待开局' : `第 ${room.round} 局`;
    $('activeRoomCylinder').textContent = `签筒余签 ${room.remainingCount} / ${room.poolSize}`;

    // Global banner
    const gBanner = $('roomGlobalBanner');
    if (room.globalEvent) {
      gBanner.classList.remove('hidden');
      $('roomGlobalBy').textContent = `由 ${room.globalEvent.triggeredByName} 拍桌亮出`;
      $('roomGlobalText').textContent = room.globalEvent.rule.text;
    } else {
      gBanner.classList.add('hidden');
    }

    // My seat & slip
    $('mySeatLabel').textContent = me ? `${me.seat}家` : '-';
    $('myNameLabel').textContent = me ? me.name : '';

    const slipEl = $('mySlipContainer');
    const actionsEl = $('mySlipActions');
    const privacyBtn = $('roomPrivacyToggleBtn');

    if (!me || !me.currentRule) {
      privacyBtn.classList.add('hidden');
      slipEl.innerHTML = `
        <div class="slip-empty">
          <div class="empty-tiles" aria-hidden="true">
            <span class="mini-tile">东</span>
            <span class="mini-tile">南</span>
            <span class="mini-tile">西</span>
            <span class="mini-tile">北</span>
          </div>
          <p class="empty-title">${isHost ? '等待牌友入座，随时点击下方开始发纸条！' : '已入座！等待房主开启本局发纸条…'}</p>
          <p class="empty-desc">当前桌上有 ${room.players.length} 位玩家，发牌后每人手机仅显示自己的私密纸条</p>
        </div>
      `;
      actionsEl.innerHTML = '';
    } else {
      privacyBtn.classList.remove('hidden');
      privacyBtn.textContent = state.roomCovered ? '掀开纸条' : '盖住防偷看';

      const isVoidedByOtherGlobal = Boolean(
        room.globalEvent && room.globalEvent.triggeredById !== me.id
      );

      if (state.roomCovered) {
        slipEl.innerHTML = `
          <div class="slip-cover" id="roomRevealCoverCard">
            <div class="slip-cover-glyph">${escapeHtml(me.seat)}</div>
            <div class="slip-cover-title">${escapeHtml(me.seat)}家私密纸条（已盖住）</div>
            <div class="slip-cover-sub">点击卡片掀开查看</div>
          </div>
        `;
      } else {
        slipEl.innerHTML = renderSlipHtml(me.currentRule, {
          isVoided: isVoidedByOtherGlobal,
          extraLabel: me.revealed ? '已向全桌公开' : '仅你可见'
        });
      }

      const btns = [];
      if (me.currentRule.isGlobal && !room.globalEvent) {
        btns.push(`<button class="btn btn-primary" id="triggerGlobalBtn">⚡ 拍桌亮条 · 全场作废生效！</button>`);
      }
      if (!me.revealed) {
        btns.push(`<button class="btn btn-outline" id="revealMySlipBtn">👁 向全桌亮出我的纸条</button>`);
      }
      btns.push(`<button class="btn btn-outline" id="redrawMySlipBtn">🔄 再摸一张（重抽）</button>`);
      actionsEl.innerHTML = btns.join('');
    }

    // Host panel
    const hostPanel = $('hostControlPanel');
    hostPanel.classList.toggle('hidden', !isHost);
    if (isHost) {
      $('hostDealBtn').textContent = `🀄 开启第 ${room.round + 1} 局 · 全桌发纸条`;
      const activeSet = new Set(room.activePacks || []);
      $('hostRoomPackPills').innerHTML = state.packs.map((p) => {
        const count = state.rules.filter((r) => r.pack === p.id && r.enabled).length;
        const active = activeSet.has(p.id);
        return `
          <button class="pack-pill ${active ? 'active' : ''}" data-host-pack="${escapeHtml(p.id)}">
            <span>${escapeHtml(p.shortName)}</span>
            <span class="pill-num">${count}</span>
          </button>
        `;
      }).join('');
    }

    // Seats list
    $('roomPlayerCount').textContent = `${room.players.length} 人`;
    $('roomSeatList').innerHTML = room.players.map((p) => {
      const isMe = me && p.id === me.id;
      let statusHtml = '等待发牌';
      if (p.hasRule) {
        if (p.revealed && p.currentRule) {
          statusHtml = `<span class="seat-revealed-rule">已亮条：${escapeHtml(p.currentRule.text)}</span>`;
        } else if (isMe) {
          statusHtml = '已领取私密纸条（仅自己可见）';
        } else {
          statusHtml = '已领取私密纸条（保密中 🤫）';
        }
      }
      return `
        <div class="seat-row ${isMe ? 'is-me' : ''}">
          <div class="seat-row-left">
            <span class="compass-chip">${escapeHtml(p.seat)}</span>
            <div>
              <div class="seat-name-line">
                <span>${escapeHtml(p.name)}</span>
                ${p.isHost ? '<span class="stamp-badge stamp-gold">房主</span>' : ''}
                ${isMe ? '<span class="stamp-badge stamp-jade">我</span>' : ''}
                ${p.redrawCount > 0 ? `<span class="stamp-badge stamp-neutral">重抽 ${p.redrawCount} 次</span>` : ''}
              </div>
              <div class="seat-status-line">${statusHtml}</div>
            </div>
          </div>
        </div>
      `;
    }).join('');

    // Logs
    $('roomLogList').innerHTML = (room.logs || []).map((log) => `
      <div class="log-item type-${escapeHtml(log.type)}">
        <span class="log-time">${formatTime(log.at)}</span>
        <span>${escapeHtml(log.text)}</span>
      </div>
    `).join('') || '<div class="empty-inline">暂无动态</div>';
  }

  // ---------------- Rule Library Rendering ----------------
  function renderLibrary() {
    const enabledTotal = state.rules.filter((r) => r.enabled).length;
    $('libraryCountBadge').textContent = `${enabledTotal}/${state.rules.length}`;

    // Pack control cards
    $('libraryPackCards').innerHTML = state.packs.map((p) => {
      const packRules = state.rules.filter((r) => r.pack === p.id);
      const packEnabled = packRules.filter((r) => r.enabled).length;
      const allOn = packRules.length > 0 && packEnabled === packRules.length;
      return `
        <div class="pack-card">
          <div class="pack-card-top">
            <div>
              <h4>${escapeHtml(p.name)}</h4>
              <p>${escapeHtml(p.description)}</p>
            </div>
            <label class="switch" title="一键开关整个规则包">
              <input type="checkbox" data-pack-toggle="${escapeHtml(p.id)}" ${allOn ? 'checked' : ''} ${packRules.length === 0 ? 'disabled' : ''} />
              <span class="slider"></span>
            </label>
          </div>
          <div class="pack-card-foot">
            <span>已启用 <strong>${packEnabled}</strong> / ${packRules.length} 条</span>
          </div>
        </div>
      `;
    }).join('');

    // Filtered rule list
    const q = $('ruleSearchInput').value.trim().toLowerCase();
    const packFilter = $('rulePackFilter').value;
    const catFilter = $('ruleCategoryFilter').value;

    const filtered = state.rules.filter((r) => {
      if (packFilter !== 'all' && r.pack !== packFilter) return false;
      if (catFilter !== 'all' && r.category !== catFilter) return false;
      if (q && !r.text.toLowerCase().includes(q) && !(r.tip || '').toLowerCase().includes(q)) return false;
      return true;
    });

    const listEl = $('libraryRuleList');
    if (filtered.length === 0) {
      listEl.innerHTML = '<div class="empty-inline">没有匹配的规则，试着换个关键词或新增一条吧！</div>';
      return;
    }

    listEl.innerHTML = filtered.map((r) => {
      const cat = getCategoryInfo(r.category);
      const packName = getPackName(r.pack);
      return `
        <div class="rule-item ${r.enabled ? '' : 'disabled'}">
          <div class="rule-item-main">
            <div class="rule-item-text">${escapeHtml(r.text)}</div>
            <div class="rule-item-meta">
              <span class="stamp-badge stamp-${escapeHtml(cat.color)}">${escapeHtml(cat.label)}</span>
              <span class="stamp-badge stamp-neutral">${escapeHtml(packName)}</span>
              ${r.isGlobal ? '<span class="stamp-badge stamp-crimson">全场霸王</span>' : ''}
              ${r.tip ? `<span>· ${escapeHtml(r.tip)}</span>` : ''}
            </div>
          </div>
          <div class="rule-item-actions">
            ${r.pack === 'custom' ? `<button class="btn btn-danger-ghost btn-sm" data-delete-rule="${escapeHtml(r.id)}">删除</button>` : ''}
            <label class="switch" title="启用或停用此规则">
              <input type="checkbox" data-toggle-rule="${escapeHtml(r.id)}" ${r.enabled ? 'checked' : ''} />
              <span class="slider"></span>
            </label>
          </div>
        </div>
      `;
    }).join('');
  }

  // ---------------- Scoreboard & Penalty Wheel Logic ----------------
  function cloneWheelPresets() {
    return {
      water: [...WHEEL_PRESETS.water],
      drink: [...WHEEL_PRESETS.drink],
      dare: [...WHEEL_PRESETS.dare]
    };
  }

  function loadToolsPersistence() {
    state.wheel.itemsByPreset = cloneWheelPresets();
    try {
      const savedScore = JSON.parse(localStorage.getItem(STORAGE_KEYS.scoreboard) || 'null');
      if (savedScore && Array.isArray(savedScore.players) && savedScore.players.length === 4) {
        state.scoreboard.players = savedScore.players;
        state.scoreboard.ledger = Array.isArray(savedScore.ledger) ? savedScore.ledger.slice(0, 80) : [];
      }
    } catch (_) {}

    try {
      const savedWheel = JSON.parse(localStorage.getItem(STORAGE_KEYS.wheel) || 'null');
      if (savedWheel) {
        if (savedWheel.preset && WHEEL_PRESETS[savedWheel.preset]) {
          state.wheel.preset = savedWheel.preset;
        }
        if (savedWheel.itemsByPreset) {
          for (const key of Object.keys(WHEEL_PRESETS)) {
            if (Array.isArray(savedWheel.itemsByPreset[key]) && savedWheel.itemsByPreset[key].length >= 2) {
              state.wheel.itemsByPreset[key] = savedWheel.itemsByPreset[key];
            }
          }
        }
        if (Array.isArray(savedWheel.history)) {
          state.wheel.history = savedWheel.history.slice(0, 30);
        }
      }
    } catch (_) {}
  }

  function saveScoreboard() {
    try {
      localStorage.setItem(STORAGE_KEYS.scoreboard, JSON.stringify({
        players: state.scoreboard.players,
        ledger: state.scoreboard.ledger
      }));
    } catch (_) {}
  }

  function saveWheel() {
    try {
      localStorage.setItem(STORAGE_KEYS.wheel, JSON.stringify({
        preset: state.wheel.preset,
        itemsByPreset: state.wheel.itemsByPreset,
        history: state.wheel.history
      }));
    } catch (_) {}
  }

  function getActiveWheelItems() {
    if (!state.wheel.itemsByPreset) state.wheel.itemsByPreset = cloneWheelPresets();
    return state.wheel.itemsByPreset[state.wheel.preset] || WHEEL_PRESETS.water;
  }

  function formatPlayerTag(p) {
    if (!p) return '本轮受罚者';
    return p.name === `${p.seat}家` ? p.name : `${p.name}（${p.seat}家）`;
  }

  function formatSigned(n) {
    if (n > 0) return `+${n}`;
    return String(n);
  }

  function renderScoreboard() {
    const sb = state.scoreboard;
    const scores = sb.players.map((p) => p.score);
    const maxScore = Math.max(...scores);
    const minScore = Math.min(...scores);
    const hasSpread = maxScore !== minScore;
    const sumScore = scores.reduce((a, b) => a + b, 0);

    $('scoreRoundBadge').textContent = `已记 ${sb.ledger.length} 笔`;
    $('scoreUndoBtn').disabled = sb.ledger.length === 0;
    $('syncRoomNamesBtn').classList.toggle('hidden', !(state.room && state.room.players && state.room.players.length > 0));

    const zeroEl = $('scoreZeroCheck');
    if (sumScore === 0) {
      zeroEl.textContent = '账目平衡 ✓';
      zeroEl.classList.remove('unbalanced');
    } else {
      zeroEl.textContent = `净差 ${formatSigned(sumScore)}`;
      zeroEl.classList.add('unbalanced');
    }

    // 4 seat cards
    $('scoreSeatsGrid').innerHTML = sb.players.map((p, idx) => {
      const isLeader = hasSpread && p.score === maxScore;
      const isLowest = hasSpread && p.score === minScore;
      const valCls = p.score > 0 ? 'pos' : (p.score < 0 ? 'neg' : 'zero');
      return `
        <div class="score-seat-card ${isLeader ? 'is-leader' : ''} ${isLowest ? 'is-lowest' : ''}">
          <div class="score-seat-top">
            <div class="score-seat-identity">
              <span class="compass-chip">${escapeHtml(p.seat)}</span>
              <input
                type="text"
                class="score-name-input"
                data-score-name-idx="${idx}"
                value="${escapeHtml(p.name)}"
                maxlength="10"
                aria-label="${escapeHtml(p.seat)}家昵称"
              />
            </div>
            ${isLeader ? '<span class="score-tag leader">👑 雀神</span>' : ''}
            ${isLowest ? '<span class="score-tag lowest">🎯 垫底</span>' : ''}
          </div>
          <div class="score-val-row">
            <span class="score-val ${valCls}">${formatSigned(p.score)}</span>
            <button type="button" class="btn btn-ghost btn-sm" data-quick-wheel-idx="${idx}" title="选中为转盘受罚对象">
              去转盘
            </button>
          </div>
        </div>
      `;
    }).join('');

    // Populate winner/loser selects preserving selection
    const winnerSel = $('settleWinnerSelect');
    const loserSel = $('settleLoserSelect');
    const prevWinner = winnerSel.value !== '' ? Number(winnerSel.value) : 0;
    const prevLoser = loserSel.value !== '' ? Number(loserSel.value) : 1;

    const optsHtml = sb.players
      .map((p, idx) => `<option value="${idx}">${escapeHtml(p.seat)} · ${escapeHtml(p.name)}</option>`)
      .join('');
    winnerSel.innerHTML = optsHtml;
    loserSel.innerHTML = optsHtml;
    winnerSel.value = String(prevWinner >= 0 && prevWinner < 4 ? prevWinner : 0);
    let safeLoser = prevLoser >= 0 && prevLoser < 4 ? prevLoser : 1;
    if (safeLoser === Number(winnerSel.value)) safeLoser = (Number(winnerSel.value) + 1) % 4;
    loserSel.value = String(safeLoser);

    // Custom delta inputs
    $('customDeltaGrid').innerHTML = sb.players.map((p, idx) => `
      <div class="custom-delta-cell">
        <label for="customDelta-${idx}">${escapeHtml(p.seat)}·${escapeHtml(p.name)}</label>
        <input type="number" id="customDelta-${idx}" data-custom-delta-idx="${idx}" value="0" step="1" />
      </div>
    `).join('');

    updateSettleFormVisibility();

    // Loser wheel shortcut banner
    const shortcutEl = $('loserWheelShortcut');
    if (sb.lastLoserIdx !== null && sb.players[sb.lastLoserIdx]) {
      const lp = sb.players[sb.lastLoserIdx];
      shortcutEl.classList.remove('hidden');
      $('loserWheelText').textContent = `💥 ${formatPlayerTag(lp)} 刚放炮/失分，要不要送去喝水惩罚转盘？`;
    } else {
      shortcutEl.classList.add('hidden');
    }

    // Ledger list
    $('ledgerSummaryText').textContent = sb.ledger.length > 0 ? `共 ${sb.ledger.length} 笔记录` : '暂未记分';
    const ledgerEl = $('scoreLedgerList');
    if (sb.ledger.length === 0) {
      ledgerEl.innerHTML = '<div class="empty-inline">开胡后在上方点一下，就能自动算好四家总分！</div>';
    } else {
      ledgerEl.innerHTML = sb.ledger.map((item) => {
        const deltasHtml = item.deltas
          .map((d, idx) => d === 0 ? '' : `<span class="delta-pill ${d > 0 ? 'pos' : 'neg'}">${escapeHtml(sb.players[idx]?.name || SEAT_NAMES[idx])} ${formatSigned(d)}</span>`)
          .join('');
        return `
          <div class="history-item">
            <div>
              <div class="history-text">${escapeHtml(item.summary)}</div>
              <div class="ledger-deltas">${deltasHtml}</div>
            </div>
            <span class="history-meta">${formatTime(item.at)}</span>
          </div>
        `;
      }).join('');
    }

    // Keep wheel target pills in sync with player names
    renderWheelTargets();
  }

  function updateSettleFormVisibility() {
    const type = state.scoreboard.settleType;
    document.querySelectorAll('[data-settle-type]').forEach((b) => {
      b.classList.toggle('active', b.dataset.settleType === type);
    });

    const isCustom = type === 'custom';
    $('settleStandardForm').classList.toggle('hidden', isCustom);
    $('settleCustomForm').classList.toggle('hidden', !isCustom);

    if (!isCustom) {
      const gangMode = $('settleGangMode').value;
      const showLoser = type === 'dianpao' || (type === 'gang' && gangMode === 'ming');
      $('settleLoserField').classList.toggle('hidden', !showLoser);
      $('settleGangModeField').classList.toggle('hidden', type !== 'gang');

      if (type === 'zimo') {
        $('settleWinnerLabel').textContent = '赢家（自摸）';
        $('settlePointsLabel').textContent = '每家付分（三家各付）';
      } else if (type === 'dianpao') {
        $('settleWinnerLabel').textContent = '赢家（接炮）';
        $('settleLoserLabel').textContent = '点炮者（付分）';
        $('settlePointsLabel').textContent = '点炮分值';
      } else if (type === 'gang') {
        $('settleWinnerLabel').textContent = '杠牌玩家';
        $('settleLoserLabel').textContent = '点杠者（付分）';
        $('settlePointsLabel').textContent = gangMode === 'an' ? '每家付杠分' : '点杠分值';
      }
      updateSettlePreview();
    }
  }

  function computeStandardSettlement() {
    const sb = state.scoreboard;
    const type = sb.settleType;
    const winnerIdx = Number($('settleWinnerSelect').value || 0);
    const loserIdx = Number($('settleLoserSelect').value || 1);
    const pts = Math.max(1, Math.floor(Number($('settlePointsInput').value || 0)));
    const gangMode = $('settleGangMode').value;
    const note = $('settleNoteInput').value.trim();

    const deltas = [0, 0, 0, 0];
    let summary = '';
    let loserForWheel = null;

    const wName = sb.players[winnerIdx].name;
    const lName = sb.players[loserIdx].name;

    if (type === 'zimo') {
      for (let i = 0; i < 4; i++) {
        deltas[i] = i === winnerIdx ? pts * 3 : -pts;
      }
      summary = `${wName} 自摸${note ? `（${note}）` : ''}，收 +${pts * 3}，其余三家各 -${pts}`;
    } else if (type === 'dianpao') {
      if (winnerIdx === loserIdx) return { error: '赢家和点炮者不能是同一个人' };
      deltas[winnerIdx] = pts;
      deltas[loserIdx] = -pts;
      loserForWheel = loserIdx;
      summary = `${wName} 接炮胡 ${lName}${note ? `（${note}）` : ''}，+${pts} / -${pts}`;
    } else if (type === 'gang') {
      if (gangMode === 'an') {
        for (let i = 0; i < 4; i++) {
          deltas[i] = i === winnerIdx ? pts * 3 : -pts;
        }
        summary = `${wName} 暗杠${note ? `（${note}）` : ''}，收 +${pts * 3}，其余三家各 -${pts}`;
      } else {
        if (winnerIdx === loserIdx) return { error: '杠牌者和点杠者不能是同一个人' };
        deltas[winnerIdx] = pts;
        deltas[loserIdx] = -pts;
        loserForWheel = loserIdx;
        summary = `${wName} 明杠 ${lName}${note ? `（${note}）` : ''}，+${pts} / -${pts}`;
      }
    }

    return { deltas, summary, loserForWheel };
  }

  function updateSettlePreview() {
    const res = computeStandardSettlement();
    const el = $('settlePreviewText');
    if (res.error) {
      el.textContent = `⚠️ ${res.error}`;
    } else {
      el.textContent = `预览：${res.summary}`;
    }
  }

  function applyScoreEntry(deltas, summary, loserForWheel = null) {
    const sb = state.scoreboard;
    deltas.forEach((d, idx) => {
      sb.players[idx].score += d;
    });
    sb.ledger.unshift({
      deltas,
      summary,
      at: new Date().toISOString()
    });
    sb.ledger = sb.ledger.slice(0, 80);
    sb.lastLoserIdx = loserForWheel;
    saveScoreboard();
    playTileSound('draw');
    renderScoreboard();
    showToast('已记入账本！');
  }

  // ---------------- Voice Scoreboard (Gemini AI Audio + Web Speech Fallback) ----------------
  let voiceSilenceTimer = null;
  let voiceRecTimer = null;
  const MAX_AI_RECORD_MS = 20000;

  function clearVoiceSilenceTimer() {
    if (voiceSilenceTimer) {
      clearTimeout(voiceSilenceTimer);
      voiceSilenceTimer = null;
    }
  }

  function clearVoiceRecTimer() {
    if (voiceRecTimer) {
      clearInterval(voiceRecTimer);
      voiceRecTimer = null;
    }
  }

  function setVoiceStatus(message, mode = '') {
    const el = $('voiceScoreStatus');
    if (!el) return;
    el.textContent = message;
    el.classList.remove('listening', 'error');
    if (mode) el.classList.add(mode);
  }

  function isGeminiVoiceEnabled() {
    return Boolean(state.voice.geminiKey && state.voice.geminiKey.trim().length > 10);
  }

  function isWeChatBrowser() {
    return /MicroMessenger/i.test(navigator.userAgent || '');
  }

  function refreshVoiceEngineUI() {
    const badge = $('voiceEngineBadge');
    const keyBtn = $('voiceKeyConfigBtn');
    const parseBtn = $('voiceScoreParseBtn');
    const wxBanner = $('wechatVoiceBanner');
    const aiOn = isGeminiVoiceEnabled();
    const inWeChat = isWeChatBrowser();

    if (wxBanner) {
      wxBanner.classList.toggle('hidden', !inWeChat);
    }
    if (badge) {
      if (aiOn) {
        badge.textContent = inWeChat
          ? `✨ 微信键盘语音 + Gemini AI`
          : `✨ Gemini AI（${state.voice.geminiModel}）`;
      } else {
        badge.textContent = inWeChat ? '微信键盘语音模式' : '浏览器识别（建议配 AI Key）';
      }
      badge.classList.toggle('ai', aiOn);
    }
    if (keyBtn) {
      keyBtn.textContent = aiOn ? '🔑 已配 AI Key' : '🔑 配置 AI Key';
    }
    if (parseBtn) {
      parseBtn.textContent = aiOn ? '✨ AI解析' : '解析';
    }
    refreshVoiceMicButtonLabel();
  }

  function formatRecSeconds(ms) {
    const sec = Math.max(0, Math.floor(ms / 1000));
    return `00:${String(sec).padStart(2, '0')}`;
  }

  function refreshVoiceMicButtonLabel() {
    const btn = $('voiceScoreMicBtn');
    const label = $('voiceScoreMicLabel');
    const cancelBtn = $('voiceCancelRecBtn');
    if (!label) return;

    const inWeChat = isWeChatBrowser();

    if (btn) {
      btn.disabled = state.voice.processing;
      btn.classList.toggle('listening', state.voice.listening);
      btn.classList.toggle('processing', state.voice.processing);
    }
    if (cancelBtn) {
      cancelBtn.classList.toggle('hidden', !state.voice.listening);
    }

    if (state.voice.processing) {
      label.textContent = 'Gemini 正在听音算分…';
    } else if (state.voice.listening) {
      if (isGeminiVoiceEnabled() && state.voice.recordStartedAt) {
        const elapsed = formatRecSeconds(Date.now() - state.voice.recordStartedAt);
        label.textContent = `录音中 ${elapsed} · 说完点此识别`;
      } else {
        label.textContent = '正在听…说完了点这里';
      }
    } else if (inWeChat) {
      label.textContent = state.voice.pending ? '键盘语音录下一家' : '点此用键盘语音记牌';
    } else if (state.voice.pending) {
      label.textContent = isGeminiVoiceEnabled() ? '继续录下一家（AI）' : '继续说下一家';
    } else {
      label.textContent = isGeminiVoiceEnabled() ? '点击录音记牌（AI）' : '点击说话记牌';
    }
  }

  function setVoiceListeningUI(active) {
    state.voice.listening = active;
    refreshVoiceMicButtonLabel();
  }

  function setVoiceProcessingUI(active) {
    state.voice.processing = active;
    refreshVoiceMicButtonLabel();
  }

  function clearVoicePreview() {
    state.voice.pending = null;
    const preview = $('voiceScorePreview');
    if (preview) preview.classList.add('hidden');
    refreshVoiceMicButtonLabel();
  }

  function renderVoicePreview() {
    const pending = state.voice.pending;
    const previewEl = $('voiceScorePreview');
    if (!previewEl) return;
    if (!pending) {
      previewEl.classList.add('hidden');
      refreshVoiceMicButtonLabel();
      return;
    }

    const sb = state.scoreboard;
    const sum = pending.deltas.reduce((a, b) => a + b, 0);
    const zeroIndices = pending.deltas
      .map((d, idx) => (d === 0 ? idx : -1))
      .filter((idx) => idx !== -1);

    $('voicePreviewSummary').textContent = pending.summary;

    const balEl = $('voicePreviewBalance');
    if (sum === 0) {
      balEl.textContent = '账目平衡 ✓';
      balEl.classList.remove('unbalanced');
    } else {
      balEl.textContent = `净差 ${formatSigned(sum)}`;
      balEl.classList.add('unbalanced');
    }

    $('voicePreviewPills').innerHTML = sb.players.map((p, idx) => {
      const d = pending.deltas[idx] || 0;
      const cls = d > 0 ? 'pos' : (d < 0 ? 'neg' : '');
      return `
        <div class="voice-delta-pill ${cls}">
          <span class="voice-delta-name">${escapeHtml(p.seat)} · ${escapeHtml(p.name)}</span>
          <div class="voice-delta-stepper">
            <button type="button" class="voice-step-btn" data-voice-step-idx="${idx}" data-voice-step="-1" aria-label="${escapeHtml(p.name)} 减1">−</button>
            <button type="button" class="voice-delta-num-btn" data-voice-flip-idx="${idx}" title="点击反转正负号">${formatSigned(d)}</button>
            <button type="button" class="voice-step-btn" data-voice-step-idx="${idx}" data-voice-step="1" aria-label="${escapeHtml(p.name)} 加1">+</button>
          </div>
        </div>
      `;
    }).join('');

    const hintEl = $('voicePreviewHint');
    if (pending.ambiguousUnsigned) {
      hintEl.textContent = '未听清「赢/输」，默认按正数记入；点数字可反转正负号，点 −/+ 可微调，也可点「继续录下一家」累加。';
    } else {
      hintEl.textContent = '点数字反转正负号，点 −/+ 微调张数；核对无误后点击「确认记入这一笔」。';
    }

    const autoBalBtn = $('voiceAutoBalanceBtn');
    if (sum !== 0 && zeroIndices.length === 1) {
      const targetIdx = zeroIndices[0];
      const targetPlayer = sb.players[targetIdx];
      autoBalBtn.textContent = `补齐 ${targetPlayer.name} (${formatSigned(-sum)})`;
      autoBalBtn.dataset.balanceIdx = String(targetIdx);
      autoBalBtn.classList.remove('hidden');
    } else {
      autoBalBtn.classList.add('hidden');
    }

    previewEl.classList.remove('hidden');
    refreshVoiceMicButtonLabel();
  }

  function commitVoicePending() {
    const pending = state.voice.pending;
    if (!pending) return;
    if (pending.deltas.every((d) => d === 0)) {
      showToast('四家变动都为 0，无需记入', true);
      return;
    }
    const minDelta = Math.min(...pending.deltas);
    const loserIdx = pending.loserForWheel !== null && pending.loserForWheel !== undefined
      ? pending.loserForWheel
      : (minDelta < 0 ? pending.deltas.indexOf(minDelta) : null);

    applyScoreEntry([...pending.deltas], pending.summary, loserIdx);
    clearVoicePreview();
    $('voiceScoreInput').value = '';
    setVoiceStatus('✅ 已记入账本！继续点击录音即可记下一笔。');
  }

  function applyParsedVoiceResult(res, { fromSpeech = false, allowMerge = false } = {}) {
    if (res.rawText) {
      $('voiceScoreInput').value = res.rawText;
    }

    if (res.error) {
      if (!allowMerge) clearVoicePreview();
      setVoiceStatus(`⚠️ ${res.error}`, 'error');
      return;
    }

    if (res.action === 'undo') {
      clearVoicePreview();
      if (state.scoreboard.ledger.length > 0) {
        $('scoreUndoBtn').click();
        $('voiceScoreInput').value = '';
        setVoiceStatus('↩️ 已通过语音撤销上一笔记牌。');
      } else {
        setVoiceStatus('当前还没有可撤销的记牌记录。', 'error');
      }
      return;
    }

    const touched = Array.isArray(res.touched)
      ? res.touched
      : res.deltas.map((d, i) => (d !== 0 ? i : -1)).filter((i) => i !== -1);

    const shouldMerge = allowMerge
      && state.voice.pending
      && res.mode === 'custom'
      && touched.length > 0
      && touched.length < 4;

    if (shouldMerge) {
      const mergedDeltas = [...state.voice.pending.deltas];
      touched.forEach((idx) => {
        mergedDeltas[idx] = res.deltas[idx];
      });
      const combinedRaw = [state.voice.pending.rawText, res.rawText].filter(Boolean).join('，');
      const shortSummary = combinedRaw.length > 28 ? `${combinedRaw.slice(0, 28)}…` : combinedRaw;
      const minDelta = Math.min(...mergedDeltas);
      state.voice.pending = {
        deltas: mergedDeltas,
        summary: `🎙️ 语音记牌：${shortSummary}`,
        loserForWheel: minDelta < 0 ? mergedDeltas.indexOf(minDelta) : null,
        rawText: combinedRaw,
        ambiguousUnsigned: Boolean(res.ambiguousUnsigned && state.voice.pending.ambiguousUnsigned)
      };
    } else {
      state.voice.pending = {
        deltas: [...res.deltas],
        summary: res.summary,
        loserForWheel: res.loserForWheel,
        rawText: res.rawText,
        ambiguousUnsigned: Boolean(res.ambiguousUnsigned)
      };
    }

    const sum = state.voice.pending.deltas.reduce((a, b) => a + b, 0);
    const nonZeroCount = state.voice.pending.deltas.filter((d) => d !== 0).length;
    if (fromSpeech && state.voice.autoCommit && !state.voice.pending.ambiguousUnsigned && sum === 0 && nonZeroCount >= 2) {
      commitVoicePending();
      return;
    }

    renderVoicePreview();
    setVoiceStatus(sum === 0
      ? '✨ 已算好四家加减（账目平衡），点击「确认记入这一笔」即可入账。'
      : `✨ 已识别（当前净差 ${formatSigned(sum)}），可点「继续录下一家」接着报，或点卡片微调/补齐。`
    );
  }

  function buildGeminiMahjongPrompt() {
    const players = state.scoreboard.players;
    return [
      '你是一位精通中国麻将算分的语音记牌助手。请仔细理解说话人在麻将桌上汇报的四家张数/分数增减，并严格输出 JSON（不要 markdown 代码块，不要任何多余文字）。',
      '',
      '当前四位玩家（固定数组索引 0~3）：',
      `0: 东家（当前昵称：${players[0].name}）`,
      `1: 南家（当前昵称：${players[1].name}）`,
      `2: 西家（当前昵称：${players[2].name}）`,
      `3: 北家（当前昵称：${players[3].name}）`,
      '',
      '规则与算分逻辑：',
      '1. 用户常说「张」「张牌」「分」「番」「筹码」，统一换算为整数 deltas（长度必须严格为 4，顺序为 [东, 南, 西, 北]）。',
      '2. 常见麻将说法：',
      '   - 逐家增减：「东家加1张，南家输3张，西家赢两张」=> [1, -3, 2, 0]；赢/加/收/得为正，输/减/扣/赔/付为负。',
      '   - 自摸/暗杠：「东家自摸3张」=> 东 +9，其余三家各 -3 => [9, -3, -3, -3]（若明确说「共收6张/总共6张」则东 +6，其余各 -2）。',
      '   - 点炮/明杠/给牌：「南家点炮东家4张」「东家胡南家4张」「南家给东家4张」=> [4, -4, 0, 0]。',
      '   - 赢家+三家记张：「东家胡了，南家记2张，西家记3张，北家记1张」=> 南 -2、西 -3、北 -1、东自动汇总 +6 => [6, -2, -3, -1]。',
      '   - 炸胡/包牌：「南家炸胡，其余三家各2张」=> [2, -6, 2, 2]。',
      '   - 若用户说「撤销」「撤回」「撤销上一笔」，返回 action: "undo"。',
      '3. 若音频听不清、静音或与麻将记牌无关，返回 action: "error" 并在 error 中用简短中文说明原因。',
      '',
      '严格返回 JSON 对象：',
      '{"action":"score"|"undo"|"error","transcript":"准确中文原话","deltas":[0,0,0,0],"summary":"简短中文摘要（20字内）","loserIdx":null或0到3,"error":""}'
    ].join('\n');
  }

  function extractJsonObject(text) {
    const cleaned = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    try {
      return JSON.parse(cleaned);
    } catch (_) {
      const m = cleaned.match(/\{[\s\S]*\}/);
      if (m) return JSON.parse(m[0]);
      throw new Error('AI 返回格式无法解析');
    }
  }

  async function callGeminiVoiceScore({ base64Audio = null, mimeType = null, rawText = null }) {
    const apiKey = state.voice.geminiKey.trim();
    const model = state.voice.geminiModel || 'gemini-3.5-flash-lite';
    if (!apiKey) {
      return { error: '请先配置 Gemini API Key' };
    }

    const parts = [{ text: buildGeminiMahjongPrompt() }];
    if (base64Audio && mimeType) {
      parts.push({
        inlineData: {
          mimeType,
          data: base64Audio
        }
      });
    } else if (rawText) {
      parts.push({
        text: `以下是可能包含错别字或同音字的中文语音转写文本，请按中文读音与麻将语境还原并计算：\n${rawText}`
      });
    } else {
      return { error: '没有可发送的音频或文本' };
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.1
        }
      })
    });

    if (!resp.ok) {
      let errMsg = `HTTP ${resp.status}`;
      try {
        const errJson = await resp.json();
        if (errJson && errJson.error && errJson.error.message) {
          errMsg = errJson.error.message;
        }
      } catch (_) {}
      if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
        return { error: `Gemini API Key 无效或无权限（${errMsg}），请点「🔑 配置 AI Key」检查` };
      }
      if (resp.status === 429) {
        return { error: 'Gemini 调用触发频率限制，请稍等几秒再试' };
      }
      return { error: `Gemini 识别失败：${errMsg}` };
    }

    const data = await resp.json();
    const candidateText = data
      && data.candidates
      && data.candidates[0]
      && data.candidates[0].content
      && data.candidates[0].content.parts
      && data.candidates[0].content.parts.map((p) => p.text || '').join('');

    if (!candidateText) {
      return { error: 'Gemini 未返回有效内容，请重新录一次' };
    }

    const parsed = extractJsonObject(candidateText);
    const transcript = String(parsed.transcript || rawText || '').trim();

    if (parsed.action === 'undo') {
      return { action: 'undo', rawText: transcript || '撤销上一笔', summary: '🎙️ AI 语音指令：撤销上一笔' };
    }
    if (parsed.action === 'error') {
      return { error: parsed.error || '未能听清记牌内容，请再说一遍', rawText: transcript };
    }

    const rawDeltas = Array.isArray(parsed.deltas) ? parsed.deltas : [];
    const deltas = [0, 1, 2, 3].map((i) => Math.trunc(Number(rawDeltas[i] || 0)));
    if (deltas.every((d) => d === 0)) {
      return { error: parsed.error || '听到了内容但没有识别出有效加减张数，请再说一次', rawText: transcript };
    }

    const touched = deltas.map((d, i) => (d !== 0 ? i : -1)).filter((i) => i !== -1);
    const minDelta = Math.min(...deltas);
    const loserIdx = (typeof parsed.loserIdx === 'number' && parsed.loserIdx >= 0 && parsed.loserIdx <= 3)
      ? parsed.loserIdx
      : (minDelta < 0 ? deltas.indexOf(minDelta) : null);
    const sumText = String(parsed.summary || transcript || '语音记牌').trim();

    return {
      action: 'score',
      mode: touched.length >= 2 && deltas.reduce((a, b) => a + b, 0) === 0 ? 'ai_full' : 'custom',
      rawText: transcript,
      deltas,
      touched,
      loserForWheel: loserIdx,
      ambiguousUnsigned: false,
      summary: `✨ ${sumText}`
    };
  }

  function getBestAudioMimeType() {
    if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
      return '';
    }
    const candidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/ogg;codecs=opus',
      'audio/ogg'
    ];
    for (const type of candidates) {
      if (MediaRecorder.isTypeSupported(type)) return type;
    }
    return '';
  }

  function stripMimeCodecs(mime) {
    const base = String(mime || '').split(';')[0].trim().toLowerCase();
    if (base === 'audio/webm' || base === 'audio/mp4' || base === 'audio/ogg' || base === 'audio/wav' || base === 'audio/mpeg' || base === 'audio/aac') {
      return base;
    }
    return 'audio/webm';
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const str = String(reader.result || '');
        const commaIdx = str.indexOf(',');
        resolve(commaIdx >= 0 ? str.slice(commaIdx + 1) : str);
      };
      reader.onerror = () => reject(new Error('音频编码失败'));
      reader.readAsDataURL(blob);
    });
  }

  function stopMediaTracks() {
    if (state.voice.mediaStream) {
      try {
        state.voice.mediaStream.getTracks().forEach((t) => t.stop());
      } catch (_) {}
      state.voice.mediaStream = null;
    }
  }

  async function startGeminiAudioRecording() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast('当前浏览器不支持录音接口，请使用 Chrome / Safari 或右侧文本输入框', true);
      setVoiceStatus('⚠️ 当前浏览器不支持 MediaRecorder 录音，可点击右侧输入框配合手机键盘语音转文字使用。', 'error');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      state.voice.mediaStream = stream;
      state.voice.audioChunks = [];
      state.voice.recordCanceled = false;

      const mimeType = getBestAudioMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      state.voice.mediaRecorder = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          state.voice.audioChunks.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        clearVoiceRecTimer();
        stopMediaTracks();
        const durationMs = Date.now() - state.voice.recordStartedAt;
        const wasCanceled = state.voice.recordCanceled;
        const chunks = state.voice.audioChunks;
        state.voice.mediaRecorder = null;
        state.voice.audioChunks = [];
        setVoiceListeningUI(false);

        if (wasCanceled) {
          setVoiceStatus('已取消录音。');
          return;
        }
        if (durationMs < 350 || chunks.length === 0) {
          setVoiceStatus('⚠️ 录音时间太短，请按一下开始说话，说完再点结束。', 'error');
          return;
        }

        const finalMime = stripMimeCodecs(recorder.mimeType || mimeType || 'audio/webm');
        const audioBlob = new Blob(chunks, { type: finalMime });

        setVoiceProcessingUI(true);
        setVoiceStatus('⏳ 正在把录音发给 Gemini AI 听音算分…');

        try {
          const base64Audio = await blobToBase64(audioBlob);
          const result = await callGeminiVoiceScore({ base64Audio, mimeType: finalMime });
          applyParsedVoiceResult(result, { fromSpeech: true, allowMerge: Boolean(state.voice.pending) });
        } catch (err) {
          setVoiceStatus(`⚠️ Gemini 听音请求失败：${err.message}`, 'error');
        } finally {
          setVoiceProcessingUI(false);
        }
      };

      state.voice.recordStartedAt = Date.now();
      recorder.start();
      setVoiceListeningUI(true);
      setVoiceStatus('🎙️ 正在录音（Gemini AI 听音）…可一口气报完四家，说完点击红色按钮立刻识别！', 'listening');

      clearVoiceRecTimer();
      voiceRecTimer = setInterval(() => {
        if (!state.voice.listening) {
          clearVoiceRecTimer();
          return;
        }
        refreshVoiceMicButtonLabel();
        if (Date.now() - state.voice.recordStartedAt >= MAX_AI_RECORD_MS) {
          stopGeminiAudioRecording(false);
        }
      }, 300);
    } catch (err) {
      stopMediaTracks();
      setVoiceListeningUI(false);
      if (err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
        setVoiceStatus('⚠️ 麦克风权限被拒绝，请在浏览器地址栏允许麦克风访问后重试。', 'error');
      } else {
        setVoiceStatus(`⚠️ 无法启动麦克风：${err.message}`, 'error');
      }
    }
  }

  function stopGeminiAudioRecording(cancel = false) {
    state.voice.recordCanceled = Boolean(cancel);
    clearVoiceRecTimer();
    if (state.voice.mediaRecorder && state.voice.mediaRecorder.state !== 'inactive') {
      try {
        state.voice.mediaRecorder.stop();
      } catch (_) {
        stopMediaTracks();
        setVoiceListeningUI(false);
      }
    } else {
      stopMediaTracks();
      setVoiceListeningUI(false);
    }
  }

  async function handleVoiceText(rawTextOrCandidates, { fromSpeech = false, allowMerge = false, preferAI = false } = {}) {
    const candidates = Array.isArray(rawTextOrCandidates)
      ? rawTextOrCandidates.map((s) => String(s || '').trim()).filter(Boolean)
      : [String(rawTextOrCandidates || '').trim()].filter(Boolean);

    if (candidates.length === 0) {
      if (!allowMerge) clearVoicePreview();
      setVoiceStatus('请先说出或输入记牌内容，例如「东家加1张，南家输3张，西家赢2张」。', 'error');
      return;
    }

    if (!window.QueqianVoiceParser) {
      setVoiceStatus('语音解析模块未加载，请刷新页面重试。', 'error');
      return;
    }

    const localRes = window.QueqianVoiceParser.parseBestAlternative
      ? window.QueqianVoiceParser.parseBestAlternative(candidates, state.scoreboard.players)
      : window.QueqianVoiceParser.parseVoiceScoreCommand(candidates[0], state.scoreboard.players);

    // When Gemini Key is configured: use Gemini directly if preferAI is requested (e.g. WeChat keyboard dictation)
    // or if local parser errored / saw ambiguous signs.
    if (isGeminiVoiceEnabled() && (preferAI || localRes.error || localRes.ambiguousUnsigned)) {
      setVoiceProcessingUI(true);
      setVoiceStatus('⏳ 正在用 Gemini AI 智能理解并算分…');
      try {
        const aiRes = await callGeminiVoiceScore({ rawText: candidates[0] });
        applyParsedVoiceResult(aiRes, { fromSpeech, allowMerge });
      } catch (err) {
        applyParsedVoiceResult(localRes, { fromSpeech, allowMerge });
      } finally {
        setVoiceProcessingUI(false);
      }
      return;
    }

    applyParsedVoiceResult(localRes, { fromSpeech, allowMerge });
  }

  function initVoiceScore() {
    try {
      state.voice.autoCommit = localStorage.getItem(STORAGE_KEYS.voiceAutoCommit) === '1';
      state.voice.geminiKey = localStorage.getItem(STORAGE_KEYS.geminiApiKey) || '';
      let savedModel = localStorage.getItem(STORAGE_KEYS.geminiModel) || 'gemini-3.5-flash-lite';
      if (savedModel === 'gemini-2.5-flash' || savedModel === 'gemini-2.5-flash-lite') {
        savedModel = 'gemini-3.5-flash-lite';
        localStorage.setItem(STORAGE_KEYS.geminiModel, savedModel);
      }
      state.voice.geminiModel = savedModel;
    } catch (_) {
      state.voice.autoCommit = false;
    }

    const toggle = $('voiceAutoCommitToggle');
    if (toggle) toggle.checked = state.voice.autoCommit;
    const keyInput = $('voiceGeminiKeyInput');
    if (keyInput) keyInput.value = state.voice.geminiKey;
    const modelSel = $('voiceGeminiModelSelect');
    if (modelSel) modelSel.value = state.voice.geminiModel;

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    state.voice.supported = Boolean(SpeechRecognition);

    if (SpeechRecognition) {
      const rec = new SpeechRecognition();
      rec.lang = 'zh-CN';
      rec.interimResults = true;
      rec.continuous = true;
      rec.maxAlternatives = 5;

      let sessionSegments = [];
      let latestInterim = '';

      function buildCombinedCandidates() {
        if (sessionSegments.length === 0) {
          return latestInterim ? [latestInterim] : [];
        }
        const primary = sessionSegments.map((alts) => alts[0]).join('，');
        const set = new Set([primary]);
        sessionSegments.forEach((alts, segIdx) => {
          for (let k = 1; k < Math.min(alts.length, 5); k++) {
            const combo = sessionSegments.map((a, i) => (i === segIdx ? alts[k] : a[0])).join('，');
            set.add(combo);
          }
        });
        if (latestInterim) {
          set.add(`${primary}，${latestInterim}`);
        }
        return Array.from(set);
      }

      rec.onstart = () => {
        sessionSegments = [];
        latestInterim = '';
        state.voice.finalizedInSession = false;
        clearVoiceSilenceTimer();
        setVoiceListeningUI(true);
        setVoiceStatus('🎙️ 正在聆听（浏览器自带识别）…停顿 2.5 秒自动结束；建议点右上角「🔑 配置 AI Key」大幅提升准确率', 'listening');
      };

      rec.onresult = (event) => {
        clearVoiceSilenceTimer();
        latestInterim = '';
        const rebuiltFinals = [];
        for (let i = 0; i < event.results.length; i++) {
          const resObj = event.results[i];
          if (resObj.isFinal) {
            const alts = [];
            for (let a = 0; a < resObj.length; a++) {
              const t = String(resObj[a].transcript || '').trim();
              if (t && !alts.includes(t)) alts.push(t);
            }
            if (alts.length > 0) rebuiltFinals.push(alts);
          } else {
            latestInterim += String(resObj[0].transcript || '');
          }
        }
        sessionSegments = rebuiltFinals;
        latestInterim = latestInterim.trim();

        const display = [
          sessionSegments.map((a) => a[0]).join('，'),
          latestInterim
        ].filter(Boolean).join(' ');
        if (display) {
          $('voiceScoreInput').value = display;
        }

        voiceSilenceTimer = setTimeout(() => {
          if (state.voice.listening) {
            try {
              rec.stop();
            } catch (_) {}
          }
        }, 2500);
      };

      rec.onerror = (event) => {
        clearVoiceSilenceTimer();
        setVoiceListeningUI(false);
        const code = event.error;
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setVoiceStatus('⚠️ 麦克风权限被拒绝，请在浏览器允许麦克风权限。', 'error');
        } else if (code === 'no-speech') {
          setVoiceStatus('⚠️ 没有检测到语音输入，请靠近麦克风重试。', 'error');
        } else if (code === 'aborted') {
          setVoiceStatus('已停止收音。');
        } else {
          setVoiceStatus(`⚠️ 语音识别异常（${code}），建议配置 Gemini AI Key 直接听音。`, 'error');
        }
      };

      rec.onend = () => {
        clearVoiceSilenceTimer();
        const wasListening = state.voice.listening;
        setVoiceListeningUI(false);
        if (!wasListening) return;

        const candidates = buildCombinedCandidates();
        const fallbackText = $('voiceScoreInput').value.trim();
        if (candidates.length > 0) {
          handleVoiceText(candidates, { fromSpeech: true, allowMerge: Boolean(state.voice.pending) });
        } else if (fallbackText) {
          handleVoiceText(fallbackText, { fromSpeech: true, allowMerge: Boolean(state.voice.pending) });
        }
      };

      state.voice.recognition = rec;
    }

    refreshVoiceEngineUI();
    if (isWeChatBrowser()) {
      setVoiceStatus(isGeminiVoiceEnabled()
        ? '✨ 微信模式已就绪：点击输入框并按手机键盘 🎙️ 麦克风键直接说话，说完停顿 1 秒自动交由 Gemini AI 算分！'
        : '📱 微信模式：点击输入框并按手机键盘 🎙️ 麦克风键直接说话（停顿 1 秒自动解析）；配 Gemini Key 可更精准。');
    } else if (isGeminiVoiceEnabled()) {
      setVoiceStatus('✨ 已启用 Gemini AI 听音模式！点「点击录音记牌（AI）」直接说四家增减张数，说完再点一下即可自动算分。');
    } else {
      setVoiceStatus('提示：点右上角「🔑 配置 AI Key」填入免费 Gemini Key，即可直接 AI 听音算分，告别浏览器错别字！');
    }
  }

  function toggleVoiceListening() {
    if (state.voice.processing) return;

    // WeChat in-app WebView blocks getUserMedia/SpeechRecognition — guide directly to keyboard dictation!
    if (isWeChatBrowser()) {
      const inp = $('voiceScoreInput');
      if (inp) {
        inp.value = '';
        inp.focus();
      }
      setVoiceStatus('🎙️ 请按手机输入法键盘上的「麦克风语音键」说话，说完停顿 1 秒自动算分！（如需网页直录，请点微信右上角 ··· 在默认浏览器打开）', 'listening');
      showToast('请点击手机键盘上的 🎙️ 麦克风键直接说话');
      return;
    }

    // Prefer Gemini AI direct audio recording when key is configured
    if (isGeminiVoiceEnabled()) {
      if (state.voice.listening) {
        stopGeminiAudioRecording(false);
      } else {
        startGeminiAudioRecording();
      }
      return;
    }

    // Fallback to browser Web Speech API
    if (!state.voice.supported || !state.voice.recognition) {
      $('voiceKeyPanel').classList.remove('hidden');
      showToast('当前浏览器不支持原生识别，请配置 Gemini AI Key 启用通用录音听音', true);
      return;
    }
    if (state.voice.listening) {
      clearVoiceSilenceTimer();
      try {
        state.voice.recognition.stop();
      } catch (_) {
        setVoiceListeningUI(false);
      }
    } else {
      try {
        $('voiceScoreInput').value = '';
        state.voice.recognition.start();
      } catch (err) {
        setVoiceListeningUI(false);
        setVoiceStatus(`⚠️ 无法启动麦克风：${err.message}`, 'error');
      }
    }
  }

  function cancelVoiceListening() {
    if (!state.voice.listening) return;
    if (state.voice.mediaRecorder) {
      stopGeminiAudioRecording(true);
    } else if (state.voice.recognition) {
      clearVoiceSilenceTimer();
      setVoiceListeningUI(false);
      try {
        state.voice.recognition.abort();
      } catch (_) {}
      setVoiceStatus('已取消录音。');
    }
  }

  // ---------------- Canvas Roulette Wheel ----------------
  function renderWheelTargets() {
    const sb = state.scoreboard;
    const pills = [
      { key: 'all', label: '🎲 全桌/待定' },
      ...sb.players.map((p, idx) => ({ key: String(idx), label: `${p.seat}·${p.name}` }))
    ];
    $('wheelTargetPills').innerHTML = pills.map((item) => `
      <button type="button" class="target-pill ${String(state.wheel.targetIdx) === item.key ? 'active' : ''}" data-wheel-target="${escapeHtml(item.key)}">
        ${escapeHtml(item.label)}
      </button>
    `).join('');
  }

  function getWheelTargetLabel() {
    if (state.wheel.targetIdx === 'all') return '本轮受罚者';
    const p = state.scoreboard.players[Number(state.wheel.targetIdx)];
    return formatPlayerTag(p);
  }

  function renderWheelUI() {
    document.querySelectorAll('[data-wheel-preset]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.wheelPreset === state.wheel.preset);
    });
    renderWheelTargets();

    const items = getActiveWheelItems();
    $('wheelSliceCount').textContent = `${items.length} 项`;
    $('wheelItemsList').innerHTML = items.map((label, idx) => `
      <span class="wheel-chip">
        <span>${escapeHtml(label)}</span>
        ${items.length > 2 ? `<button type="button" class="wheel-chip-del" data-del-wheel-idx="${idx}" title="删除此项">✕</button>` : ''}
      </span>
    `).join('');

    // Result box
    const resBox = $('wheelResultBox');
    if (state.wheel.lastResult) {
      resBox.innerHTML = `
        <div class="wheel-result-who">🎯 ${escapeHtml(state.wheel.lastResult.who)} 抽中惩罚：</div>
        <div class="wheel-result-text">${escapeHtml(state.wheel.lastResult.text)}</div>
      `;
    } else {
      resBox.innerHTML = '<div class="wheel-result-placeholder">点击转盘中心「转」或下方按钮，看看谁中招！</div>';
    }

    // History
    $('wheelHistoryCount').textContent = `${state.wheel.history.length} 次`;
    const histEl = $('wheelHistoryList');
    if (state.wheel.history.length === 0) {
      histEl.innerHTML = '<div class="empty-inline">还没转过，先来一发试试手气！</div>';
    } else {
      histEl.innerHTML = state.wheel.history.map((h) => `
        <div class="history-item">
          <div>
            <span class="stamp-badge stamp-crimson" style="margin-right:6px;">${escapeHtml(h.who)}</span>
            <span class="history-text">${escapeHtml(h.text)}</span>
          </div>
          <span class="history-meta">${formatTime(h.at)}</span>
        </div>
      `).join('');
    }

    drawPenaltyWheel();
  }

  function drawPenaltyWheel() {
    const canvas = $('penaltyWheelCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const items = getActiveWheelItems();
    const n = items.length;
    if (n === 0) return;

    // High-DPI scaling
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = 320;
    if (canvas.width !== size * dpr || canvas.height !== size * dpr) {
      canvas.width = size * dpr;
      canvas.height = size * dpr;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    const cx = size / 2;
    const cy = size / 2;
    const r = size / 2 - 4;

    ctx.clearRect(0, 0, size, size);

    const sliceAngle = (2 * Math.PI) / n;
    for (let i = 0; i < n; i++) {
      const start = state.wheel.rotation + i * sliceAngle;
      const end = start + sliceAngle;
      const palette = WHEEL_COLORS[i % WHEEL_COLORS.length];

      // Slice fill
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, start, end);
      ctx.closePath();
      ctx.fillStyle = palette.bg;
      ctx.fill();
      ctx.strokeStyle = 'rgba(180, 130, 36, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Rim peg dot
      const pegX = cx + Math.cos(start) * (r - 6);
      const pegY = cy + Math.sin(start) * (r - 6);
      ctx.beginPath();
      ctx.arc(pegX, pegY, 3, 0, 2 * Math.PI);
      ctx.fillStyle = '#f8df9d';
      ctx.fill();

      // Label text along radial bisector
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(start + sliceAngle / 2);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = palette.text;
      const fontSize = n > 10 ? 11 : (n > 8 ? 12 : 13);
      ctx.font = `700 ${fontSize}px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`;

      const rawLabel = items[i];
      const maxChars = n > 9 ? 8 : 9;
      const displayLabel = rawLabel.length > maxChars ? `${rawLabel.slice(0, maxChars - 1)}…` : rawLabel;
      ctx.fillText(displayLabel, r - 15, 0);
      ctx.restore();
    }

    // Inner subtle ring
    ctx.beginPath();
    ctx.arc(cx, cy, 36, 0, 2 * Math.PI);
    ctx.fillStyle = 'rgba(20, 56, 44, 0.25)';
    ctx.fill();

    ctx.restore();
  }

  function getWheelSliceAtPointer(rotation, n) {
    const sliceAngle = (2 * Math.PI) / n;
    const rel = (((-Math.PI / 2 - rotation) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    return Math.floor(rel / sliceAngle) % n;
  }

  function spinPenaltyWheel() {
    if (state.wheel.spinning) return;
    const items = getActiveWheelItems();
    const n = items.length;
    if (n < 2) {
      showToast('转盘至少需要 2 个选项', true);
      return;
    }

    state.wheel.spinning = true;
    $('spinWheelBtn').disabled = true;
    $('wheelHubBtn').disabled = true;

    const sliceAngle = (2 * Math.PI) / n;
    const targetIdx = Math.floor(Math.random() * n);
    // Land safely inside target slice (20%..80% of slice width)
    const jitter = (0.2 + Math.random() * 0.6) * sliceAngle;
    const desiredFinalMod = (((-Math.PI / 2 - (targetIdx * sliceAngle + jitter)) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    const currentMod = ((state.wheel.rotation % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    let deltaMod = desiredFinalMod - currentMod;
    if (deltaMod <= 0) deltaMod += 2 * Math.PI;

    const extraTurns = (5 + Math.floor(Math.random() * 3)) * 2 * Math.PI;
    const startRot = state.wheel.rotation;
    const totalDelta = extraTurns + deltaMod;
    const duration = 4200;
    const startTime = performance.now();

    let lastSliceIdx = getWheelSliceAtPointer(startRot, n);
    const pointerEl = $('wheelPointer');

    function frame(now) {
      const t = Math.min(1, (now - startTime) / duration);
      // Quintic ease-out for realistic weighted wheel deceleration
      const eased = 1 - Math.pow(1 - t, 4.2);
      state.wheel.rotation = startRot + totalDelta * eased;
      drawPenaltyWheel();

      const curSlice = getWheelSliceAtPointer(state.wheel.rotation, n);
      if (curSlice !== lastSliceIdx) {
        lastSliceIdx = curSlice;
        playTileSound('tick');
        if (pointerEl) {
          pointerEl.classList.add('tick');
          setTimeout(() => pointerEl.classList.remove('tick'), 65);
        }
      }

      if (t < 1) {
        requestAnimationFrame(frame);
      } else {
        state.wheel.spinning = false;
        $('spinWheelBtn').disabled = false;
        $('wheelHubBtn').disabled = false;

        const landedIdx = getWheelSliceAtPointer(state.wheel.rotation, n);
        const landedText = items[landedIdx];
        const who = getWheelTargetLabel();
        state.wheel.lastResult = { who, text: landedText, at: new Date().toISOString() };
        state.wheel.history.unshift(state.wheel.lastResult);
        state.wheel.history = state.wheel.history.slice(0, 30);
        saveWheel();
        playTileSound('win');
        renderWheelUI();
        showToast(`🎯 ${who} 转中：${landedText}`);
      }
    }

    requestAnimationFrame(frame);
  }

  function renderAll() {
    renderSolo();
    renderRoom();
    renderLibrary();
    renderScoreboard();
    renderWheelUI();
  }

  // ---------------- Event Wiring ----------------
  function bindEvents() {
    // Top tabs
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Sound toggle
    $('soundToggleBtn').addEventListener('click', () => {
      state.soundEnabled = !state.soundEnabled;
      $('soundToggleBtn').textContent = state.soundEnabled ? '🔊' : '🔇';
      showToast(state.soundEnabled ? '音效已开启' : '音效已静音');
    });

    // Solo pack pills
    $('soloPackPills').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-solo-pack]');
      if (!btn) return;
      const id = btn.dataset.soloPack;
      if (state.soloSelectedPacks.has(id)) {
        if (state.soloSelectedPacks.size === 1) {
          showToast('请至少保留一个规则包', true);
          return;
        }
        state.soloSelectedPacks.delete(id);
      } else {
        state.soloSelectedPacks.add(id);
      }
      renderSolo();
    });

    // Solo mode toggle (single / four)
    document.querySelectorAll('[data-solo-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.soloMode = btn.dataset.soloMode;
        document.querySelectorAll('[data-solo-mode]').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
        renderSolo();
      });
    });

    // Solo draw one
    $('soloDrawOneBtn').addEventListener('click', () => {
      const picked = drawFromSoloPool(1);
      if (!picked) return;
      state.soloCurrentRule = picked[0];
      state.soloCovered = false;
      pushSoloHistory(picked[0], '单抽');
      playTileSound(picked[0].isGlobal ? 'global' : 'draw');
      renderSolo();
    });

    // Solo cover/reveal
    $('soloToggleCoverBtn').addEventListener('click', () => {
      state.soloCovered = !state.soloCovered;
      playTileSound('flip');
      renderSolo();
    });

    $('soloSlipStage').addEventListener('click', (e) => {
      if (e.target.closest('#soloRevealCoverCard')) {
        state.soloCovered = false;
        playTileSound('flip');
        renderSolo();
      }
    });

    // Solo copy
    $('soloCopyBtn').addEventListener('click', async () => {
      if (!state.soloCurrentRule) return;
      try {
        await navigator.clipboard.writeText(state.soloCurrentRule.text);
        showToast('规则已复制，可直接发到微信群！');
      } catch (_) {
        showToast('复制失败，请手动选中复制', true);
      }
    });

    // Solo deal four
    $('soloDealFourBtn').addEventListener('click', () => {
      const picked = drawFromSoloPool(4);
      if (!picked) return;
      state.soloFourSeats = SEAT_NAMES.map((seat, idx) => ({
        seat,
        rule: picked[idx],
        open: false
      }));
      picked.forEach((r, idx) => pushSoloHistory(r, `${SEAT_NAMES[idx]}家`));
      playTileSound('draw');
      showToast('已为东/南/西/北四家发好私密纸条，各自点击掀开查看！');
      renderSolo();
    });

    $('soloFourGrid').addEventListener('click', (e) => {
      const card = e.target.closest('[data-seat-idx]');
      if (!card) return;
      const idx = Number(card.dataset.seatIdx);
      const seat = state.soloFourSeats[idx];
      if (!seat || !seat.rule) return;
      seat.open = !seat.open;
      playTileSound('flip');
      renderSolo();
    });

    $('soloCoverAllBtn').addEventListener('click', () => {
      state.soloFourSeats.forEach((s) => { s.open = false; });
      renderSolo();
    });

    $('soloRevealAllBtn').addEventListener('click', () => {
      state.soloFourSeats.forEach((s) => { if (s.rule) s.open = true; });
      playTileSound('flip');
      renderSolo();
    });

    $('soloReshuffleBtn').addEventListener('click', () => {
      state.soloUsedIds.clear();
      playTileSound('draw');
      showToast('已洗签！所有已启用规则已放回签筒');
      renderSolo();
    });

    $('soloClearHistoryBtn').addEventListener('click', () => {
      state.soloHistory = [];
      try { localStorage.removeItem(STORAGE_KEYS.soloHistory); } catch (_) {}
      renderSolo();
    });

    // ---------------- Room Events ----------------
    $('createRoomForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const nickname = $('hostNickname').value.trim();
      const activePacks = Array.from(document.querySelectorAll('#createRoomPacks input:checked'))
        .map((el) => el.value);
      if (activePacks.length === 0) {
        showToast('请至少勾选一个规则包', true);
        return;
      }
      try {
        localStorage.setItem(STORAGE_KEYS.nickname, nickname);
        const data = await apiFetch('/api/rooms', {
          method: 'POST',
          body: JSON.stringify({ nickname, activePacks })
        });
        enterRoom(data.room.code, data.playerId, data.room);
        showToast(`房间 ${data.room.code} 创建成功！`);
      } catch (err) {
        showToast(err.message, true);
      }
    });

    $('joinRoomForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const code = $('joinRoomCode').value.trim();
      const nickname = $('playerNickname').value.trim();
      try {
        localStorage.setItem(STORAGE_KEYS.nickname, nickname);
        const data = await apiFetch(`/api/rooms/${encodeURIComponent(code)}/join`, {
          method: 'POST',
          body: JSON.stringify({ nickname })
        });
        enterRoom(data.room.code, data.playerId, data.room);
        showToast(`已入座 ${data.room.code} 号牌桌！`);
      } catch (err) {
        showToast(err.message, true);
      }
    });

    $('leaveRoomBtn').addEventListener('click', leaveRoom);

    $('roomPrivacyToggleBtn').addEventListener('click', () => {
      state.roomCovered = !state.roomCovered;
      playTileSound('flip');
      renderRoom();
    });

    $('mySlipContainer').addEventListener('click', (e) => {
      if (e.target.closest('#roomRevealCoverCard')) {
        state.roomCovered = false;
        playTileSound('flip');
        renderRoom();
      }
    });

    $('mySlipActions').addEventListener('click', async (e) => {
      const btn = e.target.closest('button');
      if (!btn || !state.roomCode || !state.playerId) return;
      try {
        if (btn.id === 'triggerGlobalBtn') {
          await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/trigger-global`, {
            method: 'POST',
            body: JSON.stringify({ playerId: state.playerId })
          });
        } else if (btn.id === 'revealMySlipBtn') {
          await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/reveal`, {
            method: 'POST',
            body: JSON.stringify({ playerId: state.playerId })
          });
          showToast('已向全桌公开你的纸条');
        } else if (btn.id === 'redrawMySlipBtn') {
          await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/redraw`, {
            method: 'POST',
            body: JSON.stringify({ playerId: state.playerId })
          });
          state.roomCovered = false;
          playTileSound('draw');
          showToast('已为你重新摸了一张新纸条！');
        }
      } catch (err) {
        showToast(err.message, true);
      }
    });

    $('hostDealBtn').addEventListener('click', async () => {
      if (!state.roomCode || !state.playerId) return;
      try {
        await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/deal`, {
          method: 'POST',
          body: JSON.stringify({ playerId: state.playerId })
        });
      } catch (err) {
        showToast(err.message, true);
      }
    });

    $('hostReshuffleBtn').addEventListener('click', async () => {
      if (!state.roomCode || !state.playerId) return;
      try {
        await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/reshuffle`, {
          method: 'POST',
          body: JSON.stringify({ playerId: state.playerId })
        });
        showToast('全桌签筒已洗签重置');
      } catch (err) {
        showToast(err.message, true);
      }
    });

    $('hostRoomPackPills').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-host-pack]');
      if (!btn || !state.room) return;
      const id = btn.dataset.hostPack;
      const set = new Set(state.room.activePacks || []);
      if (set.has(id)) {
        if (set.size === 1) {
          showToast('至少需要保留一个规则包', true);
          return;
        }
        set.delete(id);
      } else {
        set.add(id);
      }
      try {
        await apiFetch(`/api/rooms/${encodeURIComponent(state.roomCode)}/packs`, {
          method: 'POST',
          body: JSON.stringify({ playerId: state.playerId, activePacks: Array.from(set) })
        });
      } catch (err) {
        showToast(err.message, true);
      }
    });

    // QR Modal
    $('openQrModalBtn').addEventListener('click', () => {
      if (!state.roomCode) return;
      const base = state.networkInfo.shareBaseUrl || window.location.origin;
      const shareUrl = `${base}/?room=${encodeURIComponent(state.roomCode)}`;
      $('qrRoomCodeText').textContent = state.roomCode;
      $('qrShareUrlInput').value = shareUrl;
      $('qrCodeImg').src = `/api/qr?url=${encodeURIComponent(shareUrl)}`;
      $('qrNetworkHint').textContent = state.networkInfo.isLocalhost && state.networkInfo.lanIps.length > 0
        ? `已自动切换为局域网地址 (${state.networkInfo.lanIps[0]})，手机连同一 Wi-Fi 即可直接扫码加入！`
        : '牌友扫码或打开链接即可直接上桌，无需下载 App。';
      $('qrModal').classList.remove('hidden');
    });

    $('closeQrModalBtn').addEventListener('click', () => $('qrModal').classList.add('hidden'));
    $('qrModal').addEventListener('click', (e) => {
      if (e.target === $('qrModal')) $('qrModal').classList.add('hidden');
    });

    $('copyQrLinkBtn').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText($('qrShareUrlInput').value);
        showToast('邀请链接已复制，快发给牌友吧！');
      } catch (_) {
        $('qrShareUrlInput').select();
        showToast('请手动复制输入框链接');
      }
    });

    // ---------------- Library Events ----------------
    document.querySelectorAll('[data-add-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.addMode;
        document.querySelectorAll('[data-add-mode]').forEach((b) => b.classList.toggle('active', b === btn));
        $('addSingleRuleForm').classList.toggle('hidden', mode !== 'single');
        $('addBatchRuleForm').classList.toggle('hidden', mode !== 'batch');
      });
    });

    $('newRuleCategory').addEventListener('change', (e) => {
      if (e.target.value === 'global') {
        $('newRuleIsGlobal').checked = true;
      }
    });

    $('addSingleRuleForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const data = await apiFetch('/api/rules', {
          method: 'POST',
          body: JSON.stringify({
            text: $('newRuleText').value,
            category: $('newRuleCategory').value,
            tip: $('newRuleTip').value,
            isGlobal: $('newRuleIsGlobal').checked
          })
        });
        state.rules = data.rules;
        $('newRuleText').value = '';
        $('newRuleTip').value = '';
        $('newRuleIsGlobal').checked = false;
        showToast('自定义纸条已加入规则库！');
        renderAll();
      } catch (err) {
        showToast(err.message, true);
      }
    });

    $('addBatchRuleForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const data = await apiFetch('/api/rules/batch', {
          method: 'POST',
          body: JSON.stringify({
            rawText: $('batchRuleText').value,
            category: $('batchRuleCategory').value
          })
        });
        state.rules = data.rules;
        $('batchRuleText').value = '';
        showToast(`成功批量导入 ${data.addedCount} 条规则！`);
        renderAll();
      } catch (err) {
        showToast(err.message, true);
      }
    });

    $('libraryPackCards').addEventListener('change', async (e) => {
      const input = e.target.closest('[data-pack-toggle]');
      if (!input) return;
      try {
        const data = await apiFetch(`/api/rules/pack/${encodeURIComponent(input.dataset.packToggle)}/toggle`, {
          method: 'POST',
          body: JSON.stringify({ enabled: input.checked })
        });
        state.rules = data.rules;
        renderAll();
      } catch (err) {
        showToast(err.message, true);
      }
    });

    $('libraryRuleList').addEventListener('change', async (e) => {
      const input = e.target.closest('[data-toggle-rule]');
      if (!input) return;
      try {
        const data = await apiFetch(`/api/rules/${encodeURIComponent(input.dataset.toggleRule)}`, {
          method: 'PATCH',
          body: JSON.stringify({ enabled: input.checked })
        });
        state.rules = data.rules;
        renderAll();
      } catch (err) {
        showToast(err.message, true);
      }
    });

    $('libraryRuleList').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-delete-rule]');
      if (!btn) return;
      try {
        const data = await apiFetch(`/api/rules/${encodeURIComponent(btn.dataset.deleteRule)}`, {
          method: 'DELETE'
        });
        state.rules = data.rules;
        showToast('已删除该自定义规则');
        renderAll();
      } catch (err) {
        showToast(err.message, true);
      }
    });

    $('resetDefaultsBtn').addEventListener('click', async () => {
      try {
        const data = await apiFetch('/api/rules/reset', {
          method: 'POST',
          body: JSON.stringify({ keepCustom: true })
        });
        state.rules = data.rules;
        showToast('已恢复所有默认规则（保留你的自定义纸条）');
        renderAll();
      } catch (err) {
        showToast(err.message, true);
      }
    });

    $('ruleSearchInput').addEventListener('input', renderLibrary);
    $('rulePackFilter').addEventListener('change', renderLibrary);
    $('ruleCategoryFilter').addEventListener('change', renderLibrary);

    // ---------------- Scoreboard & Wheel Events ----------------
    $('scoreSeatsGrid').addEventListener('input', (e) => {
      const inp = e.target.closest('[data-score-name-idx]');
      if (!inp) return;
      const idx = Number(inp.dataset.scoreNameIdx);
      const val = inp.value.trim() || `${SEAT_NAMES[idx]}家`;
      state.scoreboard.players[idx].name = val;
      saveScoreboard();
      // Sync dropdown labels and wheel targets without losing input focus
      const optsHtml = state.scoreboard.players
        .map((p, i) => `<option value="${i}">${escapeHtml(p.seat)} · ${escapeHtml(p.name)}</option>`)
        .join('');
      const wVal = $('settleWinnerSelect').value;
      const lVal = $('settleLoserSelect').value;
      $('settleWinnerSelect').innerHTML = optsHtml;
      $('settleLoserSelect').innerHTML = optsHtml;
      $('settleWinnerSelect').value = wVal;
      $('settleLoserSelect').value = lVal;
      updateSettlePreview();
      renderWheelTargets();
      if (state.voice.pending) renderVoicePreview();
    });

    $('scoreSeatsGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-quick-wheel-idx]');
      if (!btn) return;
      state.wheel.targetIdx = Number(btn.dataset.quickWheelIdx);
      renderWheelTargets();
      showToast(`已选中 ${getWheelTargetLabel()} 为本轮受罚对象`);
      $('penaltyWheelCanvas').scrollIntoView({ behavior: 'smooth', block: 'center' });
    });

    $('syncRoomNamesBtn').addEventListener('click', () => {
      if (!state.room || !state.room.players) return;
      for (let i = 0; i < 4; i++) {
        if (state.room.players[i]) {
          state.scoreboard.players[i].name = state.room.players[i].name;
        }
      }
      saveScoreboard();
      renderScoreboard();
      showToast('已从当前多人房间同步牌友昵称！');
    });

    document.querySelectorAll('[data-settle-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.scoreboard.settleType = btn.dataset.settleType;
        updateSettleFormVisibility();
      });
    });

    $('settleWinnerSelect').addEventListener('change', () => {
      if ($('settleWinnerSelect').value === $('settleLoserSelect').value) {
        $('settleLoserSelect').value = String((Number($('settleWinnerSelect').value) + 1) % 4);
      }
      updateSettlePreview();
    });
    $('settleLoserSelect').addEventListener('change', updateSettlePreview);
    $('settleGangMode').addEventListener('change', updateSettleFormVisibility);
    $('settlePointsInput').addEventListener('input', () => {
      const v = $('settlePointsInput').value;
      document.querySelectorAll('#quickPointChips .chip-btn').forEach((c) => {
        c.classList.toggle('active', c.dataset.pts === v);
      });
      updateSettlePreview();
    });
    $('settleNoteInput').addEventListener('input', updateSettlePreview);

    $('quickPointChips').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-pts]');
      if (!chip) return;
      $('settlePointsInput').value = chip.dataset.pts;
      document.querySelectorAll('#quickPointChips .chip-btn').forEach((c) => {
        c.classList.toggle('active', c === chip);
      });
      updateSettlePreview();
    });

    $('commitScoreBtn').addEventListener('click', () => {
      const res = computeStandardSettlement();
      if (res.error) {
        showToast(res.error, true);
        return;
      }
      applyScoreEntry(res.deltas, res.summary, res.loserForWheel);
      $('settleNoteInput').value = '';
    });

    $('commitCustomScoreBtn').addEventListener('click', () => {
      const deltas = [0, 1, 2, 3].map((i) => Math.trunc(Number($(`customDelta-${i}`).value || 0)));
      if (deltas.every((d) => d === 0)) {
        showToast('请至少调整一位玩家的分数', true);
        return;
      }
      const note = $('customDeltaNote').value.trim() || '自由调分';
      const minDelta = Math.min(...deltas);
      const loserIdx = minDelta < 0 ? deltas.indexOf(minDelta) : null;
      applyScoreEntry(deltas, `【调分】${note}`, loserIdx);
      $('customDeltaNote').value = '';
    });

    $('scoreUndoBtn').addEventListener('click', () => {
      const last = state.scoreboard.ledger.shift();
      if (!last) return;
      last.deltas.forEach((d, idx) => {
        state.scoreboard.players[idx].score -= d;
      });
      state.scoreboard.lastLoserIdx = null;
      saveScoreboard();
      renderScoreboard();
      showToast('已撤销上一笔记分');
    });

    $('scoreResetBtn').addEventListener('click', () => {
      state.scoreboard.players.forEach((p) => { p.score = 0; });
      state.scoreboard.ledger = [];
      state.scoreboard.lastLoserIdx = null;
      saveScoreboard();
      renderScoreboard();
      showToast('四家分数与流水已清零');
    });

    $('sendLoserToWheelBtn').addEventListener('click', () => {
      if (state.scoreboard.lastLoserIdx === null) return;
      state.wheel.targetIdx = state.scoreboard.lastLoserIdx;
      renderWheelTargets();
      $('penaltyWheelCanvas').scrollIntoView({ behavior: 'smooth', block: 'center' });
      spinPenaltyWheel();
    });

    // Wheel controls
    $('wheelPresetTabs').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-wheel-preset]');
      if (!btn || state.wheel.spinning) return;
      state.wheel.preset = btn.dataset.wheelPreset;
      state.wheel.lastResult = null;
      saveWheel();
      renderWheelUI();
    });

    $('wheelTargetPills').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-wheel-target]');
      if (!btn) return;
      state.wheel.targetIdx = btn.dataset.wheelTarget === 'all' ? 'all' : Number(btn.dataset.wheelTarget);
      renderWheelTargets();
    });

    $('spinWheelBtn').addEventListener('click', spinPenaltyWheel);
    $('wheelHubBtn').addEventListener('click', spinPenaltyWheel);

    $('toggleWheelEditorBtn').addEventListener('click', () => {
      $('wheelEditorCard').classList.toggle('hidden');
    });

    $('addWheelItemForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const text = $('newWheelItemInput').value.trim();
      if (!text) return;
      const items = getActiveWheelItems();
      if (items.length >= 14) {
        showToast('单盘最多支持 14 个扇区，可先删掉旧项再添新项', true);
        return;
      }
      items.push(text);
      $('newWheelItemInput').value = '';
      saveWheel();
      renderWheelUI();
      showToast('已加入转盘！');
    });

    $('wheelItemsList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-del-wheel-idx]');
      if (!btn || state.wheel.spinning) return;
      const items = getActiveWheelItems();
      if (items.length <= 2) {
        showToast('转盘至少保留 2 个选项', true);
        return;
      }
      items.splice(Number(btn.dataset.delWheelIdx), 1);
      saveWheel();
      renderWheelUI();
    });

    $('resetWheelPresetBtn').addEventListener('click', () => {
      if (state.wheel.spinning) return;
      state.wheel.itemsByPreset[state.wheel.preset] = [...WHEEL_PRESETS[state.wheel.preset]];
      saveWheel();
      renderWheelUI();
      showToast('已恢复该主题默认转盘选项');
    });

    $('clearWheelHistoryBtn').addEventListener('click', () => {
      state.wheel.history = [];
      state.wheel.lastResult = null;
      saveWheel();
      renderWheelUI();
    });

    // Voice scoreboard controls
    $('voiceKeyConfigBtn').addEventListener('click', () => {
      const panel = $('voiceKeyPanel');
      panel.classList.toggle('hidden');
      if (!panel.classList.contains('hidden')) {
        $('voiceGeminiKeyInput').focus();
      }
    });

    const saveGeminiKeyConfig = () => {
      const key = $('voiceGeminiKeyInput').value.trim();
      const model = $('voiceGeminiModelSelect').value || 'gemini-3.5-flash-lite';
      if (!key || key.length < 15) {
        showToast('请粘贴有效的 Gemini API Key（通常以 AIza 开头）', true);
        return;
      }
      state.voice.geminiKey = key;
      state.voice.geminiModel = model;
      try {
        localStorage.setItem(STORAGE_KEYS.geminiApiKey, key);
        localStorage.setItem(STORAGE_KEYS.geminiModel, model);
      } catch (_) {}
      $('voiceKeyPanel').classList.add('hidden');
      refreshVoiceEngineUI();
      setVoiceStatus(`✨ 已启用 Gemini AI 听音（${model}）！点「点击录音记牌（AI）」直接说四家增减张数即可。`);
      showToast('Gemini AI 语音记牌已启用！');
    };

    $('saveVoiceKeyBtn').addEventListener('click', saveGeminiKeyConfig);
    $('voiceGeminiKeyInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        saveGeminiKeyConfig();
      }
    });

    $('clearVoiceKeyBtn').addEventListener('click', () => {
      state.voice.geminiKey = '';
      $('voiceGeminiKeyInput').value = '';
      try {
        localStorage.removeItem(STORAGE_KEYS.geminiApiKey);
      } catch (_) {}
      refreshVoiceEngineUI();
      setVoiceStatus('已清除 Gemini Key，当前切回浏览器自带语音识别。');
      showToast('已清除本地 Gemini Key');
    });

    $('voiceScoreMicBtn').addEventListener('click', toggleVoiceListening);
    $('voiceCancelRecBtn').addEventListener('click', cancelVoiceListening);

    const copyBrowserUrlBtn = $('copyPageUrlForBrowserBtn');
    if (copyBrowserUrlBtn) {
      copyBrowserUrlBtn.addEventListener('click', async () => {
        const url = window.location.href;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(url);
          } else {
            const ta = document.createElement('textarea');
            ta.value = url;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
          }
          showToast('链接已复制，请粘贴到 Safari / Chrome 打开！');
        } catch (_) {
          showToast('请点微信右上角 ··· 选择「在默认浏览器中打开」');
        }
      });
    }

    let voiceInputDebounce = null;
    let voiceLastAutoParsed = '';

    $('voiceScoreParseBtn').addEventListener('click', () => {
      if (voiceInputDebounce) clearTimeout(voiceInputDebounce);
      const val = $('voiceScoreInput').value.trim();
      voiceLastAutoParsed = val;
      handleVoiceText(val, { fromSpeech: false, preferAI: isGeminiVoiceEnabled() });
    });

    $('voiceScoreInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (voiceInputDebounce) clearTimeout(voiceInputDebounce);
        const val = $('voiceScoreInput').value.trim();
        voiceLastAutoParsed = val;
        handleVoiceText(val, { fromSpeech: false, preferAI: isGeminiVoiceEnabled() });
      }
    });

    // Auto-parse after phone keyboard voice dictation pauses for 1s (super handy inside WeChat!)
    $('voiceScoreInput').addEventListener('input', () => {
      if (state.voice.listening || state.voice.processing) return;
      if (voiceInputDebounce) clearTimeout(voiceInputDebounce);
      const val = $('voiceScoreInput').value.trim();
      if (!val || val === voiceLastAutoParsed) return;
      if (isWeChatBrowser() && val.length >= 4 && /([0-9零〇一幺二两俩三四五六七八九十百]|撤销|撤回)/.test(val)) {
        voiceInputDebounce = setTimeout(() => {
          const latest = $('voiceScoreInput').value.trim();
          if (!latest || latest === voiceLastAutoParsed || state.voice.processing) return;
          voiceLastAutoParsed = latest;
          handleVoiceText(latest, {
            fromSpeech: true,
            allowMerge: Boolean(state.voice.pending),
            preferAI: isGeminiVoiceEnabled()
          });
        }, 1050);
      }
    });

    $('voiceAutoCommitToggle').addEventListener('change', (e) => {
      state.voice.autoCommit = Boolean(e.target.checked);
      try {
        localStorage.setItem(STORAGE_KEYS.voiceAutoCommit, state.voice.autoCommit ? '1' : '0');
      } catch (_) {}
      showToast(state.voice.autoCommit
        ? '已开启：语音识别且账目平衡时自动记入'
        : '已切换为手动确认后再记入');
    });

    $('voiceExampleChips').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-voice-sample]');
      if (!chip) return;
      const sample = chip.dataset.voiceSample;
      $('voiceScoreInput').value = sample;
      handleVoiceText(sample, { fromSpeech: false });
    });

    $('voicePreviewPills').addEventListener('click', (e) => {
      if (!state.voice.pending) return;
      const stepBtn = e.target.closest('[data-voice-step-idx]');
      if (stepBtn) {
        const idx = Number(stepBtn.dataset.voiceStepIdx);
        const step = Number(stepBtn.dataset.voiceStep);
        state.voice.pending.deltas[idx] = (state.voice.pending.deltas[idx] || 0) + step;
        state.voice.pending.ambiguousUnsigned = false;
        renderVoicePreview();
        return;
      }
      const flipBtn = e.target.closest('[data-voice-flip-idx]');
      if (flipBtn) {
        const idx = Number(flipBtn.dataset.voiceFlipIdx);
        const cur = state.voice.pending.deltas[idx] || 0;
        if (cur !== 0) {
          state.voice.pending.deltas[idx] = -cur;
          state.voice.pending.ambiguousUnsigned = false;
          renderVoicePreview();
        }
      }
    });

    $('voiceAutoBalanceBtn').addEventListener('click', () => {
      if (!state.voice.pending) return;
      const idx = Number($('voiceAutoBalanceBtn').dataset.balanceIdx);
      if (Number.isNaN(idx) || idx < 0 || idx > 3) return;
      const sum = state.voice.pending.deltas.reduce((a, b) => a + b, 0);
      state.voice.pending.deltas[idx] = -sum;
      state.voice.pending.ambiguousUnsigned = false;
      renderVoicePreview();
    });

    $('voiceCommitBtn').addEventListener('click', commitVoicePending);

    $('voiceClearBtn').addEventListener('click', () => {
      $('voiceScoreInput').value = '';
      clearVoicePreview();
      setVoiceStatus('已清空，点击「点击说话记牌」重新语音记分。');
    });
  }

  // ---------------- PWA Registration & Install Prompt ----------------
  function initPwa() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // Ignore SW registration failures in restricted WebViews
      });
    }

    const installBtn = $('pwaInstallBtn');
    if (!installBtn) return;

    const isStandalone = window.matchMedia('(display-mode: standalone)').matches
      || window.navigator.standalone === true;
    if (isStandalone) {
      installBtn.classList.add('hidden');
      return;
    }

    let deferredPrompt = null;
    const ua = navigator.userAgent || '';
    const isIOS = /iPhone|iPad|iPod/i.test(ua);
    const isWeChat = /MicroMessenger/i.test(ua);

    if (isIOS && !isWeChat) {
      installBtn.classList.remove('hidden');
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e;
      installBtn.classList.remove('hidden');
    });

    window.addEventListener('appinstalled', () => {
      deferredPrompt = null;
      installBtn.classList.add('hidden');
      showToast('🎉 已将「雀签麻将」添加到桌面！');
    });

    installBtn.addEventListener('click', async () => {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        try {
          const choice = await deferredPrompt.userChoice;
          if (choice && choice.outcome === 'accepted') {
            installBtn.classList.add('hidden');
          }
        } catch (_) {}
        deferredPrompt = null;
      } else if (isIOS) {
        showToast('请点 Safari 底部分享图标 ⬆️ → 选择「添加到主屏幕」即可像独立 App 一样全屏打开！');
      } else {
        showToast('请点浏览器右上角菜单 → 选择「添加到主屏幕 / 安装应用」');
      }
    });
  }

  // ---------------- Boot ----------------
  initPwa();
  initVoiceScore();
  bindEvents();
  loadInitialData().catch((err) => {
    showToast(`初始化失败：${err.message}`, true);
  });
})();
