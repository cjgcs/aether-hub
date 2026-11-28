/* ==========================================================================
   AETHER HUB // Cloudflare Pages Function: Smart 5s Cross-Device Sync API
   Route: /api/sync (GET / PUT)
   Supports GET /api/sync?since=<updatedAt> for lightweight unchanged polling.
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

    // Fast path for 5-second polling when nothing changed remotely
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

    const updatedAt = Date.now();
    const record = {
      updatedAt,
      data: body.data
    };

    await context.env.AETHER_KV.put(KV_DATA_KEY, JSON.stringify(record));
    return jsonResponse({ ok: true, updatedAt }, 200);
  } catch (err) {
    return jsonResponse({ ok: false, code: 'WRITE_ERROR', message: '写入云端数据失败' }, 500);
  }
}
