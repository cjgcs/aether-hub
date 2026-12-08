/* ==========================================================================
   AETHER HUB // Cloudflare Pages Function: China Domestic Daily News (20 Items)
   Route: GET /api/cn-news (Keyless Multi-Source Aggregation, 5-Min Edge Cache)
   Sources: ThePaper (澎湃新闻), ChinaNews (中新网), 36Kr (36氪), ITHome (IT之家), SSPAI (少数派)
   ========================================================================== */

const TARGET_COUNT = 20;

const DOMESTIC_SOURCES = [
  { name: '澎湃新闻', type: 'thepaper', url: 'https://cache.thepaper.cn/contentapi/wwwIndex/rightSidebar', defaultChannel: 'politics', quota: 5 },
  { name: '中新网要闻', type: 'rss', url: 'https://www.chinanews.com.cn/rss/scroll-news.xml', defaultChannel: 'politics', quota: 5 },
  { name: '中新网财经', type: 'rss', url: 'https://www.chinanews.com.cn/rss/finance.xml', defaultChannel: 'finance', quota: 4 },
  { name: '36氪', type: 'rss', url: 'https://36kr.com/feed', defaultChannel: 'tech', quota: 4 },
  { name: 'IT之家', type: 'rss', url: 'https://www.ithome.com/rss/', defaultChannel: 'tech', quota: 4 },
  { name: '中新网社会', type: 'rss', url: 'https://www.chinanews.com.cn/rss/society.xml', defaultChannel: 'society', quota: 4 },
  { name: '中新网文化', type: 'rss', url: 'https://www.chinanews.com.cn/rss/culture.xml', defaultChannel: 'life', quota: 3 },
  { name: '少数派', type: 'rss', url: 'https://sspai.com/feed', defaultChannel: 'life', quota: 3 }
];

async function fetchTextWithTimeout(url, timeoutMs = 4800) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AetherHub-CNNews/1.0)',
        'Accept': 'application/rss+xml, application/xml, application/json, text/xml, */*'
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
  if (!rawDate) {
    return formatNowBeijing();
  }
  const s = String(rawDate).trim();
  if (/^\d{1,2}小时前|\d{1,2}分钟前|刚刚|今天/.test(s)) {
    return s;
  }
  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) {
    return formatNowBeijing();
  }
  // Convert to UTC+8 (Beijing time)
  const bj = new Date(parsed.getTime() + 8 * 3600 * 1000);
  const mm = String(bj.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(bj.getUTCDate()).padStart(2, '0');
  const hh = String(bj.getUTCHours()).padStart(2, '0');
  const mi = String(bj.getUTCMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

function formatNowBeijing() {
  const bj = new Date(Date.now() + 8 * 3600 * 1000);
  const hh = String(bj.getUTCHours()).padStart(2, '0');
  const mi = String(bj.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mi}`;
}

function classifyDomesticChannel(title, summary, fallbackChannel) {
  const text = (title + ' ' + summary).toLowerCase();
  if (/芯片|\bai\b|大模型|人工智能|手机|华为|小米|苹果|鸿蒙|机器人|开源|算力|半导体|科技|航天|卫星|新能源车|自动驾驶|电脑|软件|互联网|数码/.test(text)) {
    return 'tech';
  }
  if (/股市|a股|基金|etf|央行|利率|gdp|经济|金融|财报|营收|上市|ipo|融资|消费|楼市|房价|外贸|出口|证券|投资|银行|通胀|财税|黄金/.test(text)) {
    return 'finance';
  }
  if (/国务院|外交部|两会|政策|条例|法规|部委|最高法|反腐|被查|省委|市委|全国人大|政协|政务|国防|医保|社保|税务/.test(text)) {
    return 'politics';
  }
  if (/文化|博物馆|电影|艺术|非遗|旅游|书店|阅读|健康|养生|饮食|生活|教育|高校|考试|效率|工具|设计|摄影|体育|马拉松/.test(text)) {
    return 'life';
  }
  if (/警方|通报|法院|地震|天气|寒潮|铁路|高铁|航班|春运|民生|社区|医院|消防|交通|案件|市民|消费者/.test(text)) {
    return 'society';
  }
  return fallbackChannel || 'politics';
}

function hashId(prefix, str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
  }
  return prefix + '_' + h.toString(36);
}

function parseRssItems(xml, source) {
  const results = [];
  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  for (const block of itemMatches) {
    const title = cleanText(extractTag(block, 'title'), 90);
    const link = cleanText(extractTag(block, 'link'), 400);
    const desc = cleanText(extractTag(block, 'description') || extractTag(block, 'content:encoded'), 160);
    const pubDate = cleanText(extractTag(block, 'pubDate') || extractTag(block, 'dc:date'), 60);

    if (!title || title.length < 5 || !link || !/^https?:\/\//i.test(link)) continue;
    const channel = classifyDomesticChannel(title, desc, source.defaultChannel);
    results.push({
      id: hashId('cn', link + '|' + title),
      channel,
      title,
      summary: desc && desc.length >= 10 ? desc : `来自${source.name}的国内实时报道，点击下方链接可查看完整正文。`,
      source: source.name,
      time: formatChinaTime(pubDate),
      url: link,
      bookmarked: false,
      isLive: true
    });
  }
  return results;
}

function parseThePaperItems(rawJson, source) {
  const parsed = JSON.parse(rawJson);
  const hotList = (parsed && parsed.data && Array.isArray(parsed.data.hotNews)) ? parsed.data.hotNews : [];
  const results = [];
  for (const h of hotList) {
    const contId = h && h.contId ? String(h.contId).trim() : '';
    const title = cleanText(h && h.name, 90);
    if (!contId || !title || title.length < 5) continue;
    const nodeName = cleanText(h && h.nodeInfo && h.nodeInfo.name, 20);
    const nodeDesc = cleanText(h && h.nodeInfo && (h.nodeInfo.desc || h.nodeInfo.summarize), 120);
    const url = `https://www.thepaper.cn/newsDetail_forward_${encodeURIComponent(contId)}`;
    const channel = classifyDomesticChannel(title, nodeName + ' ' + nodeDesc, source.defaultChannel);
    results.push({
      id: 'cn_tp_' + contId,
      channel,
      title,
      summary: nodeDesc ? `【澎湃 · ${nodeName || '热榜'}】${nodeDesc}` : `来自澎湃新闻热门榜单，点击下方链接阅读完整报道。`,
      source: nodeName ? `澎湃新闻 · ${nodeName}` : '澎湃新闻',
      time: formatChinaTime(h.pubTime),
      url,
      bookmarked: false,
      isLive: true
    });
  }
  return results;
}

async function fetchSource(source) {
  try {
    const text = await fetchTextWithTimeout(source.url, 7500);
    const items = source.type === 'thepaper'
      ? parseThePaperItems(text, source)
      : parseRssItems(text, source);
    return { source: source.name, ok: items.length > 0, items };
  } catch (err) {
    return { source: source.name, ok: false, items: [], error: err && err.message };
  }
}

function normalizeTitleKey(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .slice(0, 18);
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
  const cacheKey = reqUrl ? new Request(`${reqUrl.origin}/api/cn-news`, { method: 'GET' }) : null;
  const edgeCache = (typeof caches !== 'undefined' && caches.default) ? caches.default : null;

  if (edgeCache && cacheKey && !(reqUrl && reqUrl.searchParams.get('fresh') === '1')) {
    try {
      const cached = await edgeCache.match(cacheKey);
      if (cached) return cached;
    } catch (_) {}
  }

  const fetched = await Promise.all(DOMESTIC_SOURCES.map(fetchSource));
  const seenKeys = new Set();
  const seenUrls = new Set();
  const picked = [];
  const overflow = [];

  // First pass: round-robin / quota-balanced picks so all domestic channels are represented
  for (let i = 0; i < DOMESTIC_SOURCES.length; i++) {
    const src = DOMESTIC_SOURCES[i];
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

  // Interleave picked items across channels for balanced reading order
  const byChannel = { politics: [], finance: [], tech: [], society: [], life: [] };
  for (const item of picked) {
    (byChannel[item.channel] || byChannel.politics).push(item);
  }
  const channelOrder = ['politics', 'finance', 'tech', 'society', 'life'];
  const balanced = [];
  let progressed = true;
  while (balanced.length < TARGET_COUNT && progressed) {
    progressed = false;
    for (const ch of channelOrder) {
      if (byChannel[ch].length > 0 && balanced.length < TARGET_COUNT) {
        balanced.push(byChannel[ch].shift());
        progressed = true;
      }
    }
  }

  // Top up to 20 from overflow if needed
  for (const item of overflow) {
    if (balanced.length >= TARGET_COUNT) break;
    balanced.push(item);
  }

  const activeSources = fetched.filter((f) => f.ok).map((f) => f.source);
  const ok = balanced.length > 0;

  const response = new Response(JSON.stringify({
    ok,
    count: balanced.length,
    updatedAt: Date.now(),
    sources: activeSources,
    items: balanced.slice(0, TARGET_COUNT)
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
