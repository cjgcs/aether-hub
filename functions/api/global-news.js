/* ==========================================================================
   AETHER HUB // Cloudflare Pages Function: Global News with Geo-Tagging & Advice
   Route: GET /api/global-news (Chinese Global News + Actionable Advice + URLs)
   - Default: zero-key intelligent rule engine for tailored per-article advice
   - Optional AI upgrade: set AI_API_KEY (+ optional AI_API_URL / AI_MODEL) in
     Cloudflare Pages env vars to automatically enrich advice with LLM insights
   ========================================================================== */

const TARGET_COUNT = 14;

const GLOBAL_SOURCES = [
  { name: '中新网国际', url: 'https://www.chinanews.com.cn/rss/world.xml', globalOnly: false, quota: 8 },
  { name: 'FT中文网', url: 'https://www.ftchinese.com/rss/feed', globalOnly: false, quota: 4 },
  { name: '中新网财经', url: 'https://www.chinanews.com.cn/rss/finance.xml', globalOnly: true, quota: 3 },
  { name: '36氪全球', url: 'https://36kr.com/feed', globalOnly: true, quota: 3 },
  { name: 'BBC中文', url: 'https://feeds.bbci.co.uk/zhongwen/simp/rss.xml', globalOnly: false, quota: 3 }
];

// Rich Chinese geo-tagging dictionary for accurate 3D Globe & 2D Map pins
const GEO_PLACES = [
  { kw: ['华盛顿', '白宫', '美联储', '五角大楼', '美国国会'], location: '美国 · 华盛顿', region: 'americas', lat: 38.90, lng: -77.04 },
  { kw: ['纽约', '华尔街', '美股', '纳斯达克', '道琼斯', '联合国'], location: '美国 · 纽约', region: 'americas', lat: 40.71, lng: -74.01 },
  { kw: ['硅谷', '旧金山', '加州', '洛杉矶', 'openai', '英伟达', '苹果', '特斯拉', '谷歌', '微软', 'meta'], location: '美国 · 旧金山', region: 'americas', lat: 37.77, lng: -122.42 },
  { kw: ['美国', '美方', '特朗普', '拜登', '美元'], location: '美国 · 华盛顿', region: 'americas', lat: 38.90, lng: -77.04 },
  { kw: ['加拿大', '渥太华', '多伦多', '温哥华'], location: '加拿大 · 多伦多', region: 'americas', lat: 43.65, lng: -79.38 },
  { kw: ['墨西哥'], location: '墨西哥 · 墨西哥城', region: 'americas', lat: 19.43, lng: -99.13 },
  { kw: ['巴西', '里约', '圣保罗', '拉美'], location: '巴西 · 圣保罗', region: 'americas', lat: -23.55, lng: -46.63 },
  { kw: ['阿根廷', '智利', '秘鲁'], location: '阿根廷 · 布宜诺斯艾利斯', region: 'americas', lat: -34.60, lng: -58.38 },

  { kw: ['欧盟', '布鲁塞尔', '北约', '欧元区', '欧洲央行'], location: '比利时 · 布鲁塞尔', region: 'europe', lat: 50.85, lng: 4.35 },
  { kw: ['英国', '伦敦', '英镑', '苏格兰'], location: '英国 · 伦敦', region: 'europe', lat: 51.51, lng: -0.13 },
  { kw: ['法国', '巴黎', '马克龙'], location: '法国 · 巴黎', region: 'europe', lat: 48.86, lng: 2.35 },
  { kw: ['德国', '柏林', '法兰克福', '慕尼黑'], location: '德国 · 柏林', region: 'europe', lat: 52.52, lng: 13.40 },
  { kw: ['瑞士', '日内瓦', '达沃斯', '苏黎世', '世卫', 'wto'], location: '瑞士 · 日内瓦', region: 'europe', lat: 46.20, lng: 6.14 },
  { kw: ['意大利', '罗马', '米兰'], location: '意大利 · 罗马', region: 'europe', lat: 41.90, lng: 12.50 },
  { kw: ['西班牙', '马德里', '巴塞罗那'], location: '西班牙 · 马德里', region: 'europe', lat: 40.42, lng: -3.70 },
  { kw: ['荷兰', '阿姆斯特丹', 'asml', '光刻机'], location: '荷兰 · 阿姆斯特丹', region: 'europe', lat: 52.37, lng: 4.90 },
  { kw: ['俄罗斯', '莫斯科', '俄方', '克里姆林宫', '普京'], location: '俄罗斯 · 莫斯科', region: 'europe', lat: 55.76, lng: 37.62 },
  { kw: ['乌克兰', '基辅', '俄乌'], location: '乌克兰 · 基辅', region: 'europe', lat: 50.45, lng: 30.52 },
  { kw: ['波兰', '瑞典', '挪威', '芬兰', '丹麦', '北欧', '欧洲'], location: '欧洲 · 布鲁塞尔', region: 'europe', lat: 50.85, lng: 4.35 },

  { kw: ['日本', '东京', '大阪', '日元', '日本央行'], location: '日本 · 东京', region: 'apac', lat: 35.68, lng: 139.65 },
  { kw: ['韩国', '首尔', '三星', '韩元'], location: '韩国 · 首尔', region: 'apac', lat: 37.57, lng: 126.98 },
  { kw: ['新加坡', '东盟', '东南亚'], location: '新加坡', region: 'apac', lat: 1.35, lng: 103.82 },
  { kw: ['泰国', '曼谷', '越南', '马来西亚', '印尼', '雅加达', '菲律宾', '马尼拉'], location: '东南亚 · 曼谷', region: 'apac', lat: 13.76, lng: 100.50 },
  { kw: ['印度', '新德里', '孟买', '班加罗尔'], location: '印度 · 新德里', region: 'apac', lat: 28.61, lng: 77.21 },
  { kw: ['澳大利亚', '悉尼', '墨尔本', '澳洲', '新西兰'], location: '澳大利亚 · 悉尼', region: 'apac', lat: -33.87, lng: 151.21 },
  { kw: ['香港', '粤港澳', '珠海', '澳门'], location: '中国 · 香港', region: 'apac', lat: 22.32, lng: 114.17 },
  { kw: ['上海', '进博会', '长三角'], location: '中国 · 上海', region: 'apac', lat: 31.23, lng: 121.47 },
  { kw: ['中国', '北京', '中欧', '中美', '亚太'], location: '中国 · 北京', region: 'apac', lat: 39.90, lng: 116.40 },

  { kw: ['以色列', '加沙', '耶路撒冷', '巴勒斯坦', '黎巴嫩', '叙利亚'], location: '中东 · 耶路撒冷', region: 'mena', lat: 31.77, lng: 35.21 },
  { kw: ['伊朗', '德黑兰'], location: '伊朗 · 德黑兰', region: 'mena', lat: 35.69, lng: 51.39 },
  { kw: ['沙特', '利雅得', '欧佩克', 'opec', '石油'], location: '沙特 · 利雅得', region: 'mena', lat: 24.71, lng: 46.68 },
  { kw: ['阿联酋', '迪拜', '阿布扎比', '卡塔尔', '中东'], location: '阿联酋 · 迪拜', region: 'mena', lat: 25.20, lng: 55.27 },
  { kw: ['土耳其', '伊斯坦布尔', '安卡拉'], location: '土耳其 · 伊斯坦布尔', region: 'mena', lat: 41.01, lng: 28.98 },
  { kw: ['埃及', '开罗', '苏伊士', '红海'], location: '埃及 · 开罗', region: 'mena', lat: 30.04, lng: 31.24 },
  { kw: ['南非', '约翰内斯堡', '肯尼亚', '尼日利亚', '非洲'], location: '南非 · 约翰内斯堡', region: 'mena', lat: -26.20, lng: 28.05 }
];

const GLOBAL_KEYWORD_RE = /全球|国际|美国|美股|欧洲|欧盟|日本|韩国|俄罗斯|乌克兰|中东|英国|法国|德国|印度|新加坡|东南亚|澳大利亚|加拿大|巴西|联合国|美联储|央行|汇率|美元|日元|黄金|原油|关税|贸易|跨国|海外|世界|openai|英伟达|特斯拉|苹果|谷歌|微软/i;

async function fetchTextWithTimeout(url, timeoutMs = 4800) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AetherHub-GlobalNews/1.0)',
        'Accept': 'application/rss+xml, application/xml, text/xml, */*'
      }
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function decodeHtmlEntities(str) {
  if (!str) return '';
  return String(str)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    });
}

function cleanText(raw, maxLen) {
  const stripped = decodeHtmlEntities(raw)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[\u3000\s]+/g, ' ')
    .trim();
  if (maxLen && stripped.length > maxLen) {
    return stripped.slice(0, maxLen - 1).trim() + '…';
  }
  return stripped;
}

function extractTag(block, tagName) {
  const re = new RegExp('<' + tagName + '(?:\\s[^>]*)?>([\\s\\S]*?)<\\/' + tagName + '>', 'i');
  const m = block.match(re);
  return m ? m[1] : '';
}

function formatChinaTime(rawDate) {
  if (!rawDate) return '刚刚';
  const parsed = new Date(String(rawDate).trim());
  if (Number.isNaN(parsed.getTime())) return '今日';
  const bj = new Date(parsed.getTime() + 8 * 3600 * 1000);
  const mm = String(bj.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(bj.getUTCDate()).padStart(2, '0');
  const hh = String(bj.getUTCHours()).padStart(2, '0');
  const mi = String(bj.getUTCMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

function detectGeo(title, summary) {
  const text = (title + ' ' + summary).toLowerCase();
  for (const p of GEO_PLACES) {
    for (const kw of p.kw) {
      if (text.includes(kw.toLowerCase())) {
        return { location: p.location, region: p.region, lat: p.lat, lng: p.lng };
      }
    }
  }
  return { location: '全球 · 国际', region: 'europe', lat: 46.20, lng: 6.14 };
}

function classifyGlobalCategory(title, summary) {
  const text = (title + ' ' + summary).toLowerCase();
  if (/\bai\b|人工智能|大模型|芯片|半导体|航天|太空|卫星|机器人|量子|生物|医药|科技|开源|苹果|英伟达|谷歌|微软|特斯拉|\b5g\b|\b6g\b/.test(text)) {
    return 'tech';
  }
  if (/股市|美股|纳斯达克|美联储|央行|利率|降息|加息|汇率|美元|日元|欧元|通胀|\bgdp\b|经济|金融|贸易|关税|黄金|原油|债市|并购|财报|市场/.test(text)) {
    return 'economy';
  }
  if (/气候|环保|碳中和|新能源|光伏|风电|地震|台风|极端天气|洪水|海洋|生态|冰川|核能|能源转型/.test(text)) {
    return 'climate';
  }
  if (/文化|教育|旅游|签证|航空|体育|奥运|世界杯|电影|艺术|博物馆|留学|社会|人口|历史/.test(text)) {
    return 'culture';
  }
  return 'geopolitics';
}

function assessImpact(title, summary, category) {
  const text = (title + ' ' + summary).toLowerCase();
  if (/美联储|降息|加息|美股|关税|战争|冲突|停火|制裁|芯片|\bai\b|人工智能|原油|黄金|央行|协议|峰会|突破|23小时|全球/.test(text)) {
    return '高';
  }
  return category === 'economy' || category === 'geopolitics' ? '高' : '中';
}

// Tailored Chinese advice engine based on topic, asset/industry impact, and personal actionability
function buildRuleAdvice(title, summary, category, location) {
  const text = (title + ' ' + summary).toLowerCase();

  if (/美股|纳斯达克|道琼斯|23小时交易|股市|债市/.test(text)) {
    return '涉及海外核心资本市场交易规则或波动：持有美股/QDII 基金者建议检查仓位与止损策略，留意盘前盘后流动性变化，避免熬夜追涨杀跌。';
  }
  if (/美联储|央行|降息|加息|利率|通胀|\bcpi\b/.test(text)) {
    return '宏观利率预期直接影响全球资产定价与汇率：可关注美元/人民币汇率及债券、黄金配置节奏，暂缓高杠杆激进操作，以分散稳健为主。';
  }
  if (/汇率|美元|日元|欧元|英镑|黄金|原油|大宗商品|石油/.test(text)) {
    return '汇市与大宗商品波动传导较快：近期有海外消费、留学换汇或跨境采购计划者，可结合看板汇率条分批操作，避免单点集中换汇。';
  }
  if (/关税|贸易|制裁|出口|供应链|航运|红海|运河/.test(text)) {
    return '跨境贸易与供应链扰动可能推高相关品类成本：外贸、跨境电商及制造业从业者建议提前核查备货周期与替代物流方案，做好价格缓冲。';
  }
  if (/\bai\b|大模型|人工智能|芯片|半导体|算力|机器人|开源/.test(text)) {
    return '全球 AI 与算力迭代正在重塑个人效率边界：建议评估自身工作流中可引入的新工具/端侧模型，持续跟进相关技能栈以保持职业竞争力。';
  }
  if (/航天|太空|卫星|量子|能源|新能源|核能|医药|生物/.test(text)) {
    return '前沿科技合作与基础设施演进具有中长期红利：可将其纳入个人行业观察清单，重点追踪商业化落地节点与产业链上游机会。';
  }
  if (/签证|免签|航班|航空|旅游|入境|地震|台风|安全|预警/.test(text)) {
    return `涉及 ${location} 周边出行与签证动态：近期有出境差旅或旅游计划者，建议提前确认航司政策、使领馆安全提醒及保险覆盖范围。`;
  }
  if (/冲突|停火|战争|军演|外交|峰会|选举|政局/.test(text)) {
    return '地缘政治事件易引发短期避险情绪与市场波动：保持信息多源交叉验证，避免被情绪化标题误导，重点关注对能源、航运及外汇的实质影响。';
  }
  if (category === 'climate') {
    return '环境与气候政策正加速影响能源与出行成本：可关注绿色低碳产业趋势，日常出行与户外安排多留意极端天气预警。';
  }
  if (category === 'culture') {
    return '跨文化与社会趋势有助于拓宽全球视野：可将感兴趣的话题一键摘录至今日复盘，沉淀为长期个人知识卡片。';
  }
  return '建议点击原文核实核心数据与多方观点；如与你的工作、投资或出行相关，可一键加入今日待办做进一步跟进。';
}

async function enrichAdviceWithOptionalAI(items, env) {
  const apiKey = env && env.AI_API_KEY ? String(env.AI_API_KEY).trim() : '';
  if (!apiKey || !items.length) return items;

  const apiUrl = (env.AI_API_URL && String(env.AI_API_URL).trim()) || 'https://api.deepseek.com/chat/completions';
  const model = (env.AI_MODEL && String(env.AI_MODEL).trim()) || 'deepseek-chat';

  const compactInput = items.map((it, idx) => ({
    i: idx,
    t: it.title,
    s: it.summary.slice(0, 90),
    l: it.location
  }));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    const res = await fetch(apiUrl, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + apiKey
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        messages: [
          {
            role: 'system',
            content: '你是个人效率与全球趋势顾问。请为每条全球新闻给出一条简洁、具体、可执行的中文应对或关注建议（35~65字），严格返回 JSON 数组：[{"i":0,"advice":"..."}]，不要输出其他任何文字。'
          },
          {
            role: 'user',
            content: JSON.stringify(compactInput)
          }
        ]
      })
    });
    if (!res.ok) return items;
    const data = await res.json();
    const content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (!content) return items;
    const jsonMatch = content.match(/\[[\s\S]*\]/);
    if (!jsonMatch) return items;
    const arr = JSON.parse(jsonMatch[0]);
    if (!Array.isArray(arr)) return items;
    for (const row of arr) {
      if (row && typeof row.i === 'number' && items[row.i] && typeof row.advice === 'string' && row.advice.trim().length >= 10) {
        items[row.i].advice = row.advice.trim();
        items[row.i].adviceByAI = true;
      }
    }
  } catch (_) {
    // Seamless fallback to built-in rule engine advice
  } finally {
    clearTimeout(timer);
  }
  return items;
}

function hashId(prefix, str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
  }
  return prefix + '_' + h.toString(36);
}

function normalizeTitleKey(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .slice(0, 18);
}

async function fetchGlobalSource(source) {
  try {
    const xml = await fetchTextWithTimeout(source.url, 7500);
    const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
    const results = [];
    for (const block of itemMatches) {
      const title = cleanText(extractTag(block, 'title'), 90);
      const link = cleanText(extractTag(block, 'link'), 400);
      const desc = cleanText(extractTag(block, 'description') || extractTag(block, 'content:encoded'), 180);
      const pubDate = cleanText(extractTag(block, 'pubDate') || extractTag(block, 'dc:date'), 60);

      if (!title || title.length < 5 || !link || !/^https?:\/\//i.test(link)) continue;
      if (source.globalOnly && !GLOBAL_KEYWORD_RE.test(title + ' ' + desc)) continue;

      const geo = detectGeo(title, desc);
      const category = classifyGlobalCategory(title, desc);
      const impact = assessImpact(title, desc, category);
      const summary = desc && desc.length >= 10 ? desc : `来自${source.name}的全球实时报道，点击下方链接可查看原文详情。`;
      const advice = buildRuleAdvice(title, summary, category, geo.location);

      results.push({
        id: hashId('gn', link + '|' + title),
        title,
        location: geo.location,
        region: geo.region,
        lat: geo.lat,
        lng: geo.lng,
        category,
        impact,
        time: formatChinaTime(pubDate),
        summary,
        advice,
        source: source.name,
        url: link,
        bookmarked: false,
        isLive: true
      });
    }
    return { source: source.name, ok: results.length > 0, items: results };
  } catch (err) {
    return { source: source.name, ok: false, items: [], error: err && err.message };
  }
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept'
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet(context) {
  const reqUrl = context && context.request ? new URL(context.request.url) : null;
  const cacheKey = reqUrl ? new Request(`${reqUrl.origin}/api/global-news`, { method: 'GET' }) : null;
  const edgeCache = (typeof caches !== 'undefined' && caches.default) ? caches.default : null;

  if (edgeCache && cacheKey && !(reqUrl && reqUrl.searchParams.get('fresh') === '1')) {
    try {
      const cached = await edgeCache.match(cacheKey);
      if (cached) return cached;
    } catch (_) {}
  }

  const fetched = await Promise.all(GLOBAL_SOURCES.map(fetchGlobalSource));
  const seenKeys = new Set();
  const seenUrls = new Set();
  const picked = [];
  const overflow = [];

  for (let i = 0; i < GLOBAL_SOURCES.length; i++) {
    const src = GLOBAL_SOURCES[i];
    const items = fetched[i].items || [];
    let taken = 0;
    for (const item of items) {
      const key = normalizeTitleKey(item.title);
      if (!key || seenKeys.has(key) || seenUrls.has(item.url)) continue;
      seenKeys.add(key);
      seenUrls.add(item.url);
      if (taken < src.quota) {
        picked.push(item);
        taken++;
      } else {
        overflow.push(item);
      }
    }
  }

  for (const item of overflow) {
    if (picked.length >= TARGET_COUNT) break;
    picked.push(item);
  }

  // Slightly spread pins that land on identical city coordinates so globe markers remain distinct
  const coordCounts = {};
  const finalItems = picked.slice(0, TARGET_COUNT).map((item) => {
    const ck = `${item.lat.toFixed(1)},${item.lng.toFixed(1)}`;
    const count = coordCounts[ck] || 0;
    coordCounts[ck] = count + 1;
    if (count > 0) {
      const angle = count * 1.45;
      const radius = 1.4 + count * 0.5;
      return Object.assign({}, item, {
        lat: Math.max(-75, Math.min(75, Number((item.lat + Math.sin(angle) * radius).toFixed(2)))),
        lng: Number((item.lng + Math.cos(angle) * radius).toFixed(2))
      });
    }
    return item;
  });

  await enrichAdviceWithOptionalAI(finalItems, context && context.env);

  const activeSources = fetched.filter((f) => f.ok).map((f) => f.source);
  const aiEnhanced = finalItems.some((it) => it.adviceByAI);
  const ok = finalItems.length > 0;

  const response = new Response(JSON.stringify({
    ok,
    count: finalItems.length,
    aiEnhanced,
    updatedAt: Date.now(),
    sources: activeSources,
    items: finalItems
  }), {
    status: 200,
    headers: Object.assign({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': ok ? 'public, max-age=180, s-maxage=180' : 'no-store'
    }, CORS_HEADERS)
  });

  if (ok && edgeCache && cacheKey) {
    try {
      const putPromise = edgeCache.put(cacheKey, response.clone());
      if (context && typeof context.waitUntil === 'function') {
        context.waitUntil(putPromise);
      }
    } catch (_) {}
  }

  return response;
}
