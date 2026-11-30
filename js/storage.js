/* ==========================================================================
   AETHER // Storage & Data Model (Pure localStorage, offline-first)
   Backward-compatible with v1 data while adding Theme, News, World Events & Brief.
   ========================================================================== */

(function () {
  'use strict';

  window.Aether = window.Aether || {};

  var STORAGE_KEY = 'aether_cockpit_v1';
  var WEEKDAYS_EN = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  var WEEKDAYS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function formatDateKey(date) {
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
  }

  function parseDateKey(dateKey) {
    var parts = String(dateKey).split('-');
    return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0);
  }

  function todayKey() {
    return formatDateKey(new Date());
  }

  function offsetDateKey(dateKey, deltaDays) {
    var d = parseDateKey(dateKey);
    d.setDate(d.getDate() + deltaDays);
    return formatDateKey(d);
  }

  function getWeekdayEn(dateKey) {
    return WEEKDAYS_EN[parseDateKey(dateKey).getDay()];
  }

  function getWeekdayZh(dateKey) {
    return WEEKDAYS_ZH[parseDateKey(dateKey).getDay()];
  }

  function getLastNDaysKeys(endDateKey, n) {
    var arr = [];
    for (var i = n - 1; i >= 0; i--) {
      arr.push(offsetDateKey(endDateKey, -i));
    }
    return arr;
  }

  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function defaultSettings() {
    return {
      theme: 'light',
      focusMin: 25,
      shortBreakMin: 5,
      longBreakMin: 15,
      autoStartBreak: false,
      soundChime: true,
      includeYaml: true,
      includeBriefing: true,
      ambientVolume: 35,
      notifyEmail: 'q13732354249@gmail.com',
      autoSync5s: true,
      ratesPinned: ['USD', 'HKD', 'EUR', 'GBP', 'JPY', 'BTC', 'USDT'],
      ratesColorMode: 'cn', // 'cn' (红涨绿跌) | 'intl' (绿涨红跌)
      weatherCity: null // null = auto IP detect; or { name, admin, country, lat, lon }
    };
  }

  function createEmptyDay() {
    return {
      tasks: [],
      lockedTaskId: null,
      sessions: [],
      habitChecks: {},
      meals: {
        breakfast: null,
        lunch: null,
        dinner: null
      },
      reflection: {
        energy: 4,
        focusScore: 4,
        highlight: '',
        friction: '',
        tomorrow: '',
        notes: ''
      },
      rolloverDismissed: false
    };
  }

  function defaultHabits() {
    return [
      { id: 'hb_water', name: '喝水 8 杯', icon: '💧', color: 'blue', updatedAt: 1 },
      { id: 'hb_sport', name: '运动 30 分钟', icon: '🏃', color: 'green', updatedAt: 1 },
      { id: 'hb_read',  name: '阅读 / 学习', icon: '📖', color: 'purple', updatedAt: 1 },
      { id: 'hb_sleep', name: '早睡不熬夜', icon: '🌙', color: 'yellow', updatedAt: 1 }
    ];
  }

  function defaultCountdowns() {
    var today = todayKey();
    var y = Number(today.slice(0, 4)) || 2026;
    return [
      { id: 'cd_payday',  title: '发薪日',   icon: '💰', targetDate: today.slice(0, 8) + '15', repeat: 'monthly', color: 'yellow', updatedAt: 1 },
      { id: 'cd_newyear', title: '元旦假期', icon: '🎉', targetDate: (y + 1) + '-01-01',       repeat: 'yearly',  color: 'red',    updatedAt: 1 }
    ];
  }

  function daysInMonth(year, month1Based) {
    return new Date(year, month1Based, 0).getDate();
  }

  function computeCountdownStatus(cd, baseDateKey) {
    var baseKey = baseDateKey || todayKey();
    var baseDate = parseDateKey(baseKey);
    var baseMs = Date.UTC(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
    var parts = String(cd.targetDate || baseKey).split('-');
    var ty = Number(parts[0]) || baseDate.getFullYear();
    var tm = Number(parts[1]) || (baseDate.getMonth() + 1);
    var td = Number(parts[2]) || baseDate.getDate();
    var repeat = cd.repeat || 'none';

    var nextY = ty, nextM = tm, nextD = td;
    if (repeat === 'monthly') {
      nextY = baseDate.getFullYear();
      nextM = baseDate.getMonth() + 1;
      nextD = Math.min(td, daysInMonth(nextY, nextM));
      var candMs = Date.UTC(nextY, nextM - 1, nextD);
      if (candMs < baseMs) {
        nextM += 1;
        if (nextM > 12) { nextM = 1; nextY += 1; }
        nextD = Math.min(td, daysInMonth(nextY, nextM));
      }
    } else if (repeat === 'yearly') {
      nextY = baseDate.getFullYear();
      nextM = tm;
      nextD = Math.min(td, daysInMonth(nextY, nextM));
      var candYMs = Date.UTC(nextY, nextM - 1, nextD);
      if (candYMs < baseMs) {
        nextY += 1;
        nextD = Math.min(td, daysInMonth(nextY, nextM));
      }
    }

    var targetMs = Date.UTC(nextY, nextM - 1, nextD);
    var diffDays = Math.round((targetMs - baseMs) / 86400000);
    var nextDateKey = nextY + '-' + pad2(nextM) + '-' + pad2(nextD);

    if (diffDays === 0) {
      return { days: 0, signedDays: 0, kind: 'today', nextDate: nextDateKey, repeatLabel: repeat === 'monthly' ? '每月' : (repeat === 'yearly' ? '每年' : '单次') };
    }
    if (diffDays > 0) {
      return { days: diffDays, signedDays: diffDays, kind: 'upcoming', nextDate: nextDateKey, repeatLabel: repeat === 'monthly' ? '每月' : (repeat === 'yearly' ? '每年' : '单次') };
    }
    return { days: Math.abs(diffDays), signedDays: diffDays, kind: 'past', nextDate: nextDateKey, repeatLabel: '纪念' };
  }

  function isHabitDone(day, habitId) {
    if (!day || !day.habitChecks || !habitId) return false;
    var rec = day.habitChecks[habitId];
    return Boolean(rec && rec.done);
  }

  function toggleHabitCheck(store, dateKey, habitId) {
    var day = ensureDay(store, dateKey);
    if (!day.habitChecks || typeof day.habitChecks !== 'object') day.habitChecks = {};
    var nextDone = !isHabitDone(day, habitId);
    day.habitChecks[habitId] = { done: nextDone, updatedAt: Date.now() };
    return nextDone;
  }

  function computeHabitStreak(store, habitId, refDateKey) {
    var curKey = refDateKey || todayKey();
    var day0 = store.days && store.days[curKey];
    var doneToday = isHabitDone(day0, habitId);
    var cursor = doneToday ? curKey : offsetDateKey(curKey, -1);
    var streak = 0;
    for (var i = 0; i < 365; i++) {
      var d = store.days && store.days[cursor];
      if (!isHabitDone(d, habitId)) break;
      streak += 1;
      cursor = offsetDateKey(cursor, -1);
    }
    return { streak: streak, doneToday: doneToday };
  }

  function defaultFoodState() {
    return window.Aether.Food ? window.Aether.Food.createDefaultFoodState() : { customDishes: [], blockedIds: [] };
  }

  function defaultNewsList() {
    return window.Aether.News ? window.Aether.News.createDefaultNews() : [];
  }

  function defaultWorldEventsList() {
    return window.Aether.World ? window.Aether.World.createDefaultEvents() : [];
  }

  function createEmptyStore(existingSettings, existingNews, existingEvents, existingFood, existingHabits, existingCountdowns) {
    var today = todayKey();
    var store = {
      version: 2,
      isDemo: false,
      updatedAt: Date.now(),
      settingsUpdatedAt: Date.now(),
      deletedTaskIds: {},
      deletedHabitIds: {},
      deletedCountdownIds: {},
      deletedDishIds: {},
      deletedNewsIds: {},
      deletedEventIds: {},
      settings: Object.assign(defaultSettings(), existingSettings || {}),
      days: {},
      habits: Array.isArray(existingHabits) ? existingHabits : defaultHabits(),
      countdowns: Array.isArray(existingCountdowns) ? existingCountdowns : defaultCountdowns(),
      news: Array.isArray(existingNews) && existingNews.length ? existingNews : defaultNewsList(),
      worldEvents: Array.isArray(existingEvents) && existingEvents.length ? existingEvents : defaultWorldEventsList(),
      food: existingFood && typeof existingFood === 'object' ? existingFood : defaultFoodState()
    };
    store.days[today] = createEmptyDay();
    return store;
  }

  function createDemoStore(preserveTheme) {
    var today = todayKey();
    var settings = defaultSettings();
    if (preserveTheme) settings.theme = preserveTheme;

    var store = {
      version: 2,
      isDemo: true,
      settings: settings,
      days: {},
      news: defaultNewsList(),
      worldEvents: defaultWorldEventsList(),
      food: defaultFoodState()
    };

    var pastProfiles = [
      { offset: -6, pomos: 3, highlight: '完成新季度个人知识库结构梳理，建立每日 Markdown 归档规范。', friction: '下午临时沟通偏多，切碎了连续思考时间。', tomorrow: '上午优先攻克核心模块原型设计。', energy: 4, focus: 4 },
      { offset: -5, pomos: 5, highlight: '连续 5 个番茄钟零中断推进核心功能开发，心流体验极佳。', friction: '午后略微犯困，短休没有离开座位。', tomorrow: '补齐边界用例并做一次完整自测。', energy: 4, focus: 5 },
      { offset: -4, pomos: 2, highlight: '快速清理积压的 6 项琐碎待办，心理负担显著下降。', friction: '切换任务过于频繁，深度工作时长偏少。', tomorrow: '把 P0 任务放在上午前两个小时集中完成。', energy: 3, focus: 3 },
      { offset: -3, pomos: 6, highlight: '输出完整技术方案文档并同步评审意见，推进效率超出预期。', friction: '傍晚收尾阶段略显疲劳，需注意控制晚间用眼时间。', tomorrow: '根据评审反馈收敛接口细节。', energy: 5, focus: 5 },
      { offset: -2, pomos: 4, highlight: '重构核心状态流，代码复杂度下降近一半。', friction: '早间刷消息花了 20 分钟才进入状态。', tomorrow: '开启静音模式，先跑完第一个番茄钟再看消息。', energy: 4, focus: 4 },
      { offset: -1, pomos: 5, highlight: '顺利完成阶段性里程碑交付，并沉淀了可复用的检查清单。', friction: '文档撰写低估了耗时，比预期多用 1 个番茄。', tomorrow: '进入下一阶段核心仪表盘与复盘体验打磨。', energy: 4, focus: 5 }
    ];

    pastProfiles.forEach(function (p) {
      var key = offsetDateKey(today, p.offset);
      var sessions = [];
      for (var i = 0; i < p.pomos; i++) {
        var h = 9 + Math.floor((i * 35) / 60);
        var m = (i * 35) % 60;
        var endM = m + 25;
        var endH = h + Math.floor(endM / 60);
        endM = endM % 60;
        sessions.push({
          id: uid('ses'),
          startTime: pad2(h) + ':' + pad2(m),
          endTime: pad2(endH) + ':' + pad2(endM),
          durationMin: 25,
          taskTitle: i < 2 ? '深度推进核心主线任务' : '细节打磨与阶段性复盘'
        });
      }
      store.days[key] = {
        tasks: [
          { id: uid('t'), title: '核心主线任务推进', priority: 'P0', est: 3, donePomos: Math.min(3, p.pomos), done: true, createdAt: key },
          { id: uid('t'), title: '日常事项整理与收尾归档', priority: 'P1', est: 2, donePomos: Math.max(0, p.pomos - 3), done: true, createdAt: key }
        ],
        lockedTaskId: null,
        sessions: sessions,
        reflection: {
          energy: p.energy,
          focusScore: p.focus,
          highlight: p.highlight,
          friction: p.friction,
          tomorrow: p.tomorrow,
          notes: '演示历史存档 — 点击顶部「清空示例」即可开始你的真实记录。'
        },
        rolloverDismissed: true
      };
    });

    var focusTaskId = uid('t');
    store.days[today] = {
      tasks: [
        { id: focusTaskId, title: '完成核心项目架构方案评审与文档定稿', priority: 'P0', est: 4, donePomos: 2, done: false, createdAt: today },
        { id: uid('t'), title: '梳理本周关键指标并同步阶段进展', priority: 'P0', est: 2, donePomos: 2, done: true, createdAt: today },
        { id: uid('t'), title: '深度阅读《系统化思考》第三章并记录笔记', priority: 'P1', est: 2, donePomos: 0, done: false, createdAt: today },
        { id: uid('t'), title: '整理桌面与收件箱，归档历史参考资料', priority: 'P2', est: 1, donePomos: 1, done: true, createdAt: today },
        { id: uid('t'), title: '晚间 30 分钟体能恢复与拉伸训练', priority: 'P2', est: 1, donePomos: 0, done: false, createdAt: today }
      ],
      lockedTaskId: focusTaskId,
      sessions: [
        { id: uid('ses'), startTime: '09:10', endTime: '09:35', durationMin: 25, taskTitle: '梳理本周关键指标并同步阶段进展' },
        { id: uid('ses'), startTime: '09:42', endTime: '10:07', durationMin: 25, taskTitle: '梳理本周关键指标并同步阶段进展' },
        { id: uid('ses'), startTime: '10:25', endTime: '10:50', durationMin: 25, taskTitle: '完成核心项目架构方案评审与文档定稿' },
        { id: uid('ses'), startTime: '11:00', endTime: '11:25', durationMin: 25, taskTitle: '完成核心项目架构方案评审与文档定稿' }
      ],
      reflection: {
        energy: 4,
        focusScore: 5,
        highlight: '上午借助番茄锁定机制连续推进 4 个深度时段，顺利完成关键指标梳理并把核心方案写完 70%。',
        friction: '中段有一次临时消息弹窗打断了 5 分钟；已切换为专注时段关闭通知。',
        tomorrow: '1. 收尾方案评审意见并冻结 v1 范围\n2. 预留 2 个整块番茄用于深度阅读与输出',
        notes: '配合“静谧雨声”环境音和全屏 HUD 模式，进入心流的速度明显加快。'
      },
      rolloverDismissed: true
    };

    return store;
  }

  function ensureDay(store, dateKey) {
    if (!store.days) store.days = {};
    if (!store.days[dateKey]) {
      store.days[dateKey] = createEmptyDay();
    } else {
      var d = store.days[dateKey];
      if (!Array.isArray(d.tasks)) d.tasks = [];
      if (!Array.isArray(d.sessions)) d.sessions = [];
      if (!d.habitChecks || typeof d.habitChecks !== 'object') d.habitChecks = {};
      if (!d.meals || typeof d.meals !== 'object') d.meals = { breakfast: null, lunch: null, dinner: null };
      if (!d.reflection) d.reflection = createEmptyDay().reflection;
    }
    return store.days[dateKey];
  }

  function hydrateStore(parsed) {
    parsed.version = 2;
    parsed.settings = Object.assign(defaultSettings(), parsed.settings || {});
    if (!parsed.settings.notifyEmail) {
      parsed.settings.notifyEmail = 'q13732354249@gmail.com';
    }
    if (!Array.isArray(parsed.settings.ratesPinned) || parsed.settings.ratesPinned.length === 0) {
      parsed.settings.ratesPinned = ['USD', 'HKD', 'EUR', 'GBP', 'JPY', 'BTC', 'USDT'];
    }
    if (parsed.settings.ratesColorMode !== 'intl') {
      parsed.settings.ratesColorMode = 'cn';
    }
    if (parsed.settings.weatherCity && typeof parsed.settings.weatherCity !== 'object') {
      parsed.settings.weatherCity = null;
    }
    if (!Array.isArray(parsed.news) || parsed.news.length === 0) {
      parsed.news = defaultNewsList();
    }
    if (!Array.isArray(parsed.worldEvents) || parsed.worldEvents.length === 0) {
      parsed.worldEvents = defaultWorldEventsList();
    }
    if (!parsed.food || typeof parsed.food !== 'object') {
      parsed.food = defaultFoodState();
    } else {
      if (!Array.isArray(parsed.food.customDishes)) parsed.food.customDishes = [];
      if (!Array.isArray(parsed.food.blockedIds)) parsed.food.blockedIds = [];
    }
    if (!parsed.deletedTaskIds || typeof parsed.deletedTaskIds !== 'object') parsed.deletedTaskIds = {};
    if (!parsed.deletedHabitIds || typeof parsed.deletedHabitIds !== 'object') parsed.deletedHabitIds = {};
    if (!parsed.deletedCountdownIds || typeof parsed.deletedCountdownIds !== 'object') parsed.deletedCountdownIds = {};
    if (!parsed.deletedDishIds || typeof parsed.deletedDishIds !== 'object') parsed.deletedDishIds = {};
    if (!parsed.deletedNewsIds || typeof parsed.deletedNewsIds !== 'object') parsed.deletedNewsIds = {};
    if (!parsed.deletedEventIds || typeof parsed.deletedEventIds !== 'object') parsed.deletedEventIds = {};
    if (!Array.isArray(parsed.habits)) {
      parsed.habits = defaultHabits().filter(function (h) { return !parsed.deletedHabitIds[h.id]; });
    }
    if (!Array.isArray(parsed.countdowns)) {
      parsed.countdowns = defaultCountdowns().filter(function (c) { return !parsed.deletedCountdownIds[c.id]; });
    }
    ensureDay(parsed, todayKey());
    return parsed;
  }

  function mergeTombstones(a, b) {
    var out = {};
    [a, b].forEach(function (src) {
      if (!src || typeof src !== 'object') return;
      Object.keys(src).forEach(function (k) {
        var ts = Number(src[k]) || 0;
        if (ts > (out[k] || 0)) out[k] = ts;
      });
    });
    // Trim oldest entries if map ever exceeds 400 tombstones
    var keys = Object.keys(out);
    if (keys.length > 400) {
      keys.sort(function (x, y) { return out[y] - out[x]; });
      var trimmed = {};
      keys.slice(0, 400).forEach(function (k) { trimmed[k] = out[k]; });
      return trimmed;
    }
    return out;
  }

  function mergeById(localArr, remoteArr, tombstones, preferLocal) {
    var map = {};
    var order = [];
    var addList = function (arr, isLocal) {
      if (!Array.isArray(arr)) return;
      arr.forEach(function (item) {
        if (!item || !item.id) return;
        var delAt = tombstones && tombstones[item.id] ? Number(tombstones[item.id]) : 0;
        var itemTs = Number(item.updatedAt) || 0;
        if (delAt > 0 && delAt >= itemTs) return;

        if (!map[item.id]) {
          map[item.id] = Object.assign({}, item);
          order.push(item.id);
        } else {
          var prev = map[item.id];
          var prevTs = Number(prev.updatedAt) || 0;
          var winner = (itemTs > prevTs) ? item : (prevTs > itemTs ? prev : (isLocal && preferLocal ? item : prev));
          var merged = Object.assign({}, prev, winner);
          // Preserve monotonic task fields cleanly
          if (typeof prev.donePomos === 'number' || typeof item.donePomos === 'number') {
            merged.donePomos = Math.max(Number(prev.donePomos) || 0, Number(item.donePomos) || 0);
          }
          if (prev.remindedKey || item.remindedKey) {
            merged.remindedKey = (itemTs >= prevTs ? item.remindedKey : prev.remindedKey) || prev.remindedKey || item.remindedKey;
          }
          map[item.id] = merged;
        }
      });
    };
    if (preferLocal) {
      addList(localArr, true);
      addList(remoteArr, false);
    } else {
      addList(remoteArr, false);
      addList(localArr, true);
    }
    return order.map(function (id) { return map[id]; });
  }

  function mergeDay(localDay, remoteDay, deletedTaskIds, preferLocal) {
    if (!localDay) return JSON.parse(JSON.stringify(remoteDay));
    if (!remoteDay) return JSON.parse(JSON.stringify(localDay));

    var tasks = mergeById(localDay.tasks || [], remoteDay.tasks || [], deletedTaskIds, preferLocal);
    var sessions = mergeById(localDay.sessions || [], remoteDay.sessions || [], null, preferLocal);

    // Merge habitChecks per habitId by newer updatedAt
    var lh = localDay.habitChecks || {};
    var rh = remoteDay.habitChecks || {};
    var habitChecks = {};
    var hbKeys = {};
    Object.keys(lh).forEach(function (k) { hbKeys[k] = true; });
    Object.keys(rh).forEach(function (k) { hbKeys[k] = true; });
    Object.keys(hbKeys).forEach(function (k) {
      var a = lh[k], b = rh[k];
      if (a && !b) habitChecks[k] = Object.assign({}, a);
      else if (!a && b) habitChecks[k] = Object.assign({}, b);
      else if (a && b) {
        var at = Number(a.updatedAt) || 0, bt = Number(b.updatedAt) || 0;
        habitChecks[k] = Object.assign({}, (at > bt || (at === bt && preferLocal)) ? a : b);
      }
    });

    // Merge meals: never overwrite a recorded meal with null
    var lm = localDay.meals || {};
    var rm = remoteDay.meals || {};
    var meals = {};
    ['breakfast', 'lunch', 'dinner'].forEach(function (slot) {
      if (lm[slot] && !rm[slot]) meals[slot] = Object.assign({}, lm[slot]);
      else if (!lm[slot] && rm[slot]) meals[slot] = Object.assign({}, rm[slot]);
      else if (lm[slot] && rm[slot]) {
        var lt = Number(lm[slot].eatenAt) || 0;
        var rt = Number(rm[slot].eatenAt) || 0;
        meals[slot] = Object.assign({}, (lt > rt || (lt === rt && preferLocal)) ? lm[slot] : rm[slot]);
      } else {
        meals[slot] = null;
      }
    });

    // Merge reflection: prefer non-empty text, otherwise newer side
    var lr = localDay.reflection || createEmptyDay().reflection;
    var rr = remoteDay.reflection || createEmptyDay().reflection;
    var reflection = {
      energy: preferLocal ? (lr.energy || rr.energy || 4) : (rr.energy || lr.energy || 4),
      focusScore: preferLocal ? (lr.focusScore || rr.focusScore || 4) : (rr.focusScore || lr.focusScore || 4)
    };
    ['highlight', 'friction', 'tomorrow', 'notes'].forEach(function (f) {
      var lv = String(lr[f] || '');
      var rv = String(rr[f] || '');
      if (lv && !rv) reflection[f] = lv;
      else if (!lv && rv) reflection[f] = rv;
      else reflection[f] = preferLocal ? lv : rv;
    });

    var lockedId = preferLocal ? (localDay.lockedTaskId || remoteDay.lockedTaskId) : (remoteDay.lockedTaskId || localDay.lockedTaskId);
    if (lockedId && !tasks.some(function (t) { return t.id === lockedId; })) lockedId = null;

    return {
      tasks: tasks,
      lockedTaskId: lockedId,
      sessions: sessions,
      habitChecks: habitChecks,
      meals: meals,
      reflection: reflection,
      rolloverDismissed: Boolean(localDay.rolloverDismissed || remoteDay.rolloverDismissed)
    };
  }

  // Lossless cross-device merge: adding new tasks on either device NEVER wipes existing tasks!
  function mergeStores(localStore, remoteStore) {
    if (!remoteStore || typeof remoteStore !== 'object' || !remoteStore.days) {
      return hydrateStore(JSON.parse(JSON.stringify(localStore)));
    }
    if (!localStore || typeof localStore !== 'object' || !localStore.days) {
      return hydrateStore(JSON.parse(JSON.stringify(remoteStore)));
    }

    // Never let Demo data overwrite real user data
    if (localStore.isDemo && !remoteStore.isDemo) {
      var fromRemote = hydrateStore(JSON.parse(JSON.stringify(remoteStore)));
      fromRemote.isDemo = false;
      return fromRemote;
    }
    if (!localStore.isDemo && remoteStore.isDemo) {
      var fromLocal = hydrateStore(JSON.parse(JSON.stringify(localStore)));
      fromLocal.isDemo = false;
      return fromLocal;
    }

    var localTs = Number(localStore.updatedAt) || 0;
    var remoteTs = Number(remoteStore.updatedAt) || 0;
    var preferLocal = localTs >= remoteTs;

    var deletedTaskIds = mergeTombstones(localStore.deletedTaskIds, remoteStore.deletedTaskIds);
    var deletedHabitIds = mergeTombstones(localStore.deletedHabitIds, remoteStore.deletedHabitIds);
    var deletedCountdownIds = mergeTombstones(localStore.deletedCountdownIds, remoteStore.deletedCountdownIds);
    var deletedDishIds = mergeTombstones(localStore.deletedDishIds, remoteStore.deletedDishIds);
    var deletedNewsIds = mergeTombstones(localStore.deletedNewsIds, remoteStore.deletedNewsIds);
    var deletedEventIds = mergeTombstones(localStore.deletedEventIds, remoteStore.deletedEventIds);

    var dayKeys = {};
    Object.keys(localStore.days || {}).forEach(function (k) { dayKeys[k] = true; });
    Object.keys(remoteStore.days || {}).forEach(function (k) { dayKeys[k] = true; });

    var mergedDays = {};
    Object.keys(dayKeys).forEach(function (k) {
      mergedDays[k] = mergeDay(localStore.days[k], remoteStore.days[k], deletedTaskIds, preferLocal);
    });

    var lSetTs = Number(localStore.settingsUpdatedAt) || localTs;
    var rSetTs = Number(remoteStore.settingsUpdatedAt) || remoteTs;
    var mergedSettings = (lSetTs >= rSetTs)
      ? Object.assign(defaultSettings(), remoteStore.settings || {}, localStore.settings || {})
      : Object.assign(defaultSettings(), localStore.settings || {}, remoteStore.settings || {});

    var lFood = localStore.food || { customDishes: [], blockedIds: [] };
    var rFood = remoteStore.food || { customDishes: [], blockedIds: [] };
    var blockedSet = {};
    (lFood.blockedIds || []).concat(rFood.blockedIds || []).forEach(function (id) { blockedSet[id] = true; });

    var merged = {
      version: 2,
      isDemo: Boolean(localStore.isDemo && remoteStore.isDemo),
      updatedAt: Math.max(localTs, remoteTs, Date.now()),
      settingsUpdatedAt: Math.max(lSetTs, rSetTs),
      deletedTaskIds: deletedTaskIds,
      deletedHabitIds: deletedHabitIds,
      deletedCountdownIds: deletedCountdownIds,
      deletedDishIds: deletedDishIds,
      deletedNewsIds: deletedNewsIds,
      deletedEventIds: deletedEventIds,
      settings: mergedSettings,
      days: mergedDays,
      habits: mergeById(localStore.habits || [], remoteStore.habits || [], deletedHabitIds, preferLocal),
      countdowns: mergeById(localStore.countdowns || [], remoteStore.countdowns || [], deletedCountdownIds, preferLocal),
      news: mergeById(localStore.news || [], remoteStore.news || [], deletedNewsIds, preferLocal),
      worldEvents: mergeById(localStore.worldEvents || [], remoteStore.worldEvents || [], deletedEventIds, preferLocal),
      food: {
        customDishes: mergeById(lFood.customDishes || [], rFood.customDishes || [], deletedDishIds, preferLocal),
        blockedIds: Object.keys(blockedSet)
      }
    };
    return hydrateStore(merged);
  }

  function recordDeletedTask(store, taskId) {
    if (!store || !taskId) return;
    if (!store.deletedTaskIds || typeof store.deletedTaskIds !== 'object') store.deletedTaskIds = {};
    store.deletedTaskIds[taskId] = Date.now();
  }

  function recordDeletedHabit(store, habitId) {
    if (!store || !habitId) return;
    if (!store.deletedHabitIds || typeof store.deletedHabitIds !== 'object') store.deletedHabitIds = {};
    store.deletedHabitIds[habitId] = Date.now();
  }

  function recordDeletedCountdown(store, cdId) {
    if (!store || !cdId) return;
    if (!store.deletedCountdownIds || typeof store.deletedCountdownIds !== 'object') store.deletedCountdownIds = {};
    store.deletedCountdownIds[cdId] = Date.now();
  }

  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        var demo = createDemoStore();
        save(demo);
        return demo;
      }
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !parsed.days) {
        var fallback = createDemoStore();
        save(fallback);
        return fallback;
      }
      // If upgrading from v1 demo where today wasn't populated, keep user data safely
      return hydrateStore(parsed);
    } catch (err) {
      return createDemoStore();
    }
  }

  function save(store) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
      return true;
    } catch (err) {
      return false;
    }
  }

  function getYesterdayUnfinished(store, todayDateKey) {
    var yesterdayKey = offsetDateKey(todayDateKey, -1);
    var yDay = store.days && store.days[yesterdayKey];
    if (!yDay || !Array.isArray(yDay.tasks)) return [];
    var todayDay = ensureDay(store, todayDateKey);
    if (todayDay.rolloverDismissed) return [];

    var existingTitles = {};
    todayDay.tasks.forEach(function (t) {
      existingTitles[t.title.trim()] = true;
    });

    return yDay.tasks.filter(function (t) {
      return !t.done && !existingTitles[t.title.trim()];
    });
  }

  function exportJSON(store) {
    return JSON.stringify(store, null, 2);
  }

  function parseImportJSON(rawText) {
    var parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || !parsed.days || typeof parsed.days !== 'object') {
      throw new Error('无效的 AETHER 备份文件格式');
    }
    parsed.isDemo = false;
    return hydrateStore(parsed);
  }

  window.Aether.Storage = {
    todayKey: todayKey,
    offsetDateKey: offsetDateKey,
    getWeekdayEn: getWeekdayEn,
    getWeekdayZh: getWeekdayZh,
    getLastNDaysKeys: getLastNDaysKeys,
    uid: uid,
    pad2: pad2,
    defaultSettings: defaultSettings,
    createEmptyDay: createEmptyDay,
    createEmptyStore: createEmptyStore,
    createDemoStore: createDemoStore,
    ensureDay: ensureDay,
    load: load,
    save: save,
    getYesterdayUnfinished: getYesterdayUnfinished,
    defaultHabits: defaultHabits,
    defaultCountdowns: defaultCountdowns,
    isHabitDone: isHabitDone,
    toggleHabitCheck: toggleHabitCheck,
    computeHabitStreak: computeHabitStreak,
    computeCountdownStatus: computeCountdownStatus,
    mergeStores: mergeStores,
    recordDeletedTask: recordDeletedTask,
    recordDeletedHabit: recordDeletedHabit,
    recordDeletedCountdown: recordDeletedCountdown,
    exportJSON: exportJSON,
    parseImportJSON: parseImportJSON
  };
})();
