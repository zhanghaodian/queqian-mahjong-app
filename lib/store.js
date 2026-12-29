'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Firestore } = require('@google-cloud/firestore');
const { RULE_PACKS, CATEGORIES, DEFAULT_RULES } = require('../data/defaultRules');

const DATA_DIR = path.join(__dirname, '..', 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const APPLET_CONFIG_FILE = path.join(__dirname, '..', 'firebase-applet-config.json');

const COMPASS_SEATS = ['东', '南', '西', '北', '中', '发', '白', '花'];
const ROOM_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const DEFAULT_RULE_IDS = new Set(DEFAULT_RULES.map((r) => r.id));

const COLLECTIONS = {
  CUSTOM_RULES: 'custom_rules',
  APP_SETTINGS: 'app_settings',
  ROOMS: 'rooms'
};
const RULE_OVERRIDES_DOC = 'rule_overrides';

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function nowIso() {
  return new Date().toISOString();
}

function createId(prefix) {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

function loadAppletConfig() {
  try {
    if (fs.existsSync(APPLET_CONFIG_FILE)) {
      return JSON.parse(fs.readFileSync(APPLET_CONFIG_FILE, 'utf8'));
    }
  } catch (err) {
    console.warn('Warning: could not read firebase-applet-config.json:', err.message);
  }
  return {};
}

class FirestoreBackedStore {
  constructor() {
    this.rules = clone(DEFAULT_RULES);
    this.customRules = new Map(); // ruleId -> rule
    this.defaultOverrides = {}; // ruleId -> { enabled?, text?, tip?, category?, isGlobal?, deleted? }
    this.rooms = new Map(); // roomCode -> room
    this.listeners = new Map(); // roomCode -> Set<{ playerId, res }>

    const appletCfg = loadAppletConfig();
    this.projectId = process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT || appletCfg.projectId || undefined;
    this.databaseId = process.env.FIRESTORE_DATABASE_ID || appletCfg.firestoreDatabaseId || 'queqian-mahjong-db';
    this.isCloudRun = Boolean(process.env.K_SERVICE);

    this.db = null;
    this.storageMode = 'initializing';
    this.storageError = null;
    this._ready = false;
    this._initPromise = null;

    try {
      this.db = new Firestore({
        projectId: this.projectId,
        databaseId: this.databaseId,
        ignoreUndefinedProperties: true
      });
    } catch (err) {
      this.storageError = err.message;
      console.warn('Warning: Firestore client init failed:', err.message);
    }
  }

  getStorageInfo() {
    return {
      mode: this.storageMode,
      projectId: this.projectId || null,
      databaseId: this.databaseId,
      ready: this._ready,
      error: this.storageError
    };
  }

  async ensureReady() {
    if (this._ready) return;
    if (!this._initPromise) {
      this._initPromise = this._initialize().catch((err) => {
        this._initPromise = null;
        throw err;
      });
    }
    return this._initPromise;
  }

  async _initialize() {
    if (this.db) {
      try {
        const [customSnap, overridesDoc, roomsSnap] = await Promise.all([
          this.db.collection(COLLECTIONS.CUSTOM_RULES).get(),
          this.db.collection(COLLECTIONS.APP_SETTINGS).doc(RULE_OVERRIDES_DOC).get(),
          this.db.collection(COLLECTIONS.ROOMS).get()
        ]);

        this.customRules.clear();
        customSnap.forEach((doc) => {
          const data = doc.data();
          if (data && data.text) {
            this.customRules.set(doc.id, {
              id: doc.id,
              pack: 'custom',
              category: CATEGORIES[data.category] ? data.category : (data.isGlobal ? 'global' : 'action'),
              text: String(data.text),
              tip: String(data.tip || '自定义牌桌纸条规则。'),
              isGlobal: Boolean(data.isGlobal),
              enabled: typeof data.enabled === 'boolean' ? data.enabled : true,
              createdAt: data.createdAt || nowIso(),
              updatedAt: data.updatedAt || data.createdAt || nowIso()
            });
          }
        });

        this.defaultOverrides = {};
        if (overridesDoc.exists) {
          const data = overridesDoc.data();
          if (data && data.overrides && typeof data.overrides === 'object') {
            this.defaultOverrides = clone(data.overrides);
          }
        }

        this.rooms.clear();
        const cutoff = Date.now() - ROOM_TTL_MS;
        roomsSnap.forEach((doc) => {
          const room = doc.data();
          if (room && room.code && new Date(room.updatedAt || 0).getTime() > cutoff) {
            this.rooms.set(String(room.code), room);
          }
        });

        this._rebuildRulesArray();
        this.storageMode = 'firestore';
        this.storageError = null;
        this._ready = true;
        console.log(
          `[Firestore] Connected to ${this.projectId || '(default)'}/${this.databaseId} ` +
          `(${this.customRules.size} custom rules, ${this.rooms.size} active rooms)`
        );
        return;
      } catch (err) {
        this.storageError = err.message;
        console.error('[Firestore] Failed to load initial state:', err.message);
        if (this.isCloudRun) {
          throw new Error(`Cloud Firestore 连接失败: ${err.message}`);
        }
        console.warn('[Firestore] Falling back to local file store for local development.');
      }
    }

    this._loadLocalState();
    this.storageMode = 'local';
    this._ready = true;
  }

  _rebuildRulesArray() {
    const customList = Array.from(this.customRules.values()).sort((a, b) => {
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });

    const defaults = [];
    for (const def of DEFAULT_RULES) {
      const ov = this.defaultOverrides[def.id];
      if (ov && ov.deleted) continue;
      defaults.push(ov ? { ...clone(def), ...ov, id: def.id, pack: def.pack } : clone(def));
    }

    this.rules = [...customList, ...defaults];
  }

  _loadLocalState() {
    try {
      if (!fs.existsSync(STATE_FILE)) {
        this._rebuildRulesArray();
        return;
      }
      const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
      if (Array.isArray(raw.rules) && raw.rules.length > 0) {
        const savedById = new Map(raw.rules.map((r) => [r.id, r]));
        this.defaultOverrides = {};
        for (const def of DEFAULT_RULES) {
          const saved = savedById.get(def.id);
          if (!saved) {
            this.defaultOverrides[def.id] = { deleted: true };
          } else {
            const ov = {};
            if (saved.enabled !== def.enabled) ov.enabled = saved.enabled;
            if (saved.text !== def.text) ov.text = saved.text;
            if (saved.tip !== def.tip) ov.tip = saved.tip;
            if (saved.category !== def.category) ov.category = saved.category;
            if (saved.isGlobal !== def.isGlobal) ov.isGlobal = saved.isGlobal;
            if (Object.keys(ov).length > 0) this.defaultOverrides[def.id] = ov;
          }
        }
        this.customRules.clear();
        for (const r of raw.rules) {
          if (r.pack === 'custom' || !DEFAULT_RULE_IDS.has(r.id)) {
            this.customRules.set(r.id, clone(r));
          }
        }
      }
      if (Array.isArray(raw.rooms)) {
        const cutoff = Date.now() - ROOM_TTL_MS;
        for (const room of raw.rooms) {
          if (new Date(room.updatedAt || 0).getTime() > cutoff) {
            this.rooms.set(room.code, room);
          }
        }
      }
      this._rebuildRulesArray();
    } catch (err) {
      console.warn('Warning: failed to load local state.json, starting fresh:', err.message);
      this._rebuildRulesArray();
    }
  }

  _saveLocalState() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const payload = {
        updatedAt: nowIso(),
        rules: this.rules,
        rooms: Array.from(this.rooms.values()).slice(-50)
      };
      fs.writeFileSync(STATE_FILE, JSON.stringify(payload, null, 2), 'utf8');
    } catch (err) {
      console.warn('Warning: could not persist local state.json:', err.message);
    }
  }

  async _persistOverrides() {
    if (this.storageMode === 'firestore' && this.db) {
      await this.db.collection(COLLECTIONS.APP_SETTINGS).doc(RULE_OVERRIDES_DOC).set({
        overrides: this.defaultOverrides,
        updatedAt: nowIso()
      });
    } else {
      this._saveLocalState();
    }
  }

  async _persistCustomRule(rule) {
    if (this.storageMode === 'firestore' && this.db) {
      await this.db.collection(COLLECTIONS.CUSTOM_RULES).doc(rule.id).set(rule);
    } else {
      this._saveLocalState();
    }
  }

  async _deleteCustomRuleDoc(id) {
    if (this.storageMode === 'firestore' && this.db) {
      await this.db.collection(COLLECTIONS.CUSTOM_RULES).doc(id).delete();
    } else {
      this._saveLocalState();
    }
  }

  async _persistRoom(room) {
    if (this.storageMode === 'firestore' && this.db) {
      await this.db.collection(COLLECTIONS.ROOMS).doc(String(room.code)).set(room);
    } else {
      this._saveLocalState();
    }
  }

  async _getRoom(code) {
    const cleanCode = String(code || '').trim();
    if (!cleanCode) return null;

    const cached = this.rooms.get(cleanCode);
    if (cached) {
      if (new Date(cached.updatedAt || 0).getTime() > Date.now() - ROOM_TTL_MS) {
        return cached;
      }
      this.rooms.delete(cleanCode);
    }

    if (this.storageMode === 'firestore' && this.db) {
      const snap = await this.db.collection(COLLECTIONS.ROOMS).doc(cleanCode).get();
      if (snap.exists) {
        const room = snap.data();
        if (room && new Date(room.updatedAt || 0).getTime() > Date.now() - ROOM_TTL_MS) {
          this.rooms.set(cleanCode, room);
          return room;
        }
      }
    }
    return null;
  }

  // -------------------- Rules --------------------
  async getRulesPayload() {
    await this.ensureReady();
    return {
      packs: RULE_PACKS,
      categories: CATEGORIES,
      rules: this.rules
    };
  }

  async addRule({ text, category = 'action', isGlobal = false, tip = '' }) {
    await this.ensureReady();
    const cleanText = String(text || '').trim();
    if (!cleanText) throw new Error('规则内容不能为空');
    const ts = nowIso();
    const rule = {
      id: createId('custom'),
      pack: 'custom',
      category: CATEGORIES[category] ? category : (isGlobal ? 'global' : 'action'),
      text: cleanText,
      tip: String(tip || '').trim() || '自定义牌桌纸条规则。',
      isGlobal: Boolean(isGlobal || category === 'global'),
      enabled: true,
      createdAt: ts,
      updatedAt: ts
    };
    this.customRules.set(rule.id, rule);
    this._rebuildRulesArray();
    await this._persistCustomRule(rule);
    return rule;
  }

  async batchAddRules({ rawText, category = 'action', isGlobal = false }) {
    await this.ensureReady();
    const lines = String(rawText || '')
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*(?:[\d一二三四五六七八九十]+[.、)\]]|[-•*·])\s*/, '').trim())
      .filter((line) => line.length > 0);
    if (lines.length === 0) throw new Error('没有检测到有效的规则行');

    const added = [];
    const baseMs = Date.now();
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const autoGlobal = isGlobal || /所有玩家纸条作废|全员纸条作废|以此条为准/.test(line);
      const autoCat = autoGlobal ? 'global' : (CATEGORIES[category] ? category : 'action');
      const ts = new Date(baseMs + i).toISOString();
      const rule = {
        id: createId('custom'),
        pack: 'custom',
        category: autoCat,
        text: line,
        tip: autoGlobal ? '拍桌亮出，全场生效！' : '批量导入的牌桌规则。',
        isGlobal: autoGlobal,
        enabled: true,
        createdAt: ts,
        updatedAt: ts
      };
      this.customRules.set(rule.id, rule);
      added.push(rule);
    }

    this._rebuildRulesArray();

    if (this.storageMode === 'firestore' && this.db) {
      for (let i = 0; i < added.length; i += 400) {
        const batch = this.db.batch();
        const chunk = added.slice(i, i + 400);
        for (const rule of chunk) {
          batch.set(this.db.collection(COLLECTIONS.CUSTOM_RULES).doc(rule.id), rule);
        }
        await batch.commit();
      }
    } else {
      this._saveLocalState();
    }

    return added;
  }

  async updateRule(id, patch) {
    await this.ensureReady();
    const idx = this.rules.findIndex((r) => r.id === id);
    if (idx === -1) throw new Error('未找到该规则');
    const current = this.rules[idx];
    const next = { ...current, updatedAt: nowIso() };
    if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled;
    if (typeof patch.text === 'string' && patch.text.trim()) next.text = patch.text.trim();
    if (typeof patch.tip === 'string') next.tip = patch.tip.trim();
    if (typeof patch.isGlobal === 'boolean') next.isGlobal = patch.isGlobal;
    if (typeof patch.category === 'string' && CATEGORIES[patch.category]) {
      next.category = patch.category;
      if (patch.category === 'global') next.isGlobal = true;
    }

    if (this.customRules.has(id) || !DEFAULT_RULE_IDS.has(id)) {
      this.customRules.set(id, next);
      this._rebuildRulesArray();
      await this._persistCustomRule(next);
    } else {
      this.defaultOverrides[id] = {
        ...(this.defaultOverrides[id] || {}),
        enabled: next.enabled,
        text: next.text,
        tip: next.tip,
        isGlobal: next.isGlobal,
        category: next.category,
        deleted: false
      };
      this._rebuildRulesArray();
      await this._persistOverrides();
    }
    return next;
  }

  async togglePack(packId, enabled) {
    await this.ensureReady();
    const flag = Boolean(enabled);
    let count = 0;

    if (packId === 'custom') {
      const updated = [];
      for (const rule of this.customRules.values()) {
        rule.enabled = flag;
        rule.updatedAt = nowIso();
        updated.push(rule);
        count++;
      }
      this._rebuildRulesArray();
      if (this.storageMode === 'firestore' && this.db) {
        for (let i = 0; i < updated.length; i += 400) {
          const batch = this.db.batch();
          for (const rule of updated.slice(i, i + 400)) {
            batch.set(this.db.collection(COLLECTIONS.CUSTOM_RULES).doc(rule.id), rule);
          }
          await batch.commit();
        }
      } else {
        this._saveLocalState();
      }
      return count;
    }

    for (const rule of this.rules) {
      if (rule.pack === packId && DEFAULT_RULE_IDS.has(rule.id)) {
        this.defaultOverrides[rule.id] = {
          ...(this.defaultOverrides[rule.id] || {}),
          enabled: flag
        };
        count++;
      }
    }
    this._rebuildRulesArray();
    await this._persistOverrides();
    return count;
  }

  async deleteRule(id) {
    await this.ensureReady();
    const idx = this.rules.findIndex((r) => r.id === id);
    if (idx === -1) throw new Error('未找到该规则');
    const removed = this.rules[idx];

    if (this.customRules.has(id) || !DEFAULT_RULE_IDS.has(id)) {
      this.customRules.delete(id);
      this._rebuildRulesArray();
      await this._deleteCustomRuleDoc(id);
    } else {
      this.defaultOverrides[id] = {
        ...(this.defaultOverrides[id] || {}),
        deleted: true
      };
      this._rebuildRulesArray();
      await this._persistOverrides();
    }
    return removed;
  }

  async resetRules({ keepCustom = true } = {}) {
    await this.ensureReady();
    this.defaultOverrides = {};

    if (!keepCustom) {
      const ids = Array.from(this.customRules.keys());
      this.customRules.clear();
      if (this.storageMode === 'firestore' && this.db && ids.length > 0) {
        for (let i = 0; i < ids.length; i += 400) {
          const batch = this.db.batch();
          for (const id of ids.slice(i, i + 400)) {
            batch.delete(this.db.collection(COLLECTIONS.CUSTOM_RULES).doc(id));
          }
          await batch.commit();
        }
      }
    }

    this._rebuildRulesArray();
    await this._persistOverrides();
    return this.rules;
  }

  // -------------------- Rooms --------------------
  async _generateRoomCode() {
    for (let i = 0; i < 40; i++) {
      const code = String(Math.floor(1000 + Math.random() * 9000));
      if (this.rooms.has(code)) continue;
      if (this.storageMode === 'firestore' && this.db) {
        const snap = await this.db.collection(COLLECTIONS.ROOMS).doc(code).get();
        if (snap.exists) {
          const existing = snap.data();
          if (existing && new Date(existing.updatedAt || 0).getTime() > Date.now() - ROOM_TTL_MS) {
            this.rooms.set(code, existing);
            continue;
          }
        }
      }
      return code;
    }
    return String(Math.floor(10000 + Math.random() * 90000));
  }

  async createRoom({ nickname, activePacks }) {
    await this.ensureReady();
    const cleanName = String(nickname || '').trim() || '东家房主';
    const code = await this._generateRoomCode();
    const playerId = createId('p');
    const packs = Array.isArray(activePacks) && activePacks.length > 0
      ? activePacks
      : RULE_PACKS.filter((p) => p.defaultEnabled).map((p) => p.id);

    const room = {
      code,
      hostId: playerId,
      round: 0,
      activePacks: packs,
      usedRuleIds: [],
      globalEvent: null, // { rule, triggeredById, triggeredByName, triggeredAt }
      players: [
        {
          id: playerId,
          name: cleanName,
          seat: COMPASS_SEATS[0],
          isHost: true,
          currentRule: null,
          revealed: false,
          redrawCount: 0,
          joinedAt: nowIso()
        }
      ],
      logs: [
        {
          id: createId('log'),
          type: 'system',
          text: `${cleanName}（东）开好了麻将桌，等待牌友入座`,
          at: nowIso()
        }
      ],
      createdAt: nowIso(),
      updatedAt: nowIso()
    };

    this.rooms.set(code, room);
    await this._persistRoom(room);
    return { room, playerId };
  }

  async joinRoom(code, { nickname, existingPlayerId }) {
    await this.ensureReady();
    const room = await this._getRoom(code);
    if (!room) throw new Error('房间不存在或已过期，请核对 4 位房间号');

    if (existingPlayerId) {
      const existing = room.players.find((p) => p.id === existingPlayerId);
      if (existing) {
        if (nickname && String(nickname).trim()) {
          existing.name = String(nickname).trim();
        }
        room.updatedAt = nowIso();
        await this._persistRoom(room);
        this._broadcast(room.code);
        return { room, playerId: existing.id };
      }
    }

    if (room.players.length >= COMPASS_SEATS.length) {
      throw new Error('该房间座位已满（最多 8 人）');
    }

    const seat = COMPASS_SEATS[room.players.length];
    const cleanName = String(nickname || '').trim() || `${seat}家牌友`;
    const playerId = createId('p');

    room.players.push({
      id: playerId,
      name: cleanName,
      seat,
      isHost: false,
      currentRule: null,
      revealed: false,
      redrawCount: 0,
      joinedAt: nowIso()
    });

    this._pushLog(room, 'join', `${cleanName}（${seat}）坐上了牌桌`);
    room.updatedAt = nowIso();
    await this._persistRoom(room);
    this._broadcast(room.code);
    return { room, playerId };
  }

  _getPoolForRoom(room) {
    const packSet = new Set(room.activePacks || []);
    return this.rules.filter((r) => r.enabled && packSet.has(r.pack));
  }

  _drawUniqueFromRoom(room, count) {
    const pool = this._getPoolForRoom(room);
    if (pool.length === 0) {
      throw new Error('当前所选规则包里没有已启用的规则，请先勾选至少一个规则包');
    }

    const usedSet = new Set(room.usedRuleIds || []);
    let available = pool.filter((r) => !usedSet.has(r.id));
    let reshuffled = false;

    if (available.length < count) {
      // Auto-reshuffle remaining cylinder
      room.usedRuleIds = [];
      available = [...pool];
      reshuffled = true;
    }

    // Fisher-Yates shuffle
    for (let i = available.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [available[i], available[j]] = [available[j], available[i]];
    }

    const drawn = [];
    for (let i = 0; i < count; i++) {
      const pick = available[i % available.length];
      drawn.push(clone(pick));
      if (!room.usedRuleIds.includes(pick.id)) {
        room.usedRuleIds.push(pick.id);
      }
    }

    return { drawn, reshuffled, poolSize: pool.length };
  }

  async dealRound(code, playerId) {
    await this.ensureReady();
    const room = await this._getRoom(code);
    if (!room) throw new Error('房间不存在');
    if (room.hostId !== playerId) throw new Error('只有房主可以开启新一局发纸条');

    const { drawn, reshuffled } = this._drawUniqueFromRoom(room, room.players.length);
    room.round += 1;
    room.globalEvent = null;

    room.players.forEach((p, idx) => {
      p.currentRule = drawn[idx];
      p.revealed = false;
      p.redrawCount = 0;
    });

    if (reshuffled && room.round > 1) {
      this._pushLog(room, 'system', '签筒余签不足，已自动洗签重置');
    }
    this._pushLog(room, 'deal', `第 ${room.round} 局开局！已为 ${room.players.length} 位玩家派发私密纸条`);
    room.updatedAt = nowIso();
    await this._persistRoom(room);
    this._broadcast(room.code);
    return room;
  }

  async redrawPlayer(code, playerId) {
    await this.ensureReady();
    const room = await this._getRoom(code);
    if (!room) throw new Error('房间不存在');
    const player = room.players.find((p) => p.id === playerId);
    if (!player) throw new Error('你不在该房间中');
    if (room.round === 0) throw new Error('牌局尚未开始，请等待房主发纸条');

    const { drawn, reshuffled } = this._drawUniqueFromRoom(room, 1);
    player.currentRule = drawn[0];
    player.revealed = false;
    player.redrawCount = (player.redrawCount || 0) + 1;

    if (reshuffled) {
      this._pushLog(room, 'system', '签筒已抽空，自动洗签重来');
    }
    this._pushLog(room, 'redraw', `${player.name}（${player.seat}）触发重抽，重新摸了一张纸条`);
    room.updatedAt = nowIso();
    await this._persistRoom(room);
    this._broadcast(room.code);
    return room;
  }

  async revealPlayer(code, playerId) {
    await this.ensureReady();
    const room = await this._getRoom(code);
    if (!room) throw new Error('房间不存在');
    const player = room.players.find((p) => p.id === playerId);
    if (!player || !player.currentRule) throw new Error('当前没有可亮出的纸条');

    player.revealed = true;
    this._pushLog(room, 'reveal', `${player.name}（${player.seat}）亮出了自己的纸条：「${player.currentRule.text}」`);
    room.updatedAt = nowIso();
    await this._persistRoom(room);
    this._broadcast(room.code);
    return room;
  }

  async triggerGlobal(code, playerId) {
    await this.ensureReady();
    const room = await this._getRoom(code);
    if (!room) throw new Error('房间不存在');
    const player = room.players.find((p) => p.id === playerId);
    if (!player || !player.currentRule) throw new Error('当前没有纸条');
    if (!player.currentRule.isGlobal) throw new Error('只有「全场霸王条」可以触发全场作废');

    player.revealed = true;
    room.globalEvent = {
      rule: clone(player.currentRule),
      triggeredById: player.id,
      triggeredByName: `${player.name}（${player.seat}）`,
      triggeredAt: nowIso()
    };
    this._pushLog(
      room,
      'global',
      `⚡ ${player.name}（${player.seat}）拍桌亮出全场霸王条！全员原有纸条作废！`
    );
    room.updatedAt = nowIso();
    await this._persistRoom(room);
    this._broadcast(room.code);
    return room;
  }

  async updateRoomPacks(code, playerId, activePacks) {
    await this.ensureReady();
    const room = await this._getRoom(code);
    if (!room) throw new Error('房间不存在');
    if (room.hostId !== playerId) throw new Error('只有房主可以调整本桌规则包');
    if (!Array.isArray(activePacks) || activePacks.length === 0) {
      throw new Error('请至少保留一个规则包');
    }
    room.activePacks = activePacks;
    room.usedRuleIds = [];
    this._pushLog(room, 'system', '房主更新了本桌规则池并重新洗签');
    room.updatedAt = nowIso();
    await this._persistRoom(room);
    this._broadcast(room.code);
    return room;
  }

  async reshuffleRoom(code, playerId) {
    await this.ensureReady();
    const room = await this._getRoom(code);
    if (!room) throw new Error('房间不存在');
    if (room.hostId !== playerId) throw new Error('只有房主可以洗签重置');
    room.usedRuleIds = [];
    this._pushLog(room, 'system', '房主手动洗签，所有规则已重新放回签筒');
    room.updatedAt = nowIso();
    await this._persistRoom(room);
    this._broadcast(room.code);
    return room;
  }

  _formatRoomForPlayer(room, playerId) {
    if (!room) return null;
    const pool = this._getPoolForRoom(room);
    const usedInPool = pool.filter((r) => (room.usedRuleIds || []).includes(r.id)).length;
    const remainingCount = Math.max(0, pool.length - usedInPool);

    return {
      code: room.code,
      hostId: room.hostId,
      round: room.round,
      activePacks: room.activePacks,
      poolSize: pool.length,
      remainingCount,
      globalEvent: room.globalEvent,
      logs: (room.logs || []).slice(-20).reverse(),
      me: room.players.find((p) => p.id === playerId) || null,
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        seat: p.seat,
        isHost: p.isHost,
        revealed: p.revealed,
        redrawCount: p.redrawCount || 0,
        hasRule: Boolean(p.currentRule),
        // Enforce server-side privacy: only return rule if it's mine OR player publicly revealed it
        currentRule: (p.id === playerId || p.revealed) ? p.currentRule : null
      }))
    };
  }

  async getRoomForPlayer(code, playerId) {
    await this.ensureReady();
    const room = await this._getRoom(code);
    return this._formatRoomForPlayer(room, playerId);
  }

  getRoomForPlayerSync(code, playerId) {
    const room = this.rooms.get(String(code));
    return this._formatRoomForPlayer(room, playerId);
  }

  _pushLog(room, type, text) {
    room.logs.push({
      id: createId('log'),
      type,
      text,
      at: nowIso()
    });
    if (room.logs.length > 60) {
      room.logs = room.logs.slice(-60);
    }
  }

  // -------------------- SSE PubSub --------------------
  subscribe(code, playerId, res) {
    const key = String(code);
    if (!this.listeners.has(key)) {
      this.listeners.set(key, new Set());
    }
    const client = { playerId, res };
    this.listeners.get(key).add(client);

    // Send initial state immediately
    const snapshot = this.getRoomForPlayerSync(key, playerId);
    if (snapshot) {
      res.write(`data: ${JSON.stringify(snapshot)}\n\n`);
    }

    return () => {
      const set = this.listeners.get(key);
      if (set) {
        set.delete(client);
        if (set.size === 0) this.listeners.delete(key);
      }
    };
  }

  _broadcast(code) {
    const key = String(code);
    const set = this.listeners.get(key);
    if (!set) return;
    for (const client of set) {
      try {
        const snapshot = this.getRoomForPlayerSync(key, client.playerId);
        if (snapshot) {
          client.res.write(`data: ${JSON.stringify(snapshot)}\n\n`);
        }
      } catch (_) {
        // Ignore broken pipes; close handler cleans up
      }
    }
  }
}

module.exports = {
  store: new FirestoreBackedStore(),
  RULE_PACKS,
  CATEGORIES
};
