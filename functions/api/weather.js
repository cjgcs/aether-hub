/* ==========================================================================
   AETHER HUB // Cloudflare Pages Function: Real-Time Weather & City Search
   Route:
     GET /api/weather                       -> Auto IP geo (request.cf) + 24h & 8-day forecast
     GET /api/weather?lat=..&lon=..&city=.. -> Explicit city forecast (15m edge cache)
     GET /api/weather?q=上海                 -> Bilingual city geocoding search
   Zero API Key required: races Open-Meteo + MET Norway (api.met.no) in parallel!
   ========================================================================== */

const CN_CITY_ALIASES = {
  'Shanghai': '上海', 'Beijing': '北京', 'Guangzhou': '广州', 'Shenzhen': '深圳',
  'Hangzhou': '杭州', 'Nanjing': '南京', 'Chengdu': '成都', 'Chongqing': '重庆',
  'Wuhan': '武汉', "Xi'an": '西安', 'Xian': '西安', 'Suzhou': '苏州',
  'Tianjin': '天津', 'Changsha': '长沙', 'Zhengzhou': '郑州', 'Qingdao': '青岛',
  'Xiamen': '厦门', 'Dalian': '大连', 'Harbin': '哈尔滨', 'Shenyang': '沈阳',
  'Kunming': '昆明', 'Hefei': '合肥', 'Fuzhou': '福州', 'Ningbo': '宁波',
  'Wuxi': '无锡', 'Jinan': '济南', 'Changchun': '长春', 'Nanchang': '南昌',
  'Guiyang': '贵阳', 'Nanning': '南宁', 'Taiyuan': '太原', 'Shijiazhuang': '石家庄',
  'Lanzhou': '兰州', 'Urumqi': '乌鲁木齐', 'Haikou': '海口', 'Sanya': '三亚',
  'Zhuhai': '珠海', 'Foshan': '佛山', 'Dongguan': '东莞', 'Wenzhou': '温州',
  'Hong Kong': '香港', 'Macau': '澳门', 'Taipei': '台北',
  'Tokyo': '东京', 'Osaka': '大阪', 'Seoul': '首尔', 'Singapore': '新加坡',
  'London': '伦敦', 'Paris': '巴黎', 'New York': '纽约', 'San Francisco': '旧金山',
  'San Jose': '圣何塞', 'Los Angeles': '洛杉矶', 'Seattle': '西雅图',
  'Sydney': '悉尼', 'Melbourne': '墨尔本', 'Toronto': '多伦多'
};

const BUILTIN_CITIES = [
  { name: '北京', en: 'Beijing', admin: '北京市', country: '中国', lat: 39.9042, lon: 116.4074 },
  { name: '上海', en: 'Shanghai', admin: '上海市', country: '中国', lat: 31.2304, lon: 121.4737 },
  { name: '广州', en: 'Guangzhou', admin: '广东省', country: '中国', lat: 23.1291, lon: 113.2644 },
  { name: '深圳', en: 'Shenzhen', admin: '广东省', country: '中国', lat: 22.5431, lon: 114.0579 },
  { name: '杭州', en: 'Hangzhou', admin: '浙江省', country: '中国', lat: 30.2741, lon: 120.1551 },
  { name: '南京', en: 'Nanjing', admin: '江苏省', country: '中国', lat: 32.0603, lon: 118.7969 },
  { name: '成都', en: 'Chengdu', admin: '四川省', country: '中国', lat: 30.5728, lon: 104.0668 },
  { name: '重庆', en: 'Chongqing', admin: '重庆市', country: '中国', lat: 29.5630, lon: 106.5516 },
  { name: '武汉', en: 'Wuhan', admin: '湖北省', country: '中国', lat: 30.5928, lon: 114.3055 },
  { name: '西安', en: 'Xian', admin: '陕西省', country: '中国', lat: 34.3416, lon: 108.9398 },
  { name: '苏州', en: 'Suzhou', admin: '江苏省', country: '中国', lat: 31.2989, lon: 120.5853 },
  { name: '天津', en: 'Tianjin', admin: '天津市', country: '中国', lat: 39.0842, lon: 117.2009 },
  { name: '长沙', en: 'Changsha', admin: '湖南省', country: '中国', lat: 28.2282, lon: 112.9388 },
  { name: '郑州', en: 'Zhengzhou', admin: '河南省', country: '中国', lat: 34.7466, lon: 113.6253 },
  { name: '青岛', en: 'Qingdao', admin: '山东省', country: '中国', lat: 36.0671, lon: 120.3826 },
  { name: '厦门', en: 'Xiamen', admin: '福建省', country: '中国', lat: 24.4798, lon: 118.0894 },
  { name: '宁波', en: 'Ningbo', admin: '浙江省', country: '中国', lat: 29.8683, lon: 121.5440 },
  { name: '合肥', en: 'Hefei', admin: '安徽省', country: '中国', lat: 31.8206, lon: 117.2272 },
  { name: '福州', en: 'Fuzhou', admin: '福建省', country: '中国', lat: 26.0745, lon: 119.2965 },
  { name: '昆明', en: 'Kunming', admin: '云南省', country: '中国', lat: 24.8801, lon: 102.8329 },
  { name: '沈阳', en: 'Shenyang', admin: '辽宁省', country: '中国', lat: 41.8057, lon: 123.4315 },
  { name: '大连', en: 'Dalian', admin: '辽宁省', country: '中国', lat: 38.9140, lon: 121.6147 },
  { name: '哈尔滨', en: 'Harbin', admin: '黑龙江省', country: '中国', lat: 45.8038, lon: 126.5350 },
  { name: '三亚', en: 'Sanya', admin: '海南省', country: '中国', lat: 18.2528, lon: 109.5119 },
  { name: '香港', en: 'Hong Kong', admin: '香港', country: '中国', lat: 22.3193, lon: 114.1694 },
  { name: '台北', en: 'Taipei', admin: '台湾', country: '中国', lat: 25.0330, lon: 121.5654 },
  { name: '东京', en: 'Tokyo', admin: '东京都', country: '日本', lat: 35.6762, lon: 139.6503 },
  { name: '新加坡', en: 'Singapore', admin: '新加坡', country: '新加坡', lat: 1.3521, lon: 103.8198 },
  { name: '纽约', en: 'New York', admin: '纽约州', country: '美国', lat: 40.7128, lon: -74.0060 },
  { name: '伦敦', en: 'London', admin: '大伦敦', country: '英国', lat: 51.5072, lon: -0.1276 },
  { name: '悉尼', en: 'Sydney', admin: '新南威尔士', country: '澳大利亚', lat: -33.8688, lon: 151.2093 }
];

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

async function fetchJsonWithTimeout(url, timeoutMs = 6000, extraHeaders = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: Object.assign({
        'Accept': 'application/json',
        'User-Agent': 'AetherHub-Weather/1.0 (https://kb.033330.xyz)'
      }, extraHeaders)
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function translateCityName(raw) {
  if (!raw) return '上海';
  const trimmed = String(raw).trim();
  return CN_CITY_ALIASES[trimmed] || trimmed;
}

function normalizeAdminKey(s) {
  return String(s || '').trim().replace(/(省|市|自治区|特别行政区)$/g, '').toLowerCase();
}

async function handleCitySearch(query) {
  const kw = String(query || '').trim();
  if (!kw) {
    return new Response(JSON.stringify({ ok: true, results: BUILTIN_CITIES.slice(0, 8) }), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }
    });
  }

  const lower = kw.toLowerCase();
  const localHits = BUILTIN_CITIES.filter((c) =>
    c.name.toLowerCase().includes(lower) ||
    c.en.toLowerCase().includes(lower) ||
    c.admin.toLowerCase().includes(lower)
  );

  let remoteHits = [];
  try {
    const url = 'https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(kw) + '&count=8&language=zh&format=json';
    const data = await fetchJsonWithTimeout(url, 3800);
    if (data && Array.isArray(data.results)) {
      remoteHits = data.results.map((r) => ({
        name: translateCityName(r.name),
        admin: r.admin1 || '',
        country: r.country || '',
        lat: Number(r.latitude),
        lon: Number(r.longitude)
      }));
    }
  } catch (e) {}

  // Deduplicate both by coordinate proximity AND by same (name + admin/country)
  const merged = [];
  const pushUnique = (item) => {
    if (!Number.isFinite(item.lat) || !Number.isFinite(item.lon)) return;
    const keyName = String(item.name || '').trim().toLowerCase();
    const keyAdmin = normalizeAdminKey(item.admin);
    const dup = merged.some((m) => {
      const closeCoords = Math.abs(m.lat - item.lat) < 0.35 && Math.abs(m.lon - item.lon) < 0.35;
      const sameLabel = m.name.toLowerCase() === keyName && (!keyAdmin || !normalizeAdminKey(m.admin) || normalizeAdminKey(m.admin) === keyAdmin);
      return closeCoords || sameLabel;
    });
    if (!dup) {
      merged.push({
        name: item.name,
        admin: item.admin || '',
        country: item.country || '',
        lat: Number(item.lat.toFixed(4)),
        lon: Number(item.lon.toFixed(4))
      });
    }
  };
  localHits.forEach(pushUnique);
  remoteHits.forEach(pushUnique);

  return new Response(JSON.stringify({ ok: true, results: merged.slice(0, 8) }), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }
  });
}

async function resolveLocation(request, url) {
  const latParam = url.searchParams.get('lat');
  const lonParam = url.searchParams.get('lon');
  const cityParam = url.searchParams.get('city');
  const adminParam = url.searchParams.get('admin') || '';
  const countryParam = url.searchParams.get('country') || '';

  if (latParam !== null && lonParam !== null) {
    const lat = Number(latParam);
    const lon = Number(lonParam);
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      return {
        name: translateCityName(cityParam || '当前位置'),
        admin: adminParam,
        country: countryParam,
        lat,
        lon,
        auto: false
      };
    }
  }

  // Auto IP detection via Cloudflare Edge request.cf
  const cf = request && request.cf ? request.cf : null;
  if (cf && cf.latitude && cf.longitude) {
    const lat = Number(cf.latitude);
    const lon = Number(cf.longitude);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      return {
        name: translateCityName(cf.city || cf.region || '上海'),
        admin: cf.region || '',
        country: cf.country || '',
        lat,
        lon,
        auto: true
      };
    }
  }

  // Fallback for local Node dev preview (without Cloudflare request.cf)
  try {
    const geo = await fetchJsonWithTimeout('https://ipwho.is/', 2200);
    if (geo && geo.success && Number.isFinite(Number(geo.latitude)) && Number.isFinite(Number(geo.longitude))) {
      return {
        name: translateCityName(geo.city || geo.region || '上海'),
        admin: geo.region || '',
        country: geo.country || '',
        lat: Number(geo.latitude),
        lon: Number(geo.longitude),
        auto: true
      };
    }
  } catch (e) {}

  return { name: '上海', admin: '上海市', country: '中国', lat: 31.2304, lon: 121.4737, auto: true };
}

function normalizeOpenMeteo(data, location) {
  const cur = data.current || {};
  const hourlyRaw = data.hourly || {};
  const dailyRaw = data.daily || {};

  const hTimes = Array.isArray(hourlyRaw.time) ? hourlyRaw.time : [];
  const hTemps = Array.isArray(hourlyRaw.temperature_2m) ? hourlyRaw.temperature_2m : [];
  const hCodes = Array.isArray(hourlyRaw.weather_code) ? hourlyRaw.weather_code : [];
  const hPrecs = Array.isArray(hourlyRaw.precipitation_probability) ? hourlyRaw.precipitation_probability : [];

  const todayStr = (cur.time && String(cur.time).slice(0, 10)) || (dailyRaw.time && dailyRaw.time[0]) || '';
  const hourly = [];
  for (let i = 0; i < hTimes.length; i++) {
    const t = String(hTimes[i] || '');
    if (todayStr && t.startsWith(todayStr)) {
      const hh = Number(t.slice(11, 13)) || 0;
      hourly.push({
        hour: hh,
        time: pad2(hh) + ':00',
        temp: Number(hTemps[i]),
        code: Number(hCodes[i]) || 0,
        precipProb: Number(hPrecs[i]) || 0
      });
    }
  }
  if (hourly.length < 24 && hTimes.length >= 24) {
    hourly.length = 0;
    for (let i = 0; i < 24; i++) {
      const t = String(hTimes[i] || '');
      const hh = Number(t.slice(11, 13)) || i;
      hourly.push({
        hour: hh,
        time: pad2(hh) + ':00',
        temp: Number(hTemps[i]),
        code: Number(hCodes[i]) || 0,
        precipProb: Number(hPrecs[i]) || 0
      });
    }
  }

  const dTimes = Array.isArray(dailyRaw.time) ? dailyRaw.time : [];
  const dMax = Array.isArray(dailyRaw.temperature_2m_max) ? dailyRaw.temperature_2m_max : [];
  const dMin = Array.isArray(dailyRaw.temperature_2m_min) ? dailyRaw.temperature_2m_min : [];
  const dCodes = Array.isArray(dailyRaw.weather_code) ? dailyRaw.weather_code : [];
  const dPrec = Array.isArray(dailyRaw.precipitation_probability_max) ? dailyRaw.precipitation_probability_max : [];
  const dWind = Array.isArray(dailyRaw.wind_speed_10m_max) ? dailyRaw.wind_speed_10m_max : [];

  const daily = dTimes.map((date, idx) => ({
    date,
    high: Math.round(Number(dMax[idx]) * 10) / 10,
    low: Math.round(Number(dMin[idx]) * 10) / 10,
    code: Number(dCodes[idx]) || 0,
    precipProb: Number(dPrec[idx]) || 0,
    windMax: Math.round(Number(dWind[idx]) || 0)
  }));

  const todayItem = daily[0] || { date: todayStr, high: Number(cur.temperature_2m) || 20, low: Number(cur.temperature_2m) || 12, code: Number(cur.weather_code) || 0, precipProb: 0 };

  return {
    ok: true,
    updatedAt: Date.now(),
    source: 'open-meteo',
    timezone: data.timezone || 'Asia/Shanghai',
    location,
    current: {
      temp: Math.round(Number(cur.temperature_2m) * 10) / 10,
      feelsLike: Math.round(Number(cur.apparent_temperature) * 10) / 10,
      humidity: Math.round(Number(cur.relative_humidity_2m) || 0),
      windSpeed: Math.round(Number(cur.wind_speed_10m) || 0),
      code: Number(cur.weather_code) || 0,
      isDay: cur.is_day === 0 ? 0 : 1,
      time: cur.time || ''
    },
    today: todayItem,
    hourly,
    daily
  };
}

function metSymbolToWmo(sym) {
  const s = String(sym || '').toLowerCase();
  if (!s) return 2;
  if (s.includes('thunder')) return 95;
  if (s.includes('heavysnow') || s.includes('snow')) return 73;
  if (s.includes('sleet')) return 67;
  if (s.includes('heavyrain')) return 65;
  if (s.includes('lightrain')) return 61;
  if (s.includes('rain')) return 63;
  if (s.includes('fog')) return 45;
  if (s.startsWith('clearsky')) return 0;
  if (s.startsWith('fair')) return 1;
  if (s.startsWith('partlycloudy')) return 2;
  if (s.startsWith('cloudy')) return 3;
  return 2;
}

function estimateTzOffsetHours(lat, lon) {
  // Mainland China, HK, Macau, Taiwan all use UTC+8
  if (lat >= 18 && lat <= 54 && lon >= 73 && lon <= 135) return 8;
  return Math.max(-12, Math.min(14, Math.round(lon / 15)));
}

function normalizeMetNo(raw, location) {
  const series = raw && raw.properties && Array.isArray(raw.properties.timeseries) ? raw.properties.timeseries : [];
  if (series.length < 6) throw new Error('Empty MET Norway series');

  const tzOffsetH = estimateTzOffsetHours(location.lat, location.lon);
  const toLocal = (iso) => {
    const ms = Date.parse(iso) + tzOffsetH * 3600000;
    const d = new Date(ms);
    return {
      date: d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()),
      hour: d.getUTCHours(),
      ms
    };
  };

  const parsed = series.map((entry) => {
    const inst = (entry.data && entry.data.instant && entry.data.instant.details) || {};
    const n1 = entry.data && entry.data.next_1_hours;
    const n6 = entry.data && entry.data.next_6_hours;
    const n12 = entry.data && entry.data.next_12_hours;
    const sym = (n1 && n1.summary && n1.summary.symbol_code) ||
      (n6 && n6.summary && n6.summary.symbol_code) ||
      (n12 && n12.summary && n12.summary.symbol_code) || 'partlycloudy_day';
    const precipMm = (n1 && n1.details && Number(n1.details.precipitation_amount)) ||
      (n6 && n6.details && Number(n6.details.precipitation_amount)) || 0;
    const locT = toLocal(entry.time);
    const windKmh = Math.round((Number(inst.wind_speed) || 0) * 3.6);
    const code = metSymbolToWmo(sym);
    const precipProb = precipMm > 0 ? Math.min(95, Math.round(30 + precipMm * 25)) : (code >= 51 ? 55 : 5);
    return {
      date: locT.date,
      hour: locT.hour,
      temp: Number(inst.air_temperature),
      humidity: Math.round(Number(inst.relative_humidity) || 0),
      windKmh,
      code,
      precipProb
    };
  }).filter((p) => Number.isFinite(p.temp));

  const first = parsed[0];
  const todayStr = first.date;

  // Build 24h hourly curve for today (00:00 - 23:00), filling earlier past hours gracefully from next day's matching hour or smooth baseline
  const byHour = {};
  parsed.forEach((p) => {
    if (p.date === todayStr && byHour[p.hour] === undefined) {
      byHour[p.hour] = p;
    }
  });
  const nextDayByHour = {};
  parsed.forEach((p) => {
    if (p.date !== todayStr && nextDayByHour[p.hour] === undefined) {
      nextDayByHour[p.hour] = p;
    }
  });

  const hourly = [];
  for (let h = 0; h < 24; h++) {
    const src = byHour[h] || nextDayByHour[h] || first;
    hourly.push({
      hour: h,
      time: pad2(h) + ':00',
      temp: Math.round(src.temp * 10) / 10,
      code: src.code,
      precipProb: src.precipProb
    });
  }

  // Group into daily buckets (up to 8 days: Today .. +7 days)
  const dayMap = new Map();
  parsed.forEach((p) => {
    if (!dayMap.has(p.date)) {
      dayMap.set(p.date, {
        date: p.date,
        high: p.temp,
        low: p.temp,
        code: p.code,
        middayCode: null,
        precipProb: p.precipProb,
        windMax: p.windKmh
      });
    }
    const bucket = dayMap.get(p.date);
    if (p.temp > bucket.high) bucket.high = p.temp;
    if (p.temp < bucket.low) bucket.low = p.temp;
    if (p.precipProb > bucket.precipProb) bucket.precipProb = p.precipProb;
    if (p.windKmh > bucket.windMax) bucket.windMax = p.windKmh;
    if (p.hour >= 11 && p.hour <= 15 && bucket.middayCode === null) bucket.middayCode = p.code;
    if (p.code >= 51 && bucket.code < 51) bucket.code = p.code;
  });

  const daily = Array.from(dayMap.values()).slice(0, 8).map((b) => ({
    date: b.date,
    high: Math.round(b.high * 10) / 10,
    low: Math.round(b.low * 10) / 10,
    code: b.code >= 51 ? b.code : (b.middayCode !== null ? b.middayCode : b.code),
    precipProb: b.precipProb,
    windMax: b.windMax
  }));

  // Ensure today's high/low reflects the full 24h curve
  if (daily[0]) {
    const hTemps = hourly.map((x) => x.temp);
    daily[0].high = Math.round(Math.max(daily[0].high, ...hTemps) * 10) / 10;
    daily[0].low = Math.round(Math.min(daily[0].low, ...hTemps) * 10) / 10;
  }

  // Simple wind-chill / apparent temp approximation
  const feelsLike = Math.round((first.temp - (first.windKmh > 10 ? Math.min(3, (first.windKmh - 10) * 0.12) : 0)) * 10) / 10;

  return {
    ok: true,
    updatedAt: Date.now(),
    source: 'met-no',
    timezone: tzOffsetH === 8 ? 'Asia/Shanghai' : 'UTC' + (tzOffsetH >= 0 ? '+' : '') + tzOffsetH,
    location,
    current: {
      temp: Math.round(first.temp * 10) / 10,
      feelsLike,
      humidity: first.humidity,
      windSpeed: first.windKmh,
      code: first.code,
      isDay: (first.hour >= 6 && first.hour < 18) ? 1 : 0,
      time: first.date + 'T' + pad2(first.hour) + ':00'
    },
    today: daily[0],
    hourly,
    daily
  };
}

async function fetchOpenMeteo(location) {
  const forecastUrl =
    'https://api.open-meteo.com/v1/forecast' +
    '?latitude=' + encodeURIComponent(String(location.lat)) +
    '&longitude=' + encodeURIComponent(String(location.lon)) +
    '&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m' +
    '&hourly=temperature_2m,precipitation_probability,weather_code' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max' +
    '&timezone=auto&forecast_days=8';
  const raw = await fetchJsonWithTimeout(forecastUrl, 6000);
  if (!raw || !raw.current || !raw.daily) throw new Error('Malformed Open-Meteo payload');
  return normalizeOpenMeteo(raw, location);
}

async function fetchMetNo(location) {
  const url = 'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=' +
    encodeURIComponent(location.lat.toFixed(4)) + '&lon=' + encodeURIComponent(location.lon.toFixed(4));
  const raw = await fetchJsonWithTimeout(url, 6000);
  return normalizeMetNo(raw, location);
}

export async function onRequestGet(context) {
  const request = context && context.request ? context.request : new Request('https://kb.033330.xyz/api/weather');
  const url = new URL(request.url);

  const q = url.searchParams.get('q');
  if (q !== null) {
    return handleCitySearch(q);
  }

  const location = await resolveLocation(request, url);

  try {
    // Race Open-Meteo and MET Norway in parallel -> fastest live source wins!
    const payload = await Promise.any([
      fetchOpenMeteo(location),
      fetchMetNo(location)
    ]);
    // Avoid caching auto-IP responses publicly across different visitors
    const cacheHeader = location.auto ? 'private, max-age=600' : 'public, max-age=900, s-maxage=900';
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': cacheHeader
      }
    });
  } catch (err) {
    return new Response(JSON.stringify({
      ok: false,
      error: String(err && err.message || err),
      location
    }), {
      status: 502,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }
}
