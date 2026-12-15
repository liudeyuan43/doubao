const { search } = require('../lib/pdd');
const { calcScore, median } = require('../lib/score');

// 极简内存缓存：同实例短时间重复查询直接命中，省接口调用
const cache = new Map();
const TTL = 10 * 60 * 1000;

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const q = String((req.query && req.query.q) || '').trim();
  if (!q) return res.status(400).json({ ok: false, error: '缺少参数 q' });

  const hit = cache.get(q);
  if (hit && Date.now() - hit.t < TTL) {
    return res.status(200).json({ ...hit.data, cached: true });
  }

  try {
    const raw = await search(q, { pageSize: 20 });
    const items = raw.filter(i => i.couponPrice > 0 && i.title);
    const med = median(items.map(i => i.couponPrice));
    items.forEach(i => { i.sc = calcScore(i, med); });

    const minTotal = Math.min(...items.map(i => i.couponPrice + i.freight));
    items.forEach(i => { i.isLowest = (i.couponPrice + i.freight) === minTotal; });

    const data = {
      ok: true,
      keyword: q,
      count: items.length,
      medianPrice: med,
      snapshot: new Date().toISOString(),
      items
    };
    cache.set(q, { t: Date.now(), data });
    res.status(200).json(data);
  } catch (e) {
    if (e.code === 'NO_CREDENTIALS') {
      return res.status(503).json({ ok: false, error: e.message, hint: '请在 Vercel 环境变量中配置 PDD_CLIENT_ID / PDD_CLIENT_SECRET / PDD_PID' });
    }
    res.status(502).json({ ok: false, error: e.message, detail: e.detail || null });
  }
};
