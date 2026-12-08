/* ==========================================================================
   AETHER HUB // Cloudflare Pages Function: China Domestic Major & Incident News (20 Items)
   Route: GET /api/cn-news (Multi-Source Official + Third-Party Media, 3-Min Edge Cache)
   Focus: Provincial casualties/accidents, disasters/alerts, major national/provincial events,
          legal bulletins, and key regional news.
   Official Sources: CCTV (Society / Law / China), ChinaNews (Society / Law / China / Scroll)
   Third-Party Sources: ThePaper (澎湃新闻), Sina Domestic Roll (极目/红星/封面/南都等), Toutiao Hot (filtered)
   ========================================================================== */

const TARGET_COUNT = 20;

const DOMESTIC_SOURCES = [
  // Official Media (官媒)
  { name: '央视新闻 · 社会', type: 'cctv', mediaType: 'official', url: 'https://news.cctv.com/2019/07/gaiban/cmsdatainterface/page/society_1.jsonp?cb=society', defaultChannel: 'incident', maxTake: 6 },
  { name: '央视新闻 · 法治', type: 'cctv', mediaType: 'official', url: 'https://news.cctv.com/2019/07/gaiban/cmsdatainterface/page/law_1.jsonp?cb=law', defaultChannel: 'legal', maxTake: 5 },
  { name: '央视新闻 · 国内', type: 'cctv', mediaType: 'official', url: 'https://news.cctv.com/2019/07/gaiban/cmsdatainterface/page/china_1.jsonp?cb=china', defaultChannel: 'major', maxTake: 5 },
  { name: '中新网 · 社会', type: 'rss', mediaType: 'official', url: 'https://www.chinanews.com.cn/rss/society.xml', defaultChannel: 'incident', maxTake: 5 },
  { name: '中新网 · 法治', type: 'rss', mediaType: 'official', url: 'https://www.chinanews.com.cn/rss/fz.xml', defaultChannel: 'legal', maxTake: 4 },
  { name: '中新网 · 国内', type: 'rss', mediaType: 'official', url: 'https://www.chinanews.com.cn/rss/china.xml', defaultChannel: 'major', maxTake: 4 },
  { name: '中新网 · 滚动', type: 'rss', mediaType: 'official', url: 'https://www.chinanews.com.cn/rss/scroll-news.xml', defaultChannel: 'regional', maxTake: 4 },
  // Third-Party & Regional Frontline Media (第三方)
  { name: '澎湃新闻', type: 'thepaper', mediaType: 'thirdparty', url: 'https://cache.thepaper.cn/contentapi/wwwIndex/rightSidebar', defaultChannel: 'regional', maxTake: 6 },
  { name: '新浪国内滚动', type: 'sina', mediaType: 'thirdparty', url: 'https://feed.mix.sina.com.cn/api/roll/get?pageid=153&lid=2509&k=&num=45&page=1', defaultChannel: 'regional', maxTake: 6 },
  { name: '今日头条热点', type: 'toutiao', mediaType: 'thirdparty', url: 'https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc', defaultChannel: 'regional', maxTake: 4 }
];

const OFFICIAL_MEDIA_RE = /央视|新华社|新华网|人民日报|人民网|中新网|中新社|光明日报|经济日报|中国日报|法治日报|检察日报|解放军报|中国新闻网|应急管理部|公安部|最高检|最高法/;

// 34 Chinese provincial-level regions + major cities/prefectures mapping
const PROVINCE_RULES = [
  ['北京', ['北京', '朝阳区', '海淀区', '通州', '大兴', '昌平']],
  ['上海', ['上海', '浦东', '徐汇', '闵行', '嘉定', '松江']],
  ['天津', ['天津', '滨海新区']],
  ['重庆', ['重庆', '万州', '涪陵', '渝中', '江北']],
  ['广东', ['广东', '广州', '深圳', '珠海', '佛山', '东莞', '中山', '惠州', '汕头', '湛江', '江门', '肇庆', '茂名', '揭阳', '梅州', '清远', '韶关', '粤']],
  ['江苏', ['江苏', '南京', '苏州', '无锡', '常州', '南通', '徐州', '扬州', '盐城', '泰州', '镇江', '淮安', '连云港', '宿迁', '昆山']],
  ['浙江', ['浙江', '杭州', '宁波', '温州', '嘉兴', '湖州', '绍兴', '金华', '衢州', '舟山', '台州', '丽水', '义乌']],
  ['山东', ['山东', '济南', '青岛', '烟台', '潍坊', '临沂', '济宁', '淄博', '威海', '泰安', '聊城', '德州', '枣庄', '日照', '菏泽']],
  ['河南', ['河南', '郑州', '洛阳', '开封', '南阳', '新乡', '安阳', '焦作', '许昌', '商丘', '周口', '信阳', '驻马店', '平顶山']],
  ['四川', ['四川', '成都', '绵阳', '德阳', '宜宾', '泸州', '南充', '乐山', '眉山', '达州', '凉山', '甘孜', '阿坝', '自贡', '攀枝花', '川']],
  ['湖北', ['湖北', '武汉', '宜昌', '襄阳', '荆州', '黄冈', '孝感', '十堰', '荆门', '咸宁', '黄石', '恩施', '鄂']],
  ['湖南', ['湖南', '长沙', '株洲', '湘潭', '衡阳', '岳阳', '常德', '郴州', '邵阳', '益阳', '永州', '怀化', '张家界', '湘']],
  ['福建', ['福建', '福州', '厦门', '泉州', '漳州', '莆田', '宁德', '龙岩', '三明', '南平', '闽']],
  ['安徽', ['安徽', '合肥', '芜湖', '蚌埠', '阜阳', '安庆', '马鞍山', '滁州', '宿州', '六安', '淮南', '宣城', '黄山', '皖']],
  ['河北', ['河北', '石家庄', '唐山', '保定', '邯郸', '沧州', '廊坊', '邢台', '秦皇岛', '张家口', '承德', '衡水', '雄安']],
  ['陕西', ['陕西', '西安', '咸阳', '宝鸡', '渭南', '榆林', '延安', '汉中', '安康', '商洛', '陕']],
  ['辽宁', ['辽宁', '沈阳', '大连', '鞍山', '抚顺', '本溪', '丹东', '锦州', '营口', '辽阳', '盘锦', '葫芦岛']],
  ['江西', ['江西', '南昌', '赣州', '九江', '上饶', '宜春', '吉安', '抚州', '景德镇', '萍乡', '新余']],
  ['广西', ['广西', '南宁', '柳州', '桂林', '北海', '玉林', '百色', '梧州', '钦州', '贵港', '防城港']],
  ['云南', ['云南', '昆明', '曲靖', '大理', '丽江', '玉溪', '红河', '昭通', '保山', '西双版纳', '德宏', '普洱', '滇']],
  ['山西', ['山西', '太原', '大同', '运城', '临汾', '长治', '晋城', '吕梁', '晋中', '忻州', '阳泉', '朔州']],
  ['贵州', ['贵州', '贵阳', '遵义', '毕节', '六盘水', '安顺', '黔东南', '黔南', '黔西南', '铜仁']],
  ['黑龙江', ['黑龙江', '哈尔滨', '齐齐哈尔', '大庆', '牡丹江', '佳木斯', '绥化', '鸡西', '鹤岗', '黑河', '伊春']],
  ['吉林', ['吉林', '长春', '延边', '四平', '通化', '白城', '松原', '辽源', '白山']],
  ['内蒙古', ['内蒙古', '呼和浩特', '包头', '鄂尔多斯', '赤峰', '通辽', '呼伦贝尔', '巴彦淖尔', '锡林郭勒', '乌海']],
  ['新疆', ['新疆', '乌鲁木齐', '喀什', '伊犁', '阿克苏', '克拉玛依', '库尔勒', '吐鲁番', '和田', '昌吉', '哈密', '阿勒泰']],
  ['甘肃', ['甘肃', '兰州', '天水', '酒泉', '张掖', '庆阳', '平凉', '白银', '武威', '甘南', '临夏', '陇南', '定西', '嘉峪关']],
  ['海南', ['海南', '海口', '三亚', '儋州', '琼海', '文昌', '万宁', '三沙']],
  ['宁夏', ['宁夏', '银川', '石嘴山', '吴忠', '固原', '中卫']],
  ['青海', ['青海', '西宁', '海东', '格尔木', '玉树', '海西', '海北', '果洛']],
  ['西藏', ['西藏', '拉萨', '日喀则', '林芝', '昌都', '那曲', '山南', '阿里']],
  ['香港', ['香港', '港府', '港警']],
  ['澳门', ['澳门']],
  ['台湾', ['台湾', '台北', '高雄', '台中', '花莲', '台东', '台南', '新竹']]
];

// Keyword engines for incident/casualty, disaster, major event, legal, and noise filtering
const CASUALTY_TITLE_RE = /伤亡|遇难|身亡|死亡|失联|致\d+死|致\d+伤|致\d+人|重伤|轻伤|坠亡|溺亡|窒息|中毒|火灾|起火|爆燃|爆炸|坍塌|塌方|垮塌|坠落|坠毁|翻车|追尾|相撞|侧翻|落水|矿难|透水|瓦斯|燃气泄漏|化学泄漏|隧道.*火|重大.*事故|安全生产事故|挂牌督办.*事故|持刀伤人|砍伤|撞人|搜救|应急救援/;
const CASUALTY_SUMMARY_RE = /致\d+死|致\d+人死亡|致\d+人遇难|致\d+人受伤|\d+人死亡|\d+人遇难|\d+人失联|\d+人重伤|烟花.*爆炸|爆燃事故|火灾事故|坍塌事故|矿难|透水事故|瓦斯爆炸|持刀伤人/;
const DISASTER_RE = /地震|震源深度|余震|海啸|台风|暴雨|特大暴雨|洪水|洪涝|山洪|泥石流|滑坡|崩塌|暴雪|大暴雪|寒潮|冰雹|龙卷风|沙尘暴|森林火灾|山火|林火|火情|地质灾害|气象预警|红色预警|橙色预警|防汛|抗旱|应急响应|受灾/;
const LEGAL_RE = /最高检|最高法|公安部|警方通报|警情通报|挂牌督办|检察院|公诉|提起公诉|一审|二审|终审|宣判|判处|死刑|无期徒刑|刑拘|刑事拘留|批准逮捕|批捕|立案侦查|被查|落马|双开|审查调查|严重违纪违法|反腐|打虎|专项整治|涉案|诈骗|涉黑|涉毒|危害生产安全/;
const MAJOR_RE = /中央政治局|国务院|全国人大|全国政协|总书记|发改委|工信部|应急管理部|财政部|央行|人民银行|证监会|市场监管总局|交通运输部|生态环境部|卫健委|教育部|重大工程|全线贯通|建成通车|正式通车|成功发射|首飞|重大突破|国家重点|白皮书|重磅|全国.*大会|铁路建设|万亿/;
const FOREIGN_NOISE_RE = /美股|特斯拉|SpaceX|美联储|特朗普|拜登|白宫|五角大楼|乌克兰|以色列|加沙|伊朗|胡塞|沙特|叙利亚|欧洲央行|日本央行|纳斯达克|道琼斯|华尔街|马斯克|好莱坞|英超|NBA|欧冠|曼联|皇马|在美|纽约|洛杉矶|旧金山|伦敦|巴黎|东京|首尔|莫斯科|梁杰财/i;
const FOREIGN_SOURCE_RE = /全球速报|World湃|澎湃世界观|环球市场播报|海外|国际/;
const FINANCE_OPED_RE = /量化投资|多策略产品|黄金市场|债务率|高杠杆困局|券商|基金经理|首席经济学家|分析师|评级|目标价|A股开盘|午评|收评/;
const ENT_NOISE_RE = /综艺|明星|恋情|离婚|红毯|票房|热播剧|偶像|粉丝|选秀|穿搭|护肤|电竞|手游|英雄联盟|王者荣耀|霸座|网红|直播带货|短剧|演唱会/;

async function fetchTextWithTimeout(url, timeoutMs = 7000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept': 'application/json, application/rss+xml, application/xml, text/xml, */*'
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

function hashId(prefix, str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return prefix + '_' + Math.abs(h).toString(36);
}

function parseTimestampMs(rawDate) {
  if (!rawDate) return 0;
  if (typeof rawDate === 'number') {
    return rawDate > 1e12 ? rawDate : rawDate * 1000;
  }
  const s = String(rawDate).trim();
  if (/^\d{10}$/.test(s)) return Number(s) * 1000;
  if (/^\d{13}$/.test(s)) return Number(s);
  // Handle Beijing time strings like "2026-12-08 17:31:11"
  if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(s)) {
    const iso = s.replace(/\s+/, 'T') + '+08:00';
    const d = new Date(iso);
    if (!Number.isNaN(d.getTime())) return d.getTime();
  }
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? 0 : parsed.getTime();
}

function formatChinaTime(rawDate) {
  if (!rawDate) return '今日';
  const s = String(rawDate).trim();
  if (/分钟前|小时前|刚刚/.test(s)) return s;
  const ts = parseTimestampMs(rawDate);
  if (!ts) return '今日';
  const bj = new Date(ts + 8 * 3600 * 1000);
  const mm = String(bj.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(bj.getUTCDate()).padStart(2, '0');
  const hh = String(bj.getUTCHours()).padStart(2, '0');
  const mi = String(bj.getUTCMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

function detectProvince(title, summary) {
  const titleText = String(title || '');
  const fullText = titleText + ' ' + String(summary || '');
  // Prefer province match directly in title first
  for (const [prov, keywords] of PROVINCE_RULES) {
    for (const kw of keywords) {
      if (kw.length === 1) continue;
      if (titleText.includes(kw)) return prov;
    }
  }
  for (const [prov, keywords] of PROVINCE_RULES) {
    for (const kw of keywords) {
      if (kw.length === 1) continue;
      if (fullText.includes(kw)) return prov;
    }
  }
  return '全国';
}

function classifyAndScore(title, summary, defaultChannel, tsMs, province, mediaType) {
  const text = `${title} ${summary}`;
  let channel = defaultChannel || 'regional';
  let severity = 'normal';
  let score = 20;

  const isCasualty = CASUALTY_TITLE_RE.test(title) || CASUALTY_SUMMARY_RE.test(summary);
  const isDisaster = DISASTER_RE.test(title) || /地震|震源深度|山洪|泥石流|台风|特大暴雨|森林火灾|红色预警/.test(summary);
  const isLegal = LEGAL_RE.test(title) || /挂牌督办|警情通报|警方通报|纪律审查|监察调查|危害生产安全/.test(summary);
  const isMajor = MAJOR_RE.test(title);

  if (isCasualty) {
    channel = 'incident';
    severity = 'high';
    score = 115;
    if (/致\d+死|致\d+伤|遇难|身亡|死亡|失联|爆炸|爆燃|火灾|坍塌|矿难|挂牌督办|持刀伤人/.test(title)) {
      score += 20;
    }
  } else if (isDisaster) {
    channel = 'disaster';
    severity = /地震|山洪|泥石流|滑坡|森林火灾|山火|台风|特大暴雨|红色预警|受灾/.test(title) ? 'high' : 'medium';
    score = severity === 'high' ? 105 : 74;
  } else if (isLegal) {
    channel = 'legal';
    severity = /死刑|无期|挂牌督办|危害生产安全|原副部长|原常委|原书记|原省长|警情通报|警方通报|最高法|最高检/.test(title) ? 'medium' : 'normal';
    score = severity === 'medium' ? 72 : 46;
  } else if (isMajor) {
    channel = 'major';
    severity = 'medium';
    score = 66;
  } else {
    channel = province !== '全国' ? 'regional' : (defaultChannel === 'major' ? 'major' : 'regional');
    severity = 'normal';
    score = province !== '全国' ? 36 : 24;
  }

  // Provincial specificity boost for domestic focus
  if (province !== '全国') score += 8;

  // Freshness boost (within 12h / 24h)
  if (tsMs > 0) {
    const ageHours = (Date.now() - tsMs) / 3600000;
    if (ageHours >= -2 && ageHours <= 12) score += 14;
    else if (ageHours > 12 && ageHours <= 24) score += 8;
    else if (ageHours > 48) score -= 18;
  }

  // Slight balance nudge so high-value third-party frontline reports compete evenly with official media
  if (mediaType === 'thirdparty' && (isCasualty || isDisaster)) score += 4;

  return { channel, severity, priorityScore: score };
}

function isPureForeignOrNoise(title, summary, province, sourceName) {
  const text = `${title} ${summary}`;
  if (FOREIGN_SOURCE_RE.test(sourceName || '')) {
    return true;
  }
  if (ENT_NOISE_RE.test(title) && !CASUALTY_TITLE_RE.test(title) && !LEGAL_RE.test(title)) {
    return true;
  }
  if (FINANCE_OPED_RE.test(title) || (/新浪财经/.test(sourceName || '') && province === '全国' && !CASUALTY_TITLE_RE.test(title) && !DISASTER_RE.test(title))) {
    return true;
  }
  if (FOREIGN_NOISE_RE.test(title) && province === '全国') {
    return true;
  }
  return false;
}

function buildItem({ id, title, summary, sourceName, mediaType, rawTime, url, defaultChannel }) {
  const cleanTitle = cleanText(title, 92);
  const cleanSummary = cleanText(summary, 180);
  if (!cleanTitle || cleanTitle.length < 6 || !url || !/^https?:\/\//i.test(url)) return null;

  const province = detectProvince(cleanTitle, cleanSummary);
  if (isPureForeignOrNoise(cleanTitle, cleanSummary, province, sourceName)) return null;

  const tsMs = parseTimestampMs(rawTime);
  const resolvedMediaType = mediaType || (OFFICIAL_MEDIA_RE.test(sourceName) ? 'official' : 'thirdparty');
  const { channel, severity, priorityScore } = classifyAndScore(
    cleanTitle,
    cleanSummary,
    defaultChannel,
    tsMs,
    province,
    resolvedMediaType
  );

  return {
    id: id || hashId('cn', url + '|' + cleanTitle),
    channel,
    severity,
    province,
    mediaType: resolvedMediaType,
    priorityScore,
    title: cleanTitle,
    summary: cleanSummary && cleanSummary.length >= 10
      ? cleanSummary
      : `来自${sourceName}的国内实时报道，点击下方链接可查看完整正文与官方通报。`,
    source: sourceName,
    time: formatChinaTime(rawTime),
    url,
    bookmarked: false,
    isLive: true
  };
}

function parseCctvJsonp(rawText, source) {
  const stripped = rawText.trim().replace(/^[a-zA-Z0-9_$]+\s*\(/, '').replace(/\)\s*;?\s*$/, '');
  const parsed = JSON.parse(stripped);
  const list = (parsed && parsed.data && Array.isArray(parsed.data.list)) ? parsed.data.list : [];
  const results = [];
  for (const it of list.slice(0, 25)) {
    const built = buildItem({
      id: it.id ? ('cn_cctv_' + it.id) : '',
      title: it.title,
      summary: it.brief || it.keywords,
      sourceName: source.name,
      mediaType: 'official',
      rawTime: it.focus_date,
      url: it.url,
      defaultChannel: source.defaultChannel
    });
    if (built) results.push(built);
  }
  return results;
}

function parseRssItems(xml, source) {
  const results = [];
  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  for (const block of itemMatches.slice(0, 25)) {
    const title = extractTag(block, 'title');
    const link = cleanText(extractTag(block, 'link'), 500);
    const desc = extractTag(block, 'description') || extractTag(block, 'content:encoded');
    const pubDate = extractTag(block, 'pubDate') || extractTag(block, 'dc:date');
    const built = buildItem({
      title,
      summary: desc,
      sourceName: source.name,
      mediaType: source.mediaType,
      rawTime: pubDate,
      url: link,
      defaultChannel: source.defaultChannel
    });
    if (built) results.push(built);
  }
  return results;
}

function parseThePaperItems(rawJson, source) {
  const parsed = JSON.parse(rawJson);
  const hotList = (parsed && parsed.data && Array.isArray(parsed.data.hotNews)) ? parsed.data.hotNews : [];
  const results = [];
  for (const h of hotList.slice(0, 25)) {
    const contId = h && h.contId ? String(h.contId).trim() : '';
    if (!contId) continue;
    const nodeName = cleanText(h && h.nodeInfo && h.nodeInfo.name, 20);
    const nodeDesc = cleanText(h && h.nodeInfo && (h.nodeInfo.desc || h.nodeInfo.summarize), 140);
    const url = `https://www.thepaper.cn/newsDetail_forward_${encodeURIComponent(contId)}`;
    const built = buildItem({
      id: 'cn_tp_' + contId,
      title: h.name,
      summary: nodeDesc ? `【澎湃 · ${nodeName || '现场'}】${nodeDesc}` : `来自澎湃新闻热门报道，点击下方链接阅读完整调查与通报。`,
      sourceName: nodeName ? `澎湃新闻 · ${nodeName}` : '澎湃新闻',
      mediaType: 'thirdparty',
      rawTime: h.pubTime,
      url,
      defaultChannel: source.defaultChannel
    });
    if (built) results.push(built);
  }
  return results;
}

function parseSinaRollItems(rawJson, source) {
  const parsed = JSON.parse(rawJson);
  const list = (parsed && parsed.result && Array.isArray(parsed.result.data)) ? parsed.result.data : [];
  const results = [];
  for (const it of list) {
    const media = cleanText(it.media_name || '新浪新闻', 24);
    const mediaType = OFFICIAL_MEDIA_RE.test(media) ? 'official' : 'thirdparty';
    const built = buildItem({
      id: it.docid ? ('cn_sina_' + String(it.docid).replace(/[^a-zA-Z0-9_-]/g, '')) : '',
      title: it.title,
      summary: it.intro || it.summary,
      sourceName: media || source.name,
      mediaType,
      rawTime: it.ctime ? Number(it.ctime) : 0,
      url: it.url || it.wapurl,
      defaultChannel: source.defaultChannel
    });
    if (built) results.push(built);
  }
  return results;
}

function parseToutiaoItems(rawJson, source) {
  const parsed = JSON.parse(rawJson);
  const list = (parsed && Array.isArray(parsed.data)) ? parsed.data : [];
  const results = [];
  for (const it of list.slice(0, 35)) {
    const title = cleanText(it.Title, 90);
    const url = String(it.Url || '').split('?')[0]; // clean tracking params
    if (!title || !url) continue;
    const prov = detectProvince(title, '');
    const isHighRelevance = CASUALTY_TITLE_RE.test(title) || DISASTER_RE.test(title) || LEGAL_RE.test(title) || (prov !== '全国' && !ENT_NOISE_RE.test(title));
    if (!isHighRelevance) continue;
    const built = buildItem({
      id: it.ClusterIdStr ? ('cn_tt_' + it.ClusterIdStr) : '',
      title,
      summary: `今日头条实时热点事件（${prov === '全国' ? '国内关注' : prov + '关注'}），点击下方链接查看权威媒体聚合追踪。`,
      sourceName: '今日头条热点',
      mediaType: 'thirdparty',
      rawTime: Date.now(),
      url,
      defaultChannel: source.defaultChannel
    });
    if (built) results.push(built);
  }
  return results;
}

async function fetchSource(source) {
  try {
    const text = await fetchTextWithTimeout(source.url, 7000);
    let items = [];
    if (source.type === 'cctv') items = parseCctvJsonp(text, source);
    else if (source.type === 'thepaper') items = parseThePaperItems(text, source);
    else if (source.type === 'sina') items = parseSinaRollItems(text, source);
    else if (source.type === 'toutiao') items = parseToutiaoItems(text, source);
    else items = parseRssItems(text, source);
    return { source: source.name, mediaType: source.mediaType, ok: items.length > 0, items };
  } catch (err) {
    return { source: source.name, mediaType: source.mediaType, ok: false, items: [], error: err && err.message };
  }
}

function toBigrams(title) {
  const norm = String(title || '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
  const set = new Set();
  for (let i = 0; i < norm.length - 1; i++) {
    set.add(norm.slice(i, i + 2));
  }
  return set;
}

function isNearDuplicate(a, b) {
  const sa = a._bigrams;
  const sb = b._bigrams;
  if (!sa.size || !sb.size) return false;
  let overlap = 0;
  for (const bg of sa) {
    if (sb.has(bg)) overlap++;
  }
  const minSize = Math.min(sa.size, sb.size);
  if (minSize > 0 && (overlap / minSize) >= 0.48) return true;
  // Same province + same incident/disaster event with shared location/event bigrams
  if (a.province !== '全国' && a.province === b.province && a.channel === b.channel && a.severity === 'high' && minSize > 0 && (overlap / minSize) >= 0.25) {
    return true;
  }
  return false;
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

  // Collect and sort all candidates by priorityScore DESC first, then deduplicate near-duplicates
  const seenUrls = new Set();
  const rawPool = [];
  for (let i = 0; i < DOMESTIC_SOURCES.length; i++) {
    const src = DOMESTIC_SOURCES[i];
    const items = fetched[i].items || [];
    for (const item of items) {
      if (seenUrls.has(item.url)) continue;
      seenUrls.add(item.url);
      item._srcBucket = src.name;
      item._maxTake = src.maxTake;
      item._bigrams = toBigrams(item.title);
      rawPool.push(item);
    }
  }

  rawPool.sort((a, b) => b.priorityScore - a.priorityScore);

  const allCandidates = [];
  for (const item of rawPool) {
    if (allCandidates.some((kept) => isNearDuplicate(item, kept))) continue;
    allCandidates.push(item);
  }

  const selected = [];
  const overflow = [];
  const bucketCounts = {};
  let officialCount = 0;
  let thirdPartyCount = 0;

  // Pass 1: Prioritize all high-severity incidents & disasters unconditionally (up to TARGET_COUNT)
  for (const item of allCandidates) {
    if (selected.length >= TARGET_COUNT) break;
    if (item.severity === 'high') {
      const bCount = bucketCounts[item._srcBucket] || 0;
      if (bCount < item._maxTake + 2) {
        selected.push(item);
        bucketCounts[item._srcBucket] = bCount + 1;
        if (item.mediaType === 'official') officialCount++;
        else thirdPartyCount++;
        continue;
      }
    }
    overflow.push(item);
  }

  // Pass 2: Fill remaining slots up to 20 with balanced official + third-party major/legal/regional events
  for (const item of overflow) {
    if (selected.length >= TARGET_COUNT) break;
    const bCount = bucketCounts[item._srcBucket] || 0;
    if (bCount >= item._maxTake) continue;
    // Keep official vs third-party balanced (cap either side at 13 during pass 2 if other side still has items)
    if (item.mediaType === 'official' && officialCount >= 13 && thirdPartyCount < 6) continue;
    if (item.mediaType === 'thirdparty' && thirdPartyCount >= 13 && officialCount < 6) continue;
    selected.push(item);
    bucketCounts[item._srcBucket] = bCount + 1;
    if (item.mediaType === 'official') officialCount++;
    else thirdPartyCount++;
  }

  // Pass 3: Top up to exactly 20 if still short
  if (selected.length < TARGET_COUNT) {
    const pickedIds = new Set(selected.map((x) => x.id));
    for (const item of allCandidates) {
      if (selected.length >= TARGET_COUNT) break;
      if (pickedIds.has(item.id)) continue;
      selected.push(item);
      pickedIds.add(item.id);
    }
  }

  // Final clean output sorted by severity tier -> priorityScore DESC
  const sevRank = { high: 3, medium: 2, normal: 1 };
  const finalItems = selected
    .slice(0, TARGET_COUNT)
    .sort((a, b) => (sevRank[b.severity] - sevRank[a.severity]) || (b.priorityScore - a.priorityScore))
    .map(({ _srcBucket, _maxTake, _bigrams, priorityScore, ...clean }) => clean);

  const activeSources = fetched.filter((f) => f.ok).map((f) => f.source);
  const ok = finalItems.length > 0;

  const response = new Response(JSON.stringify({
    ok,
    count: finalItems.length,
    updatedAt: Date.now(),
    sources: activeSources,
    stats: {
      highCount: finalItems.filter((x) => x.severity === 'high').length,
      officialCount: finalItems.filter((x) => x.mediaType === 'official').length,
      thirdPartyCount: finalItems.filter((x) => x.mediaType === 'thirdparty').length
    },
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
