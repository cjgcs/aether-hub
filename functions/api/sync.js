/* ==========================================================================
   AETHER HUB // Cloudflare Pages Function: Lossless 1-Minute Cross-Device Sync API
   Route: /api/sync (GET / PUT)
   - Supports GET /api/sync?since=<updatedAt> for lightweight unchanged polling
   - PUT /api/sync performs server-side lossless merge with existing KV record
     so adding a new task on one device NEVER overwrites tasks from another device!
   ========================================================================== */

const KV_DATA_KEY = 'aether_user_store_v2';
const MAX_PAYLOAD_BYTES = 2 * 1024 * 1024; // 2 MB safety cap

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

async function sha256Bytes(text) {
  const encoded = new TextEncoder().encode(String(text || ''));
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return new Uint8Array(digest);
}

async function verifyPassphrase(provided, expected) {
  if (!provided || !expected) return false;
  const a = await sha256Bytes(provided);
  const b = await sha256Bytes(expected);
  if (typeof crypto.subtle.timingSafeEqual === 'function') {
    return crypto.subtle.timingSafeEqual(a, b);
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function checkBindings(env) {
  if (!env || !env.AETHER_KV) {
    return jsonResponse({
      ok: false,
      code: 'KV_NOT_BOUND',
      message: 'Cloudflare KV (AETHER_KV) 尚未绑定，请先在 Cloudflare Pages 后台配置 KV Binding。'
    }, 503);
  }
  if (!env.SYNC_PASSPHRASE) {
    return jsonResponse({
      ok: false,
      code: 'SECRET_NOT_SET',
      message: '环境变量 SYNC_PASSPHRASE 尚未设置，请在 Cloudflare Pages 后台添加同步口令密钥。'
    }, 503);
  }
  return null;
}

async function authenticate(request, env) {
  const headerPass = request.headers.get('X-Aether-Passphrase') || '';
  const valid = await verifyPassphrase(headerPass, env.SYNC_PASSPHRASE);
  if (!valid) {
    return jsonResponse({
      ok: false,
      code: 'UNAUTHORIZED',
      message: '同步口令错误，请检查你在 Cloudflare 后台设置的 SYNC_PASSPHRASE。'
    }, 401);
  }
  return null;
}

/* ==========================================================================
   Server-Side Lossless Store Merge (mirrors client Storage.mergeStores)
   ========================================================================== */

function mergeTombstones(a, b) {
  const out = {};
  for (const src of [a, b]) {
    if (!src || typeof src !== 'object') continue;
    for (const k of Object.keys(src)) {
      const ts = Number(src[k]) || 0;
      if (ts > (out[k] || 0)) out[k] = ts;
    }
  }
  const keys = Object.keys(out);
  if (keys.length > 400) {
    keys.sort((x, y) => out[y] - out[x]);
    const trimmed = {};
    for (const k of keys.slice(0, 400)) trimmed[k] = out[k];
    return trimmed;
  }
  return out;
}

function mergeById(incomingArr, existingArr, tombstones) {
  const map = new Map();
  const order = [];
  const addList = (arr, isIncoming) => {
    if (!Array.isArray(arr)) return;
    for (const item of arr) {
      if (!item || !item.id) continue;
      const delAt = tombstones && tombstones[item.id] ? Number(tombstones[item.id]) : 0;
      const itemTs = Number(item.updatedAt) || 0;
      if (delAt > 0 && delAt >= itemTs) continue;

      if (!map.has(item.id)) {
        map.set(item.id, { ...item });
        order.push(item.id);
      } else {
        const prev = map.get(item.id);
        const prevTs = Number(prev.updatedAt) || 0;
        const winner = itemTs > prevTs ? item : (prevTs > itemTs ? prev : (isIncoming ? item : prev));
        const merged = { ...prev, ...winner };
        if (typeof prev.donePomos === 'number' || typeof item.donePomos === 'number') {
          merged.donePomos = Math.max(Number(prev.donePomos) || 0, Number(item.donePomos) || 0);
        }
        if (prev.remindedKey || item.remindedKey) {
          merged.remindedKey = (itemTs >= prevTs ? item.remindedKey : prev.remindedKey) || prev.remindedKey || item.remindedKey;
        }
        map.set(item.id, merged);
      }
    }
  };
  addList(incomingArr, true);
  addList(existingArr, false);
  return order.map((id) => map.get(id));
}

function mergeDay(incomingDay, existingDay, deletedTaskIds, incomingNewer) {
  if (!incomingDay) return existingDay;
  if (!existingDay) return incomingDay;

  const tasks = mergeById(incomingDay.tasks || [], existingDay.tasks || [], deletedTaskIds);
  const sessions = mergeById(incomingDay.sessions || [], existingDay.sessions || [], null);

  const ih = incomingDay.habitChecks || {};
  const eh = existingDay.habitChecks || {};
  const habitChecks = {};
  const hbKeys = new Set([...Object.keys(eh), ...Object.keys(ih)]);
  for (const k of hbKeys) {
    const a = ih[k], b = eh[k];
    if (a && !b) habitChecks[k] = { ...a };
    else if (!a && b) habitChecks[k] = { ...b };
    else if (a && b) {
      const at = Number(a.updatedAt) || 0, bt = Number(b.updatedAt) || 0;
      habitChecks[k] = { ...(at >= bt ? a : b) };
    }
  }

  const im = incomingDay.meals || {};
  const em = existingDay.meals || {};
  const meals = {};
  for (const slot of ['breakfast', 'lunch', 'dinner']) {
    if (im[slot] && !em[slot]) meals[slot] = { ...im[slot] };
    else if (!im[slot] && em[slot]) meals[slot] = { ...em[slot] };
    else if (im[slot] && em[slot]) {
      const it = Number(im[slot].eatenAt) || 0;
      const et = Number(em[slot].eatenAt) || 0;
      meals[slot] = { ...(it >= et ? im[slot] : em[slot]) };
    } else {
      meals[slot] = null;
    }
  }

  const ir = incomingDay.reflection || {};
  const er = existingDay.reflection || {};
  const reflection = {
    energy: incomingNewer ? (ir.energy || er.energy || 4) : (er.energy || ir.energy || 4),
    focusScore: incomingNewer ? (ir.focusScore || er.focusScore || 4) : (er.focusScore || ir.focusScore || 4)
  };
  for (const f of ['highlight', 'friction', 'tomorrow', 'notes']) {
    const iv = String(ir[f] || '');
    const ev = String(er[f] || '');
    if (iv && !ev) reflection[f] = iv;
    else if (!iv && ev) reflection[f] = ev;
    else reflection[f] = incomingNewer ? iv : ev;
  }

  let lockedTaskId = incomingNewer ? (incomingDay.lockedTaskId || existingDay.lockedTaskId) : (existingDay.lockedTaskId || incomingDay.lockedTaskId);
  if (lockedTaskId && !tasks.some((t) => t.id === lockedTaskId)) lockedTaskId = null;

  return {
    tasks,
    lockedTaskId,
    sessions,
    habitChecks,
    meals,
    reflection,
    rolloverDismissed: Boolean(incomingDay.rolloverDismissed || existingDay.rolloverDismissed)
  };
}

export function mergeCloudStores(incoming, existing) {
  if (!existing || typeof existing !== 'object' || !existing.days) return incoming;
  if (!incoming || typeof incoming !== 'object' || !incoming.days) return existing;

  // Never let a demo snapshot wipe real cloud data
  if (incoming.isDemo && !existing.isDemo) return existing;
  if (!incoming.isDemo && existing.isDemo) return incoming;

  const inTs = Number(incoming.updatedAt) || 0;
  const exTs = Number(existing.updatedAt) || 0;
  const incomingNewer = inTs >= exTs;

  const deletedTaskIds = mergeTombstones(incoming.deletedTaskIds, existing.deletedTaskIds);
  const deletedHabitIds = mergeTombstones(incoming.deletedHabitIds, existing.deletedHabitIds);
  const deletedCountdownIds = mergeTombstones(incoming.deletedCountdownIds, existing.deletedCountdownIds);
  const deletedDishIds = mergeTombstones(incoming.deletedDishIds, existing.deletedDishIds);
  const deletedNewsIds = mergeTombstones(incoming.deletedNewsIds, existing.deletedNewsIds);
  const deletedEventIds = mergeTombstones(incoming.deletedEventIds, existing.deletedEventIds);

  const dayKeys = new Set([...Object.keys(existing.days || {}), ...Object.keys(incoming.days || {})]);
  const days = {};
  for (const k of dayKeys) {
    days[k] = mergeDay(incoming.days[k], existing.days[k], deletedTaskIds, incomingNewer);
  }

  const inSetTs = Number(incoming.settingsUpdatedAt) || inTs;
  const exSetTs = Number(existing.settingsUpdatedAt) || exTs;
  const settings = inSetTs >= exSetTs
    ? { ...(existing.settings || {}), ...(incoming.settings || {}) }
    : { ...(incoming.settings || {}), ...(existing.settings || {}) };

  const inFood = incoming.food || { customDishes: [], blockedIds: [] };
  const exFood = existing.food || { customDishes: [], blockedIds: [] };
  const blockedIds = Array.from(new Set([...(inFood.blockedIds || []), ...(exFood.blockedIds || [])]));

  const inInc = incoming.income || { streams: [], entries: [], deletedStreamIds: {}, deletedEntryIds: {} };
  const exInc = existing.income || { streams: [], entries: [], deletedStreamIds: {}, deletedEntryIds: {} };
  const delIncStreams = mergeTombstones(inInc.deletedStreamIds, exInc.deletedStreamIds);
  const delIncEntries = mergeTombstones(inInc.deletedEntryIds, exInc.deletedEntryIds);

  return {
    version: 2,
    isDemo: Boolean(incoming.isDemo && existing.isDemo),
    updatedAt: Math.max(inTs, exTs, Date.now()),
    settingsUpdatedAt: Math.max(inSetTs, exSetTs),
    deletedTaskIds,
    deletedHabitIds,
    deletedCountdownIds,
    deletedDishIds,
    deletedNewsIds,
    deletedEventIds,
    settings,
    days,
    habits: mergeById(incoming.habits || [], existing.habits || [], deletedHabitIds),
    countdowns: mergeById(incoming.countdowns || [], existing.countdowns || [], deletedCountdownIds),
    income: {
      streams: mergeById(inInc.streams || [], exInc.streams || [], delIncStreams),
      entries: mergeById(inInc.entries || [], exInc.entries || [], delIncEntries),
      deletedStreamIds: delIncStreams,
      deletedEntryIds: delIncEntries
    },
    news: mergeById(incoming.news || [], existing.news || [], deletedNewsIds),
    worldEvents: mergeById(incoming.worldEvents || [], existing.worldEvents || [], deletedEventIds),
    food: {
      customDishes: mergeById(inFood.customDishes || [], exFood.customDishes || [], deletedDishIds),
      blockedIds
    }
  };
}

export async function onRequestGet(context) {
  const bindingErr = checkBindings(context.env);
  if (bindingErr) return bindingErr;

  const authErr = await authenticate(context.request, context.env);
  if (authErr) return authErr;

  try {
    const url = new URL(context.request.url);
    const since = Number(url.searchParams.get('since') || 0);

    const raw = await context.env.AETHER_KV.get(KV_DATA_KEY);
    if (!raw) {
      return jsonResponse({ ok: true, empty: true, unchanged: false, updatedAt: 0, data: null }, 200);
    }
    const parsed = JSON.parse(raw);
    const updatedAt = Number(parsed.updatedAt) || 0;

    if (since > 0 && updatedAt > 0 && updatedAt <= since) {
      return jsonResponse({ ok: true, empty: false, unchanged: true, updatedAt }, 200);
    }

    return jsonResponse({
      ok: true,
      empty: false,
      unchanged: false,
      updatedAt,
      data: parsed.data || null
    }, 200);
  } catch (err) {
    return jsonResponse({ ok: false, code: 'READ_ERROR', message: '读取云端数据失败' }, 500);
  }
}

export async function onRequestPut(context) {
  const bindingErr = checkBindings(context.env);
  if (bindingErr) return bindingErr;

  const authErr = await authenticate(context.request, context.env);
  if (authErr) return authErr;

  const contentLength = Number(context.request.headers.get('Content-Length') || 0);
  if (contentLength > MAX_PAYLOAD_BYTES) {
    return jsonResponse({ ok: false, code: 'PAYLOAD_TOO_LARGE', message: '同步数据超过 2MB 上限' }, 413);
  }

  try {
    const text = await context.request.text();
    if (text.length > MAX_PAYLOAD_BYTES) {
      return jsonResponse({ ok: false, code: 'PAYLOAD_TOO_LARGE', message: '同步数据超过 2MB 上限' }, 413);
    }
    const body = JSON.parse(text);
    if (!body || typeof body !== 'object' || !body.data || typeof body.data !== 'object') {
      return jsonResponse({ ok: false, code: 'INVALID_BODY', message: '无效的数据格式' }, 400);
    }

    // Read existing cloud snapshot first and perform lossless merge (unless explicit forceOverwrite)
    let finalData = body.data;
    if (!body.forceOverwrite) {
      try {
        const existingRaw = await context.env.AETHER_KV.get(KV_DATA_KEY);
        if (existingRaw) {
          const existingParsed = JSON.parse(existingRaw);
          if (existingParsed && existingParsed.data && typeof existingParsed.data === 'object') {
            finalData = mergeCloudStores(body.data, existingParsed.data);
          }
        }
      } catch (e) {}
    }

    const updatedAt = Date.now();
    finalData.updatedAt = updatedAt;
    const record = {
      updatedAt,
      data: finalData
    };

    await context.env.AETHER_KV.put(KV_DATA_KEY, JSON.stringify(record));
    return jsonResponse({ ok: true, updatedAt, data: finalData }, 200);
  } catch (err) {
    return jsonResponse({ ok: false, code: 'WRITE_ERROR', message: '写入云端数据失败' }, 500);
  }
}
