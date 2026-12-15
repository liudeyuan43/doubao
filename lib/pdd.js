// 拼多多 多多客 API：签名与调用
const crypto = require('crypto');

const GATEWAY = 'https://gw-api.pinduoduo.com/api/router';

function sign(params, secret) {
  const keys = Object.keys(params).sort();
  let s = secret;
  for (const k of keys) s += k + params[k];
  s += secret;
  return crypto.createHash('md5').update(s, 'utf8').digest('hex').toUpperCase();
}

function fen(v) {
  const n = Number(v);
  return Number.isFinite(n) ? +(n / 100).toFixed(2) : null;
}

function parseSales(txt) {
  if (!txt) return null;
  const s = String(txt).replace(/\+/g, '');
  if (s.includes('万')) return Math.round(parseFloat(s) * 10000) || null;
  const n = parseInt(s.replace(/[^\d]/g, ''), 10);
  return Number.isFinite(n) ? n : null;
}

async function search(keyword, opts = {}) {
  const clientId = process.env.PDD_CLIENT_ID;
  const secret = process.env.PDD_CLIENT_SECRET;
  const pid = process.env.PDD_PID || '';
  if (!clientId || !secret) {
    const e = new Error('缺少 PDD_CLIENT_ID / PDD_CLIENT_SECRET 环境变量');
    e.code = 'NO_CREDENTIALS';
    throw e;
  }
  const params = {
    type: 'pdd.ddk.goods.search',
    client_id: clientId,
    timestamp: String(Math.floor(Date.now() / 1000)),
    data_type: 'JSON',
    keyword,
    page: String(opts.page || 1),
    page_size: String(opts.pageSize || 20),
    sort_type: String(opts.sortType || 0),
    with_coupon: 'true'
  };
  if (pid) params.pid = pid;
  params.sign = sign(params, secret);

  const body = new URLSearchParams(params).toString();
  const r = await fetch(GATEWAY, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  const j = await r.json();
  if (j.error_response) {
    const e = new Error(j.error_response.error_msg || '拼多多接口返回错误');
    e.detail = j.error_response;
    throw e;
  }
  const list = (j.goods_search_response && j.goods_search_response.goods_list) || [];
  return list.map(g => {
    const coupon = fen(g.coupon_discount) || 0;
    const group = fen(g.min_group_price);
    const normal = fen(g.min_normal_price);
    return {
      platform: '拼多多',
      cls: 'pdd',
      title: g.goods_name,
      image: g.goods_thumbnail_url,
      price: normal || group,
      couponPrice: coupon > 0 && group ? +(group - coupon).toFixed(2) : group,
      freight: 0,
      shopType: g.merchant_type === 1 ? '旗舰店' : '普通店',
      mallName: g.mall_name || '',
      rate: null,
      sales: parseSales(g.sales_tip),
      afterSale: ['7天无理由'],
      url: g.goods_sign ? `https://mobile.yangkeduo.com/goods.html?goods_id=${g.goods_id}` : `https://mobile.yangkeduo.com/goods.html?goods_id=${g.goods_id}`,
      goodsId: g.goods_id
    };
  });
}
module.exports = { search, sign, fen };
