/* ==========================================================================
   AETHER HUB // Smart 5-Second Bidirectional Cloud Sync Engine
   - Polls cloud every 5s when tab is visible using lightweight ?since=<ts>
   - Dirty-flag auto-uploads local changes within 5s (protects KV 1,000/day free writes!)
   - Pauses polling cleanly when tab is hidden; resumes immediately on focus
   ========================================================================== */

(function () {
  'use strict';

  window.Aether = window.Aether || {};

  var SYNC_CFG_KEY = 'aether_sync_cfg_v1';
  var POLL_INTERVAL_MS = 5000;

  var pollTimer = null;
  var pushDebounce = null;
  var inFlight = false;
  var isDirty = false;
  var pendingStore = null;

  var statusListener = function () {};
  var remoteUpdateListener = function () {};

  var state = {
    status: 'local', // 'local' | 'syncing' | 'synced' | 'error'
    lastSyncAt: 0,
    lastError: '',
    polling: false
  };

  function isCloudCapable() {
    var proto = window.location && window.location.protocol;
    return proto === 'https:' || proto === 'http:';
  }

  function loadConfig() {
    try {
      var raw = localStorage.getItem(SYNC_CFG_KEY);
      if (!raw) return { enabled: false, passphrase: '', lastSyncAt: 0 };
      var parsed = JSON.parse(raw);
      return {
        enabled: Boolean(parsed.enabled && parsed.passphrase),
        passphrase: String(parsed.passphrase || ''),
        lastSyncAt: Number(parsed.lastSyncAt) || 0
      };
    } catch (e) {
      return { enabled: false, passphrase: '', lastSyncAt: 0 };
    }
  }

  function saveConfig(cfg) {
    try { localStorage.setItem(SYNC_CFG_KEY, JSON.stringify(cfg)); } catch (e) {}
  }

  function clearConfig() {
    stopAutoSync();
    isDirty = false;
    pendingStore = null;
    saveConfig({ enabled: false, passphrase: '', lastSyncAt: 0 });
    setStatus('local', '');
  }

  function setStatus(nextStatus, errMsg) {
    state.status = nextStatus;
    state.lastError = errMsg || '';
    statusListener(Object.assign({}, state, { enabled: loadConfig().enabled }));
  }

  function apiRequest(path, method, passphrase, bodyObj) {
    if (!isCloudCapable()) {
      return Promise.reject(new Error('当前为本地文件模式，在 https://kb.033330.xyz/ 在线打开后即可启用云同步'));
    }
    var opts = {
      method: method,
      headers: {
        'X-Aether-Passphrase': passphrase,
        'Accept': 'application/json'
      }
    };
    if (bodyObj !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(bodyObj);
    }
    return fetch(path, opts).then(function (res) {
      if (res.status === 404) {
        throw new Error('未检测到云端接口（本地预览属正常现象，部署到 Cloudflare Pages 后生效）');
      }
      return res.json().catch(function () {
        throw new Error('云端接口返回异常（HTTP ' + res.status + '）');
      }).then(function (json) {
        if (!res.ok || !json.ok) {
          throw new Error((json && json.message) || ('请求失败（HTTP ' + res.status + '）'));
        }
        return json;
      });
    });
  }

  function pull(passphraseOverride, sinceTs) {
    var cfg = loadConfig();
    var pass = passphraseOverride !== undefined ? passphraseOverride : cfg.passphrase;
    if (!pass || !isCloudCapable()) return Promise.resolve({ skipped: true });

    var query = (sinceTs && sinceTs > 0) ? ('?since=' + encodeURIComponent(String(sinceTs))) : '';
    var showSpinner = !sinceTs; // silent background poll avoids UI flicker every 5s
    if (showSpinner) setStatus('syncing', '');

    return apiRequest('/api/sync' + query, 'GET', pass).then(function (res) {
      var ts = res.updatedAt || cfg.lastSyncAt || Date.now();
      saveConfig({ enabled: true, passphrase: pass, lastSyncAt: ts });
      state.lastSyncAt = ts;
      setStatus('synced', '');
      return res;
    }).catch(function (err) {
      setStatus('error', err.message);
      throw err;
    });
  }

  function pushNow(storeObj, passphraseOverride) {
    var cfg = loadConfig();
    var pass = passphraseOverride !== undefined ? passphraseOverride : cfg.passphrase;
    if (!pass || !isCloudCapable()) return Promise.resolve({ skipped: true });

    isDirty = false;
    pendingStore = null;
    setStatus('syncing', '');

    return apiRequest('/api/sync', 'PUT', pass, { data: storeObj }).then(function (res) {
      var ts = res.updatedAt || Date.now();
      saveConfig({ enabled: true, passphrase: pass, lastSyncAt: ts });
      state.lastSyncAt = ts;
      setStatus('synced', '');
      return res;
    }).catch(function (err) {
      isDirty = true;
      pendingStore = storeObj;
      setStatus('error', err.message);
      throw err;
    });
  }

  function schedulePush(storeObj) {
    var cfg = loadConfig();
    if (!cfg.enabled || !cfg.passphrase || !isCloudCapable()) return;
    isDirty = true;
    pendingStore = storeObj;

    // Fast debounce (1.5s after edit) so changes upload promptly without spamming per keystroke
    if (pushDebounce) clearTimeout(pushDebounce);
    pushDebounce = setTimeout(function () {
      if (isDirty && pendingStore && !inFlight) {
        runCycle();
      }
    }, 1500);
  }

  function runCycle() {
    var cfg = loadConfig();
    if (!cfg.enabled || !cfg.passphrase || !isCloudCapable()) return;
    if (inFlight) return;

    inFlight = true;

    // Priority 1: If local has unsaved changes, upload first (only writes KV when dirty!)
    if (isDirty && pendingStore) {
      var toUpload = pendingStore;
      pushNow(toUpload, cfg.passphrase)
        .catch(function () {})
        .finally(function () { inFlight = false; });
      return;
    }

    // Priority 2: Otherwise lightweight 5s check for remote updates (?since=lastSyncAt)
    pull(cfg.passphrase, cfg.lastSyncAt || state.lastSyncAt || 0)
      .then(function (res) {
        if (res && !res.skipped && !res.empty && !res.unchanged && res.data) {
          remoteUpdateListener(res);
        }
      })
      .catch(function () {})
      .finally(function () { inFlight = false; });
  }

  function startAutoSync() {
    stopAutoSync();
    var cfg = loadConfig();
    if (!cfg.enabled || !cfg.passphrase || !isCloudCapable()) return;
    state.polling = true;
    pollTimer = setInterval(function () {
      if (document.visibilityState === 'hidden') return;
      runCycle();
    }, POLL_INTERVAL_MS);
  }

  function stopAutoSync() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    state.polling = false;
  }

  // Send reminder email through Cloudflare Pages Function (/api/notify-email)
  function sendReminderEmail(payload, passphraseOverride) {
    var cfg = loadConfig();
    var pass = passphraseOverride !== undefined ? passphraseOverride : cfg.passphrase;
    if (!pass) {
      return Promise.reject(new Error('请先在设置中连接云同步口令，再使用邮件提醒'));
    }
    return apiRequest('/api/notify-email', 'POST', pass, payload);
  }

  // Resume instant sync when user switches back to this tab / opens PWA on phone
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') {
        var cfg = loadConfig();
        if (cfg.enabled && cfg.passphrase && isCloudCapable()) {
          runCycle();
        }
      }
    });
  }

  window.Aether.Sync = {
    POLL_INTERVAL_MS: POLL_INTERVAL_MS,
    isCloudCapable: isCloudCapable,
    loadConfig: loadConfig,
    clearConfig: clearConfig,
    pull: pull,
    pushNow: pushNow,
    schedulePush: schedulePush,
    startAutoSync: startAutoSync,
    stopAutoSync: stopAutoSync,
    sendReminderEmail: sendReminderEmail,
    getState: function () { return Object.assign({}, state, { enabled: loadConfig().enabled }); },
    onStatusChange: function (fn) { statusListener = fn || function () {}; },
    onRemoteUpdate: function (fn) { remoteUpdateListener = fn || function () {}; }
  };
})();
