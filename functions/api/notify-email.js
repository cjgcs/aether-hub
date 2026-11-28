/* ==========================================================================
   AETHER HUB // Cloudflare Pages Function: Task Reminder Email Dispatcher
   Route: POST /api/notify-email
   Bindings required in Cloudflare Pages Settings:
     - Secret: SYNC_PASSPHRASE (reused for secure auth)
     - Secret: RESEND_API_KEY (free Resend account: 100 emails/day)
     - Optional Var: RESEND_FROM (defaults to "AETHER HUB <onboarding@resend.dev>")
   ========================================================================== */

const MAX_BODY_BYTES = 16 * 1024;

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
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function onRequestPost(context) {
  const { env, request } = context;

  if (!env || !env.SYNC_PASSPHRASE) {
    return jsonResponse({ ok: false, code: 'SECRET_NOT_SET', message: '请先在 Cloudflare Pages 后台设置 SYNC_PASSPHRASE 同步口令' }, 503);
  }

  const headerPass = request.headers.get('X-Aether-Passphrase') || '';
  const valid = await verifyPassphrase(headerPass, env.SYNC_PASSPHRASE);
  if (!valid) {
    return jsonResponse({ ok: false, code: 'UNAUTHORIZED', message: '口令校验失败，请先连接云同步口令' }, 401);
  }

  if (!env.RESEND_API_KEY) {
    return jsonResponse({
      ok: false,
      code: 'EMAIL_NOT_CONFIGURED',
      message: '尚未在 Cloudflare Pages 后台配置 RESEND_API_KEY（免费发信密钥），请查看 DEPLOY.md 完成 1 分钟配置。'
    }, 503);
  }

  const contentLength = Number(request.headers.get('Content-Length') || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return jsonResponse({ ok: false, code: 'PAYLOAD_TOO_LARGE', message: '请求体过大' }, 413);
  }

  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return jsonResponse({ ok: false, code: 'PAYLOAD_TOO_LARGE', message: '请求体过大' }, 413);
    }
    const body = JSON.parse(raw);
    const to = String(body.to || env.DEFAULT_NOTIFY_EMAIL || 'q13732354249@gmail.com').trim();
    const title = String(body.title || '待办提醒').trim();
    const dueDate = String(body.dueDate || '').trim();
    const dueTime = String(body.dueTime || '').trim();
    const priority = String(body.priority || 'P1').trim();
    const note = String(body.note || '').trim();

    if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      return jsonResponse({ ok: false, code: 'INVALID_EMAIL', message: '收件邮箱格式无效，请在系统设置中填写正确的收件邮箱' }, 400);
    }

    const fromAddr = String(env.RESEND_FROM || 'AETHER HUB <onboarding@resend.dev>').trim();
    const subject = `[AETHER 待办提醒 · ${priority}] ${title}`;
    const html = [
      '<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:14px;background:#ffffff;">',
      '  <div style="font-size:12px;font-weight:700;color:#4285f4;letter-spacing:0.08em;margin-bottom:8px;">AETHER HUB // 待办定时提醒</div>',
      '  <h2 style="margin:0 0 12px;font-size:20px;color:#202124;">' + escapeHtml(title) + '</h2>',
      '  <div style="padding:12px 14px;border-radius:10px;background:#f4f7fc;color:#3c4043;font-size:14px;line-height:1.7;">',
      '    <div><strong>优先级：</strong>' + escapeHtml(priority) + '</div>',
      (dueDate || dueTime) ? '    <div><strong>计划时间：</strong>' + escapeHtml((dueDate + ' ' + dueTime).trim()) + '</div>' : '',
      note ? '    <div><strong>备注说明：</strong>' + escapeHtml(note) + '</div>' : '',
      '  </div>',
      '  <div style="margin-top:16px;font-size:12px;color:#80868b;">来自你的个人效率看板 · 请及时处理</div>',
      '</div>'
    ].join('\n');

    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + env.RESEND_API_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: fromAddr,
        to: [to],
        subject,
        html
      })
    });

    const resendData = await resendRes.json().catch(() => ({}));
    if (!resendRes.ok) {
      return jsonResponse({
        ok: false,
        code: 'RESEND_ERROR',
        message: (resendData && resendData.message) || ('邮件发送失败（HTTP ' + resendRes.status + '）')
      }, 502);
    }

    return jsonResponse({ ok: true, id: resendData.id || null }, 200);
  } catch (err) {
    return jsonResponse({ ok: false, code: 'SEND_ERROR', message: '发送提醒邮件异常' }, 500);
  }
}
