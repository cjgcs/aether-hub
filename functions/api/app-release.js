// Cloudflare Pages Function: GET /api/app-release
// Provides fast, China-accessible GitHub Release metadata & streaming APK/IPA proxy
// for CJA Android / iOS in-app OTA update checks (with rate-limit-proof fallback).

const REPO = 'cjgcs/personapp';
const LATEST_API = `https://api.github.com/repos/${REPO}/releases/latest`;
const LATEST_WEB = `https://github.com/${REPO}/releases/latest`;

function corsHeaders(extra = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    ...extra
  };
}

function jsonResponse(payload, status = 200, cacheSec = 120) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: corsHeaders({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${cacheSec}, s-maxage=${cacheSec}`
    })
  });
}

function pickAsset(assets, ext, preferToken) {
  if (!Array.isArray(assets)) return null;
  const matching = assets.filter(
    (a) => a && typeof a.name === 'string' && a.name.toLowerCase().endsWith(ext)
  );
  if (!matching.length) return null;
  if (preferToken) {
    const preferred = matching.find((a) => a.name.toLowerCase().includes(preferToken));
    if (preferred) return preferred;
  }
  return matching[0];
}

function normalizeVersion(tag) {
  return String(tag || '').trim().replace(/^v/i, '');
}

async function fetchViaGitHubApi(env) {
  const headers = {
    'Accept': 'application/vnd.github+json',
    'User-Agent': 'CJA-AetherHub-Updater/1.0'
  };
  if (env && env.GITHUB_TOKEN) {
    headers['Authorization'] = `Bearer ${String(env.GITHUB_TOKEN).trim()}`;
  }
  const res = await fetch(LATEST_API, {
    headers,
    cf: { cacheTtl: 180, cacheEverything: true }
  });
  if (!res.ok) {
    throw new Error(`GitHub API HTTP ${res.status}`);
  }
  const data = await res.json();
  return {
    tag: String(data.tag_name || '').trim(),
    name: String(data.name || ''),
    publishedAt: String(data.published_at || ''),
    releaseUrl: String(data.html_url || `https://github.com/${REPO}/releases/latest`),
    notes: String(data.body || '').trim(),
    assets: Array.isArray(data.assets) ? data.assets : []
  };
}

// Rate-limit-proof fallback using GitHub web redirect + expanded_assets + raw RELEASE_NOTES.md
async function fetchViaGitHubWeb() {
  const redir = await fetch(LATEST_WEB, {
    redirect: 'manual',
    headers: { 'User-Agent': 'CJA-AetherHub-Updater/1.0' }
  });
  let location = redir.headers.get('location') || '';
  if (!location && redir.ok) {
    location = redir.url || '';
  }
  const tagMatch = location.match(/\/releases\/tag\/([^/?#]+)/);
  if (!tagMatch) {
    throw new Error('Could not resolve latest release tag from GitHub');
  }
  const tag = decodeURIComponent(tagMatch[1]);
  const releaseUrl = `https://github.com/${REPO}/releases/tag/${encodeURIComponent(tag)}`;

  const [assetsRes, notesRes] = await Promise.all([
    fetch(`https://github.com/${REPO}/releases/expanded_assets/${encodeURIComponent(tag)}`, {
      headers: { 'User-Agent': 'CJA-AetherHub-Updater/1.0' }
    }),
    fetch(`https://raw.githubusercontent.com/${REPO}/${encodeURIComponent(tag)}/RELEASE_NOTES.md`, {
      headers: { 'User-Agent': 'CJA-AetherHub-Updater/1.0' }
    }).catch(() => null)
  ]);

  const assets = [];
  if (assetsRes.ok) {
    const html = await assetsRes.text();
    const re = /href="(\/[^"]+\/releases\/download\/[^"]+\.(?:apk|ipa))"/gi;
    const seen = new Set();
    let m;
    while ((m = re.exec(html)) !== null) {
      const path = m[1];
      if (seen.has(path)) continue;
      seen.add(path);
      const name = decodeURIComponent(path.split('/').pop() || '');
      assets.push({
        name,
        size: 0,
        browser_download_url: `https://github.com${path}`
      });
    }
  }

  let notes = '';
  if (notesRes && notesRes.ok) {
    const rawNotes = await notesRes.text();
    notes = rawNotes.replace(/<!--[\s\S]*?-->/g, '').trim();
  }

  return {
    tag,
    name: `CJA ${tag} (Android + iOS)`,
    publishedAt: '',
    releaseUrl,
    notes,
    assets
  };
}

async function fetchLatestRelease(env) {
  try {
    return await fetchViaGitHubApi(env);
  } catch (_apiErr) {
    return await fetchViaGitHubWeb();
  }
}

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405, 0);
  }

  try {
    const url = new URL(request.url);
    const downloadPlatform = (url.searchParams.get('download') || '').toLowerCase();
    const release = await fetchLatestRelease(env);

    const tag = release.tag;
    const version = normalizeVersion(tag);
    const apkAsset = pickAsset(release.assets, '.apk', 'release');
    const ipaAsset = pickAsset(release.assets, '.ipa', 'signed');

    // Optional streaming binary proxy for reliable China mobile downloads without VPN
    if (downloadPlatform === 'android' || downloadPlatform === 'ios') {
      const target = downloadPlatform === 'android' ? apkAsset : ipaAsset;
      if (!target || !target.browser_download_url) {
        return jsonResponse({ ok: false, error: `No ${downloadPlatform} asset found in ${tag}` }, 404, 30);
      }
      const upstream = await fetch(target.browser_download_url, {
        method: request.method,
        redirect: 'follow',
        headers: {
          'User-Agent': 'CJA-AetherHub-Updater/1.0',
          'Accept': 'application/octet-stream'
        }
      });
      if (!upstream.ok) {
        return jsonResponse({ ok: false, error: `Upstream download HTTP ${upstream.status}` }, 502, 0);
      }

      const outHeaders = new Headers(corsHeaders({
        'Content-Type': downloadPlatform === 'android'
          ? 'application/vnd.android.package-archive'
          : 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${target.name}"`,
        'Cache-Control': 'public, max-age=3600'
      }));
      const contentLength = upstream.headers.get('content-length') || (target.size ? String(target.size) : '');
      if (contentLength) {
        outHeaders.set('Content-Length', contentLength);
      }
      return new Response(request.method === 'HEAD' ? null : upstream.body, {
        status: 200,
        headers: outHeaders
      });
    }

    const origin = url.origin;
    const tagParam = tag ? `&tag=${encodeURIComponent(tag)}` : '';

    return jsonResponse({
      ok: true,
      repo: REPO,
      tag,
      version,
      name: release.name || `CJA ${tag}`,
      publishedAt: release.publishedAt || '',
      releaseUrl: release.releaseUrl || `https://github.com/${REPO}/releases/latest`,
      notes: release.notes || '',
      android: apkAsset ? {
        name: apkAsset.name,
        size: apkAsset.size || 0,
        directUrl: apkAsset.browser_download_url,
        proxyUrl: `${origin}/api/app-release?download=android${tagParam}`
      } : null,
      ios: ipaAsset ? {
        name: ipaAsset.name,
        size: ipaAsset.size || 0,
        directUrl: ipaAsset.browser_download_url,
        proxyUrl: `${origin}/api/app-release?download=ios${tagParam}`
      } : null
    }, 200, 120);
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? err.message : 'Failed to fetch latest release'
    }, 502, 0);
  }
}
