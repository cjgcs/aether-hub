/* ==========================================================================
   AETHER HUB // Cloudflare Pages Function: Real-Time Fiat & Crypto CNY Rates
   Route: GET /api/rates (Zero API Key, Multi-Source Resilient, 30s Edge Cache)
   ========================================================================== */

const FIAT_CODES = ['USD', 'HKD', 'EUR', 'GBP', 'JPY', 'KRW', 'SGD', 'AUD', 'CAD', 'CHF'];

const CRYPTO_MAP = [
  { code: 'BTC',  cgId: 'bitcoin',     binance: 'BTCUSDT',  cb: 'BTC-USD' },
  { code: 'USDT', cgId: 'tether',      binance: null,       cb: 'USDT-USD' },
  { code: 'ETH',  cgId: 'ethereum',    binance: 'ETHUSDT',  cb: 'ETH-USD' },
  { code: 'SOL',  cgId: 'solana',      binance: 'SOLUSDT',  cb: 'SOL-USD' },
  { code: 'BNB',  cgId: 'binancecoin', binance: 'BNBUSDT',  cb: null },
  { code: 'XRP',  cgId: 'ripple',      binance: 'XRPUSDT',  cb: 'XRP-USD' },
  { code: 'DOGE', cgId: 'dogecoin',    binance: 'DOGEUSDT', cb: 'DOGE-USD' }
];

async function fetchJsonWithTimeout(url, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'AetherHub-Rates/1.0'
      }
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFiatRates() {
  // Primary: ExchangeRate-API Open Access (free, keyless, reliable CNY base)
  try {
    const data = await fetchJsonWithTimeout('https://open.er-api.com/v6/latest/CNY');
    if (data && data.rates && data.rates.USD) {
      const fiat = {};
      for (const code of FIAT_CODES) {
        const perCny = Number(data.rates[code]);
        if (perCny > 0) fiat[code] = 1 / perCny; // 1 unit of foreign currency in CNY
      }
      if (Object.keys(fiat).length >= 5) {
        return { source: 'open.er-api', fiat };
      }
    }
  } catch (e) {}

  // Fallback: Frankfurter (ECB data, free, keyless)
  try {
    const data = await fetchJsonWithTimeout('https://api.frankfurter.app/latest?from=CNY');
    if (data && data.rates && data.rates.USD) {
      const fiat = {};
      for (const code of FIAT_CODES) {
        const perCny = Number(data.rates[code]);
        if (perCny > 0) fiat[code] = 1 / perCny;
      }
      if (Object.keys(fiat).length >= 5) {
        return { source: 'frankfurter', fiat };
      }
    }
  } catch (e) {}

  return { source: 'none', fiat: null };
}

async function fetchCryptoRates(usdToCny) {
  const fx = Number(usdToCny) > 0 ? Number(usdToCny) : 7.25;

  // Primary: CoinGecko simple price (CNY + USD + 24h change)
  try {
    const ids = CRYPTO_MAP.map((c) => c.cgId).join(',');
    const url = 'https://api.coingecko.com/api/v3/simple/price?ids=' + ids + '&vs_currencies=cny,usd&include_24hr_change=true';
    const data = await fetchJsonWithTimeout(url);
    if (data && data.bitcoin && data.bitcoin.cny) {
      const crypto = {};
      for (const item of CRYPTO_MAP) {
        const entry = data[item.cgId];
        if (!entry) continue;
        const usd = Number(entry.usd) || 0;
        const cny = Number(entry.cny) || (usd * fx);
        const change24h = typeof entry.cny_24h_change === 'number'
          ? entry.cny_24h_change
          : (typeof entry.usd_24h_change === 'number' ? entry.usd_24h_change : 0);
        crypto[item.code] = { cny, usd, change24h };
      }
      if (crypto.BTC) {
        return { source: 'coingecko', crypto };
      }
    }
  } catch (e) {}

  // Fallback 1: Binance Public 24hr Ticker crossed with USD/CNY
  try {
    const symbols = CRYPTO_MAP.filter((c) => c.binance).map((c) => c.binance);
    const url = 'https://api.binance.com/api/v3/ticker/24hr?symbols=' + encodeURIComponent(JSON.stringify(symbols));
    const list = await fetchJsonWithTimeout(url);
    if (Array.isArray(list) && list.length > 0) {
      const bySym = {};
      list.forEach((row) => { bySym[row.symbol] = row; });
      const crypto = {
        USDT: { cny: fx, usd: 1.0, change24h: 0 }
      };
      for (const item of CRYPTO_MAP) {
        if (!item.binance || !bySym[item.binance]) continue;
        const row = bySym[item.binance];
        const usd = Number(row.lastPrice) || 0;
        const chg = Number(row.priceChangePercent) || 0;
        if (usd > 0) {
          crypto[item.code] = { cny: usd * fx, usd, change24h: chg };
        }
      }
      if (crypto.BTC) {
        return { source: 'binance', crypto };
      }
    }
  } catch (e) {}

  // Fallback 2: Coinbase Spot Prices crossed with USD/CNY
  try {
    const pairs = CRYPTO_MAP.filter((c) => c.cb);
    const settled = await Promise.all(pairs.map(async (item) => {
      try {
        const d = await fetchJsonWithTimeout('https://api.coinbase.com/v2/prices/' + item.cb + '/spot', 3500);
        const usd = Number(d && d.data && d.data.amount) || 0;
        return { code: item.code, usd };
      } catch (e) {
        return null;
      }
    }));
    const crypto = {};
    settled.forEach((row) => {
      if (row && row.usd > 0) {
        crypto[row.code] = { cny: row.usd * fx, usd: row.usd, change24h: 0 };
      }
    });
    if (crypto.BTC) {
      if (!crypto.USDT) crypto.USDT = { cny: fx, usd: 1.0, change24h: 0 };
      return { source: 'coinbase', crypto };
    }
  } catch (e) {}

  return { source: 'none', crypto: null };
}

export async function onRequestGet() {
  const fiatRes = await fetchFiatRates();
  const usdToCny = (fiatRes.fiat && fiatRes.fiat.USD) ? fiatRes.fiat.USD : 7.25;
  const cryptoRes = await fetchCryptoRates(usdToCny);

  const ok = Boolean(fiatRes.fiat || cryptoRes.crypto);
  return new Response(JSON.stringify({
    ok,
    updatedAt: Date.now(),
    sources: {
      fiat: fiatRes.source,
      crypto: cryptoRes.source
    },
    fiat: fiatRes.fiat,
    crypto: cryptoRes.crypto
  }), {
    status: ok ? 200 : 502,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': ok ? 'public, max-age=30, s-maxage=30' : 'no-store'
    }
  });
}
