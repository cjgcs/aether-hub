/* ==========================================================================
   AETHER HUB // Real-Time Weather Engine (Client)
   - Fetches from Cloudflare Edge /api/weather (IP auto-detect + city search)
   - Direct keyless Open-Meteo fallback for local file:// usage + offline cache
   - Smooth 24h SVG temperature curve & 7-day forecast + weekly summary generator
   ========================================================================== */

(function () {
  'use strict';

  window.Aether = window.Aether || {};

  var CACHE_KEY = 'aether_weather_cache_v1';
  var WEEKDAYS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  var HOT_CITIES = [
    { name: '北京', admin: '北京市', country: '中国', lat: 39.9042, lon: 116.4074 },
    { name: '上海', admin: '上海市', country: '中国', lat: 31.2304, lon: 121.4737 },
    { name: '广州', admin: '广东省', country: '中国', lat: 23.1291, lon: 113.2644 },
    { name: '深圳', admin: '广东省', country: '中国', lat: 22.5431, lon: 114.0579 },
    { name: '杭州', admin: '浙江省', country: '中国', lat: 30.2741, lon: 120.1551 },
    { name: '成都', admin: '四川省', country: '中国', lat: 30.5728, lon: 104.0668 },
    { name: '武汉', admin: '湖北省', country: '中国', lat: 30.5928, lon: 114.3055 },
    { name: '西安', admin: '陕西省', country: '中国', lat: 34.3416, lon: 108.9398 },
    { name: '南京', admin: '江苏省', country: '中国', lat: 32.0603, lon: 118.7969 },
    { name: '重庆', admin: '重庆市', country: '中国', lat: 29.5630, lon: 106.5516 },
    { name: '香港', admin: '香港', country: '中国', lat: 22.3193, lon: 114.1694 },
    { name: '东京', admin: '东京都', country: '日本', lat: 35.6762, lon: 139.6503 }
  ];

  // WMO Weather Interpretation Codes -> Chinese label, emoji icon, category
  function decodeWmo(code, isDay) {
    var c = Number(code) || 0;
    var day = isDay === 0 ? false : true;
    if (c === 0) return { label: '晴', icon: day ? '☀️' : '🌙', kind: 'clear' };
    if (c === 1) return { label: '晴间多云', icon: day ? '🌤️' : '🌙', kind: 'clear' };
    if (c === 2) return { label: '多云', icon: '⛅', kind: 'cloudy' };
    if (c === 3) return { label: '阴', icon: '☁️', kind: 'cloudy' };
    if (c === 45 || c === 48) return { label: '雾', icon: '🌫️', kind: 'fog' };
    if (c >= 51 && c <= 57) return { label: '毛毛雨', icon: '🌦️', kind: 'rain' };
    if (c === 61 || c === 80) return { label: '小雨', icon: '🌦️', kind: 'rain' };
    if (c === 63 || c === 81) return { label: '中雨', icon: '🌧️', kind: 'rain' };
    if (c === 65 || c === 82 || c === 66 || c === 67) return { label: '大雨', icon: '🌧️', kind: 'rain' };
    if (c >= 71 && c <= 77) return { label: '降雪', icon: '❄️', kind: 'snow' };
    if (c === 85 || c === 86) return { label: '阵雪', icon: '🌨️', kind: 'snow' };
    if (c >= 95) return { label: '雷阵雨', icon: '⛈️', kind: 'storm' };
    return { label: '多云', icon: '⛅', kind: 'cloudy' };
  }

  function isRainyCode(code) {
    var c = Number(code) || 0;
    return (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95;
  }

  function isSnowyCode(code) {
    var c = Number(code) || 0;
    return (c >= 71 && c <= 77) || c === 85 || c === 86;
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function parseDateLabel(dateStr, idx) {
    var parts = String(dateStr || '').split('-');
    var d = new Date(Number(parts[0]), (Number(parts[1]) || 1) - 1, Number(parts[2]) || 1, 12, 0, 0);
    var md = (d.getMonth() + 1) + '/' + d.getDate();
    var wk = WEEKDAYS_ZH[d.getDay()] || '';
    if (idx === 0) return { primary: '今天', sub: md };
    if (idx === 1) return { primary: '明天', sub: md };
    if (idx === 7) return { primary: '一周后', sub: md + ' ' + wk };
    return { primary: wk, sub: md };
  }

  function buildFallbackData() {
    var now = new Date();
    var baseDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
    var toKey = function (d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
    var curve = [10, 9.6, 9.2, 8.9, 8.8, 9.1, 9.8, 11.0, 12.6, 14.3, 15.8, 17.0, 17.8, 18.2, 18.0, 17.3, 16.2, 15.0, 13.8, 12.9, 12.2, 11.6, 11.0, 10.5];
    var hourly = curve.map(function (t, h) {
      return { hour: h, time: pad2(h) + ':00', temp: t, code: (h >= 12 && h <= 16) ? 1 : 2, precipProb: 10 };
    });
    var dailyOffsets = [
      { high: 18, low: 9, code: 1, precipProb: 10, windMax: 13 },
      { high: 19, low: 10, code: 0, precipProb: 5, windMax: 11 },
      { high: 17, low: 11, code: 2, precipProb: 20, windMax: 15 },
      { high: 15, low: 9, code: 61, precipProb: 65, windMax: 18 },
      { high: 14, low: 7, code: 2, precipProb: 15, windMax: 16 },
      { high: 16, low: 8, code: 0, precipProb: 5, windMax: 12 },
      { high: 17, low: 9, code: 1, precipProb: 10, windMax: 11 },
      { high: 18, low: 10, code: 2, precipProb: 15, windMax: 12 }
    ];
    var daily = dailyOffsets.map(function (row, idx) {
      var d = new Date(baseDate.getTime() + idx * 86400000);
      return Object.assign({ date: toKey(d) }, row);
    });
    var curH = now.getHours();
    return {
      ok: true,
      live: false,
      updatedAt: 0,
      source: 'reference',
      location: { name: '上海', admin: '上海市', country: '中国', lat: 31.2304, lon: 121.4737, auto: true },
      current: { temp: curve[curH] || 15, feelsLike: (curve[curH] || 15) - 1, humidity: 58, windSpeed: 12, code: 1, isDay: (curH >= 6 && curH < 18) ? 1 : 0, time: '' },
      today: daily[0],
      hourly: hourly,
      daily: daily
    };
  }

  var state = {
    data: buildFallbackData(),
    loading: false
  };

  // Hydrate from last cached live weather
  (function hydrateCache() {
    try {
      var raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return;
      var parsed = JSON.parse(raw);
      if (parsed && parsed.current && Array.isArray(parsed.hourly) && Array.isArray(parsed.daily) && parsed.daily.length >= 7) {
        parsed.live = false;
        state.data = parsed;
      }
    } catch (e) {}
  })();

  function saveCache(payload) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(payload));
    } catch (e) {}
  }

  function normalizeDirectOpenMeteo(raw, loc) {
    var cur = raw.current || {};
    var h = raw.hourly || {};
    var d = raw.daily || {};
    var todayStr = (cur.time && String(cur.time).slice(0, 10)) || (d.time && d.time[0]) || '';
    var hourly = [];
    for (var i = 0; i < (h.time || []).length; i++) {
      var t = String(h.time[i] || '');
      if (todayStr && t.startsWith(todayStr)) {
        var hh = Number(t.slice(11, 13)) || 0;
        hourly.push({
          hour: hh,
          time: pad2(hh) + ':00',
          temp: Number(h.temperature_2m[i]),
          code: Number(h.weather_code[i]) || 0,
          precipProb: Number(h.precipitation_probability[i]) || 0
        });
      }
    }
    var daily = (d.time || []).map(function (date, idx) {
      return {
        date: date,
        high: Math.round(Number(d.temperature_2m_max[idx]) * 10) / 10,
        low: Math.round(Number(d.temperature_2m_min[idx]) * 10) / 10,
        code: Number(d.weather_code[idx]) || 0,
        precipProb: Number(d.precipitation_probability_max[idx]) || 0,
        windMax: Math.round(Number(d.wind_speed_10m_max[idx]) || 0)
      };
    });
    return {
      ok: true,
      live: true,
      updatedAt: Date.now(),
      source: 'open-meteo-direct',
      location: loc,
      current: {
        temp: Math.round(Number(cur.temperature_2m) * 10) / 10,
        feelsLike: Math.round(Number(cur.apparent_temperature) * 10) / 10,
        humidity: Math.round(Number(cur.relative_humidity_2m) || 0),
        windSpeed: Math.round(Number(cur.wind_speed_10m) || 0),
        code: Number(cur.weather_code) || 0,
        isDay: cur.is_day === 0 ? 0 : 1,
        time: cur.time || ''
      },
      today: daily[0],
      hourly: hourly,
      daily: daily
    };
  }

  function fetchDirectFallback(customCity) {
    var loc = (customCity && Number.isFinite(Number(customCity.lat)))
      ? { name: customCity.name || '上海', admin: customCity.admin || '', country: customCity.country || '', lat: Number(customCity.lat), lon: Number(customCity.lon), auto: false }
      : { name: '上海', admin: '上海市', country: '中国', lat: 31.2304, lon: 121.4737, auto: true };

    var url =
      'https://api.open-meteo.com/v1/forecast' +
      '?latitude=' + encodeURIComponent(String(loc.lat)) +
      '&longitude=' + encodeURIComponent(String(loc.lon)) +
      '&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m' +
      '&hourly=temperature_2m,precipitation_probability,weather_code' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max' +
      '&timezone=auto&forecast_days=8';

    return fetch(url)
      .then(function (r) { if (!r.ok) throw new Error('HTTP_' + r.status); return r.json(); })
      .then(function (raw) { return normalizeDirectOpenMeteo(raw, loc); });
  }

  function refresh(customCity) {
    state.loading = true;
    var isHttp = window.location && (window.location.protocol === 'https:' || window.location.protocol === 'http:');
    var apiUrl = '/api/weather';
    if (customCity && Number.isFinite(Number(customCity.lat)) && Number.isFinite(Number(customCity.lon))) {
      apiUrl += '?lat=' + encodeURIComponent(String(customCity.lat)) +
        '&lon=' + encodeURIComponent(String(customCity.lon)) +
        '&city=' + encodeURIComponent(String(customCity.name || '')) +
        '&admin=' + encodeURIComponent(String(customCity.admin || '')) +
        '&country=' + encodeURIComponent(String(customCity.country || ''));
    }

    var req = isHttp
      ? fetch(apiUrl, { headers: { 'Accept': 'application/json' } })
          .then(function (res) { if (!res.ok) throw new Error('EDGE_' + res.status); return res.json(); })
          .then(function (json) {
            if (!json || !json.ok || !json.current) throw new Error('EDGE_EMPTY');
            json.live = true;
            return json;
          })
          .catch(function () { return fetchDirectFallback(customCity); })
      : fetchDirectFallback(customCity);

    return req.then(function (data) {
      state.data = data;
      state.loading = false;
      saveCache(data);
      return data;
    }).catch(function (err) {
      state.loading = false;
      throw err;
    });
  }

  function searchCities(query) {
    var kw = String(query || '').trim();
    if (!kw) return Promise.resolve(HOT_CITIES.slice(0, 8));

    var isHttp = window.location && (window.location.protocol === 'https:' || window.location.protocol === 'http:');
    var localFallback = function () {
      var low = kw.toLowerCase();
      var hits = HOT_CITIES.filter(function (c) {
        return c.name.toLowerCase().indexOf(low) >= 0 || c.admin.toLowerCase().indexOf(low) >= 0;
      });
      return fetch('https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(kw) + '&count=6&language=zh&format=json')
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          var out = hits.slice();
          if (d && Array.isArray(d.results)) {
            d.results.forEach(function (item) {
              var dup = out.some(function (x) { return Math.abs(x.lat - item.latitude) < 0.15 && Math.abs(x.lon - item.longitude) < 0.15; });
              if (!dup) out.push({ name: item.name, admin: item.admin1 || '', country: item.country || '', lat: Number(item.latitude.toFixed(4)), lon: Number(item.longitude.toFixed(4)) });
            });
          }
          return out.slice(0, 8);
        })
        .catch(function () { return hits; });
    };

    if (!isHttp) return localFallback();
    return fetch('/api/weather?q=' + encodeURIComponent(kw), { headers: { 'Accept': 'application/json' } })
      .then(function (r) { if (!r.ok) throw new Error('SEARCH_' + r.status); return r.json(); })
      .then(function (d) { return (d && Array.isArray(d.results)) ? d.results : []; })
      .catch(localFallback);
  }

  function generateWeekSummary(daily) {
    if (!Array.isArray(daily) || daily.length < 2) {
      return '天气数据同步中，稍后展示未来一周趋势简述。';
    }
    var today = daily[0];
    var weekLater = daily[Math.min(7, daily.length - 1)];
    var minAll = Infinity, maxAll = -Infinity;
    var rainyLabels = [];
    var snowyLabels = [];

    daily.slice(1, 8).forEach(function (d, i) {
      if (d.low < minAll) minAll = d.low;
      if (d.high > maxAll) maxAll = d.high;
      var lbl = parseDateLabel(d.date, i + 1).primary;
      if (isSnowyCode(d.code)) snowyLabels.push(lbl);
      else if (isRainyCode(d.code) || d.precipProb >= 55) rainyLabels.push(lbl);
    });

    var diffHigh = Math.round(weekLater.high - today.high);
    var trendText = '';
    if (diffHigh <= -4) trendText = '一周后明显降温（约降 ' + Math.abs(diffHigh) + '°C），注意及时添衣';
    else if (diffHigh >= 4) trendText = '一周后逐步回暖（约升 ' + diffHigh + '°C），体感偏暖舒适';
    else trendText = '未来一周气温波动平缓（' + Math.round(minAll) + '°~' + Math.round(maxAll) + '°C）';

    var precipText = '';
    if (snowyLabels.length) precipText = '；' + snowyLabels.slice(0, 2).join('、') + '有降雪';
    else if (rainyLabels.length) precipText = '；' + rainyLabels.slice(0, 3).join('、') + '有降水，出行记得备伞';
    else precipText = '；整体少雨，适合户外出行';

    var wlInfo = decodeWmo(weekLater.code, 1);
    var wlDate = parseDateLabel(weekLater.date, Math.min(7, daily.length - 1));
    var endText = '。一周后（' + wlDate.sub + '）' + wlInfo.label + ' ' + Math.round(weekLater.low) + '°~' + Math.round(weekLater.high) + '°C。';

    return trendText + precipText + endText;
  }

  // Build Smooth SVG 24-Hour Temperature Curve Chart
  function buildHourlyChartSvg(hourly, currentHour) {
    if (!Array.isArray(hourly) || hourly.length < 2) return '';

    var W = 540, H = 166;
    var padL = 24, padR = 24, padT = 30, padB = 46;
    var plotW = W - padL - padR;
    var plotH = H - padT - padB;

    var temps = hourly.map(function (p) { return Number(p.temp); });
    var minT = Math.min.apply(null, temps);
    var maxT = Math.max.apply(null, temps);
    var span = Math.max(4, maxT - minT);
    var minIdx = 0, maxIdx = 0;
    temps.forEach(function (t, i) {
      if (t < temps[minIdx]) minIdx = i;
      if (t > temps[maxIdx]) maxIdx = i;
    });

    var pts = hourly.map(function (p, i) {
      var x = padL + (i / (hourly.length - 1)) * plotW;
      var y = padT + (1 - (p.temp - minT) / span) * plotH;
      return { x: x, y: y, h: p.hour, time: p.time, temp: p.temp, code: p.code, precipProb: p.precipProb };
    });

    // Smooth cubic Bezier path (Catmull-Rom to Bezier)
    var lineD = 'M ' + pts[0].x.toFixed(1) + ' ' + pts[0].y.toFixed(1);
    for (var i = 0; i < pts.length - 1; i++) {
      var p0 = pts[i > 0 ? i - 1 : i];
      var p1 = pts[i];
      var p2 = pts[i + 1];
      var p3 = pts[i + 2 < pts.length ? i + 2 : i + 1];
      var cp1x = p1.x + (p2.x - p0.x) / 6;
      var cp1y = p1.y + (p2.y - p0.y) / 6;
      var cp2x = p2.x - (p3.x - p1.x) / 6;
      var cp2y = p2.y - (p3.y - p1.y) / 6;
      lineD += ' C ' + cp1x.toFixed(1) + ' ' + cp1y.toFixed(1) + ', ' + cp2x.toFixed(1) + ' ' + cp2y.toFixed(1) + ', ' + p2.x.toFixed(1) + ' ' + p2.y.toFixed(1);
    }

    var baselineY = padT + plotH + 8;
    var areaD = lineD + ' L ' + pts[pts.length - 1].x.toFixed(1) + ' ' + baselineY + ' L ' + pts[0].x.toFixed(1) + ' ' + baselineY + ' Z';

    // Horizontal subtle guide lines (max / mid / min)
    var midY = (padT + padT + plotH) / 2;
    var guides =
      '<line class="wx-grid-line" x1="' + padL + '" y1="' + padT + '" x2="' + (W - padR) + '" y2="' + padT + '" />' +
      '<line class="wx-grid-line" x1="' + padL + '" y1="' + midY.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + midY.toFixed(1) + '" />' +
      '<line class="wx-grid-line" x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (W - padR) + '" y2="' + (padT + plotH) + '" />';

    // Current hour indicator
    var nowPt = pts.find(function (p) { return p.h === currentHour; }) || pts[0];
    var nowGuide =
      '<line class="wx-now-line" x1="' + nowPt.x.toFixed(1) + '" y1="' + (padT - 6) + '" x2="' + nowPt.x.toFixed(1) + '" y2="' + baselineY + '" />' +
      '<circle class="wx-now-ring" cx="' + nowPt.x.toFixed(1) + '" cy="' + nowPt.y.toFixed(1) + '" r="7" />' +
      '<circle class="wx-now-dot" cx="' + nowPt.x.toFixed(1) + '" cy="' + nowPt.y.toFixed(1) + '" r="3.6" />';

    // High & Low extreme markers
    var maxPt = pts[maxIdx];
    var minPt = pts[minIdx];
    var hiBadge =
      '<circle class="wx-ext-hi" cx="' + maxPt.x.toFixed(1) + '" cy="' + maxPt.y.toFixed(1) + '" r="3.5" />' +
      '<text class="wx-ext-txt hi" x="' + maxPt.x.toFixed(1) + '" y="' + Math.max(13, maxPt.y - 10).toFixed(1) + '" text-anchor="middle">高 ' + Math.round(maxPt.temp) + '°</text>';
    var loY = Math.min(baselineY - 2, minPt.y + 15);
    var loBadge =
      '<circle class="wx-ext-lo" cx="' + minPt.x.toFixed(1) + '" cy="' + minPt.y.toFixed(1) + '" r="3.5" />' +
      '<text class="wx-ext-txt lo" x="' + minPt.x.toFixed(1) + '" y="' + loY.toFixed(1) + '" text-anchor="middle">低 ' + Math.round(minPt.temp) + '°</text>';

    // Every 3-hour ticks + weather icon + rain probability
    var ticks = '';
    var tickHours = [0, 3, 6, 9, 12, 15, 18, 21, 23];
    tickHours.forEach(function (hh) {
      var pt = pts.find(function (p) { return p.h === hh; });
      if (!pt) return;
      var w = decodeWmo(pt.code, (hh >= 6 && hh < 18) ? 1 : 0);
      var rainStr = pt.precipProb >= 20 ? ('<text class="wx-axis-rain" x="' + pt.x.toFixed(1) + '" y="' + (H - 3) + '" text-anchor="middle">💧' + Math.round(pt.precipProb) + '%</text>') : '';
      ticks +=
        '<text class="wx-axis-ico" x="' + pt.x.toFixed(1) + '" y="' + (baselineY + 15) + '" text-anchor="middle">' + w.icon + '</text>' +
        '<text class="wx-axis-lbl' + (hh === currentHour ? ' now' : '') + '" x="' + pt.x.toFixed(1) + '" y="' + (baselineY + 29) + '" text-anchor="middle">' + pad2(hh) + '时</text>' +
        rainStr;
    });

    // Interactive invisible hover hit rects for every hour
    var stepW = plotW / (pts.length - 1);
    var hits = pts.map(function (p) {
      var w = decodeWmo(p.code, (p.h >= 6 && p.h < 18) ? 1 : 0);
      return '<rect class="wx-hit" x="' + (p.x - stepW / 2).toFixed(1) + '" y="0" width="' + stepW.toFixed(1) + '" height="' + H + '" ' +
        'data-wx-hour="' + p.h + '" data-wx-time="' + p.time + '" data-wx-temp="' + p.temp.toFixed(1) + '" ' +
        'data-wx-label="' + w.label + '" data-wx-icon="' + w.icon + '" data-wx-rain="' + Math.round(p.precipProb) + '" ' +
        'data-wx-cx="' + p.x.toFixed(1) + '" data-wx-cy="' + p.y.toFixed(1) + '" />';
    }).join('');

    return (
      '<svg class="wx-chart-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="今日 24 小时温度变化曲线">' +
        '<defs>' +
          '<linearGradient id="wxAreaGrad" x1="0" y1="0" x2="0" y2="1">' +
            '<stop offset="0%" stop-color="#4285f4" stop-opacity="0.28"/>' +
            '<stop offset="100%" stop-color="#4285f4" stop-opacity="0.01"/>' +
          '</linearGradient>' +
          '<linearGradient id="wxLineGrad" x1="0" y1="0" x2="1" y2="0">' +
            '<stop offset="0%" stop-color="#4285f4"/>' +
            '<stop offset="55%" stop-color="#f9ab00"/>' +
            '<stop offset="100%" stop-color="#ea4335"/>' +
          '</linearGradient>' +
        '</defs>' +
        guides +
        '<path class="wx-area" d="' + areaD + '" fill="url(#wxAreaGrad)"/>' +
        '<path class="wx-line" d="' + lineD + '" fill="none" stroke="url(#wxLineGrad)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>' +
        nowGuide +
        hiBadge +
        loBadge +
        '<circle class="wx-hover-dot hidden" id="wx-hover-dot" cx="0" cy="0" r="4.5" />' +
        ticks +
        hits +
      '</svg>'
    );
  }

  function getSnapshot() {
    return {
      data: state.data,
      loading: state.loading
    };
  }

  window.Aether.Weather = {
    HOT_CITIES: HOT_CITIES,
    decodeWmo: decodeWmo,
    parseDateLabel: parseDateLabel,
    generateWeekSummary: generateWeekSummary,
    buildHourlyChartSvg: buildHourlyChartSvg,
    getSnapshot: getSnapshot,
    refresh: refresh,
    searchCities: searchCities
  };
})();
