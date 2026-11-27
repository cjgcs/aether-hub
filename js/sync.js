/* ==========================================================================
   AETHER HUB // Client Cloud Sync Engine (Cloudflare Pages KV + Graceful Local Fallback)
   Works seamlessly on custom domain (Cloudflare Pages) & stays silent offline/file://.
   ========================================================================== */

(function () {
  'use strict';

  window.Aether = window.Aether || {};

  var SYNC_CFG_KEY = 'aether_sync_cfg_v1';
  var pushTimer = null;
  var statusListener = function () {};
  var state = {
    status: 'local', // 'local' | 'syncing' | 'synced' | 'error'
    lastSyncAt: 0,
    lastError: ''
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
    try {
      localStorage.setItem(SYNC_CFG_KEY, JSON.stringify(cfg));
    } catch (e) {}
  }

  function clearConfig() {
    saveConfig({ enabled: false, passphrase: '', lastSyncAt: 0 });
    setStatus('local', '');
  }

  function setStatus(nextStatus, errMsg) {
    state.status = nextStatus;
    state.lastError = errMsg || '';
    statusListener(Object.assign({}, state, { enabled: loadConfig().enabled }));
  }

  function apiRequest(method, passphrase, bodyObj) {
    if (!isCloudCapable()) {
      return Promise.reject(new Error('当前为本地文件打开模式，部署到 Cloudflare Pages 后即可启用云端同步'));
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
    return fetch('/api/sync', opts).then(function (res) {
      if (res.status === 404) {
        throw new Error('未检测到 /api/sync 云端接口（本地预览属正常现象，部署到 Cloudflare Pages 后生效）');
      }
      return res.json().catch(function () {
        throw new Error('云端接口返回异常（HTTP ' + res.status + '）');
      }).then(function (json) {
        if (!res.ok || !json.ok) {
          throw new Error((json && json.message) || ('同步失败（HTTP ' + res.status + '）'));
        }
        return json;
      });
    });
  }

  function pull(passphraseOverride) {
    var cfg = loadConfig();
    var pass = passphraseOverride !== undefined ? passphraseOverride : cfg.passphrase;
    if (!pass || !isCloudCapable()) {
      return Promise.resolve({ skipped: true });
    }

    setStatus('syncing', '');
    return apiRequest('GET', pass).then(function (res) {
      var nextCfg = { enabled: true, passphrase: pass, lastSyncAt: res.updatedAt || Date.now() };
      saveConfig(nextCfg);
      state.lastSyncAt = nextCfg.lastSyncAt;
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
    if (!pass || !isCloudCapable()) {
      return Promise.resolve({ skipped: true });
    }

    setStatus('syncing', '');
    return apiRequest('PUT', pass, { data: storeObj }).then(function (res) {
      var ts = res.updatedAt || Date.now();
      saveConfig({ enabled: true, passphrase: pass, lastSyncAt: ts });
      state.lastSyncAt = ts;
      setStatus('synced', '');
      return res;
    }).catch(function (err) {
      setStatus('error', err.message);
      throw err;
    });
  }

  function schedulePush(storeObj) {
    var cfg = loadConfig();
    if (!cfg.enabled || !cfg.passphrase || !isCloudCapable()) return;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(function () {
      pushNow(storeObj).catch(function () {});
    }, 1200);
  }

  window.Aether.Sync = {
    isCloudCapable: isCloudCapable,
    loadConfig: loadConfig,
    clearConfig: clearConfig,
    pull: pull,
    pushNow: pushNow,
    schedulePush: schedulePush,
    getState: function () { return Object.assign({}, state, { enabled: loadConfig().enabled }); },
    onStatusChange: function (fn) { statusListener = fn || function () {}; }
  };
})();
