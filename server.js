'use strict';

const express = require('express');
const os = require('os');
const path = require('path');
const QRCode = require('qrcode');
const { store } = require('./lib/store');

const app = express();
const PORT = Number(process.env.PORT || 8080);

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Helper to detect local LAN IPv4 address for easy phone QR testing
function getLanAddresses() {
  const nets = os.networkInterfaces();
  const addresses = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        addresses.push(net.address);
      }
    }
  }
  return addresses;
}

app.get('/api/health', async (req, res) => {
  try {
    await store.ensureReady();
    res.json({
      ok: true,
      service: 'mahjong-rule-draw',
      port: PORT,
      storage: store.getStorageInfo()
    });
  } catch (err) {
    res.status(503).json({
      ok: false,
      service: 'mahjong-rule-draw',
      port: PORT,
      storage: store.getStorageInfo(),
      error: err.message
    });
  }
});

app.get('/api/network-info', (req, res) => {
  const lanIps = getLanAddresses();
  const host = req.get('host');
  const proto = req.headers['x-forwarded-proto'] || req.protocol;
  const isLocalhost = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host || '');
  const shareBaseUrl = isLocalhost && lanIps.length > 0
    ? `http://${lanIps[0]}:${PORT}`
    : `${proto}://${host}`;
  res.json({
    port: PORT,
    lanIps,
    isLocalhost,
    shareBaseUrl
  });
});

app.get('/api/qr', async (req, res) => {
  try {
    const targetUrl = String(req.query.url || '').trim();
    if (!targetUrl || targetUrl.length > 512) {
      return res.status(400).json({ error: '无效的二维码链接' });
    }
    const svg = await QRCode.toString(targetUrl, {
      type: 'svg',
      margin: 1,
      width: 200,
      color: {
        dark: '#14382C',
        light: '#FAF6EE'
      }
    });
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(svg);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// -------------------- Rules Endpoints --------------------
app.get('/api/rules', async (req, res) => {
  try {
    res.json(await store.getRulesPayload());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/rules', async (req, res) => {
  try {
    const rule = await store.addRule(req.body || {});
    res.status(201).json({ rule, ...(await store.getRulesPayload()) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/rules/batch', async (req, res) => {
  try {
    const added = await store.batchAddRules(req.body || {});
    res.status(201).json({ addedCount: added.length, added, ...(await store.getRulesPayload()) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.patch('/api/rules/:id', async (req, res) => {
  try {
    const rule = await store.updateRule(req.params.id, req.body || {});
    res.json({ rule, ...(await store.getRulesPayload()) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/rules/pack/:packId/toggle', async (req, res) => {
  try {
    const count = await store.togglePack(req.params.packId, Boolean(req.body && req.body.enabled));
    res.json({ updatedCount: count, ...(await store.getRulesPayload()) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/rules/:id', async (req, res) => {
  try {
    const removed = await store.deleteRule(req.params.id);
    res.json({ removed, ...(await store.getRulesPayload()) });
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

app.post('/api/rules/reset', async (req, res) => {
  try {
    const keepCustom = req.body && typeof req.body.keepCustom === 'boolean' ? req.body.keepCustom : true;
    await store.resetRules({ keepCustom });
    res.json(await store.getRulesPayload());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// -------------------- Rooms Endpoints --------------------
app.post('/api/rooms', async (req, res) => {
  try {
    const { room, playerId } = await store.createRoom(req.body || {});
    res.status(201).json({
      playerId,
      room: await store.getRoomForPlayer(room.code, playerId)
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/rooms/:code/join', async (req, res) => {
  try {
    const { room, playerId } = await store.joinRoom(req.params.code, req.body || {});
    res.json({
      playerId,
      room: await store.getRoomForPlayer(room.code, playerId)
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/rooms/:code', async (req, res) => {
  try {
    const playerId = String(req.query.playerId || '');
    const room = await store.getRoomForPlayer(req.params.code, playerId);
    if (!room) return res.status(404).json({ error: '房间不存在或已过期' });
    res.json({ room });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/rooms/:code/events', async (req, res) => {
  try {
    const code = String(req.params.code || '');
    const playerId = String(req.query.playerId || '');
    const room = await store.getRoomForPlayer(code, playerId);
    if (!room) {
      return res.status(404).json({ error: '房间不存在或已过期' });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders && res.flushHeaders();

    const unsubscribe = store.subscribe(code, playerId, res);
    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch (_) {
        // handled on close
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/rooms/:code/deal', async (req, res) => {
  try {
    const playerId = String((req.body && req.body.playerId) || '');
    await store.dealRound(req.params.code, playerId);
    res.json({ room: await store.getRoomForPlayer(req.params.code, playerId) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/rooms/:code/redraw', async (req, res) => {
  try {
    const playerId = String((req.body && req.body.playerId) || '');
    await store.redrawPlayer(req.params.code, playerId);
    res.json({ room: await store.getRoomForPlayer(req.params.code, playerId) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/rooms/:code/reveal', async (req, res) => {
  try {
    const playerId = String((req.body && req.body.playerId) || '');
    await store.revealPlayer(req.params.code, playerId);
    res.json({ room: await store.getRoomForPlayer(req.params.code, playerId) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/rooms/:code/trigger-global', async (req, res) => {
  try {
    const playerId = String((req.body && req.body.playerId) || '');
    await store.triggerGlobal(req.params.code, playerId);
    res.json({ room: await store.getRoomForPlayer(req.params.code, playerId) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/rooms/:code/packs', async (req, res) => {
  try {
    const playerId = String((req.body && req.body.playerId) || '');
    const activePacks = req.body && req.body.activePacks;
    await store.updateRoomPacks(req.params.code, playerId, activePacks);
    res.json({ room: await store.getRoomForPlayer(req.params.code, playerId) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/rooms/:code/reshuffle', async (req, res) => {
  try {
    const playerId = String((req.body && req.body.playerId) || '');
    await store.reshuffleRoom(req.params.code, playerId);
    res.json({ room: await store.getRoomForPlayer(req.params.code, playerId) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  const lanIps = getLanAddresses();
  console.log(`\n🀄 雀签 · 麻将整活纸条局已启动！`);
  console.log(`   本机访问: http://localhost:${PORT}`);
  if (lanIps.length > 0) {
    console.log(`   手机同Wi-Fi访问: http://${lanIps[0]}:${PORT}`);
  }
  store.ensureReady().catch((err) => {
    console.error('Initial store warm-up warning:', err.message);
  });
  console.log('');
});
