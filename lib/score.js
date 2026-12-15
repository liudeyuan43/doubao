// 性价比评分：数据缺失的维度自动剔除并重新归一化
const SHOP = { '自营': 1.0, '旗舰店': 0.8, '普通店': 0.6 };
const W = { price: 40, rate: 20, shop: 15, sales: 15, after: 10 };

function salesFactor(n) {
  if (n == null) return null;
  if (n >= 20000) return 1;
  if (n >= 10000) return 0.85;
  if (n >= 5000) return 0.7;
  if (n >= 1000) return 0.5;
  return 0.3;
}
function median(arr) {
  if (!arr.length) return 0;
  const a = [...arr].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
function calcScore(item, med) {
  const parts = [];
  const price = item.couponPrice > 0 ? item.couponPrice : item.price;
  if (price > 0 && med > 0) {
    parts.push({ n: '价格', v: Math.min(1, med / price), w: W.price });
  }
  if (item.rate != null) parts.push({ n: '好评率', v: item.rate, w: W.rate });
  if (item.shopType && SHOP[item.shopType] != null) parts.push({ n: '店铺', v: SHOP[item.shopType], w: W.shop });
  const sf = salesFactor(item.sales);
  if (sf != null) parts.push({ n: '销量', v: sf, w: W.sales });
  if (item.afterSale && item.afterSale.length) {
    parts.push({ n: '售后', v: Math.min(1, item.afterSale.length / 3), w: W.after });
  }
  const totalW = parts.reduce((s, p) => s + p.w, 0) || 1;
  const raw = parts.reduce((s, p) => s + p.v * p.w, 0);
  const total = Math.round((raw / totalW) * 100);
  const level = total >= 80 ? { k: 'high', t: '高性价比' }
    : total >= 60 ? { k: 'mid', t: '性价比中等' }
    : { k: 'low', t: '性价比一般' };
  return {
    total, level,
    parts: parts.map(p => ({ n: p.n, pct: Math.round(p.v * 100), score: +(p.v * p.w).toFixed(1), max: p.w })),
    covered: parts.map(p => p.n)
  };
}
module.exports = { calcScore, median, salesFactor };
