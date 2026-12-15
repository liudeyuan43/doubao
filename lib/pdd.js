'use strict';
const crypto = require('node:crypto');
const GATEWAY = 'https://gw-api.pinduoduo.com/api/router';
const METHOD = 'pdd.ddk.goods.search';

function sign(params, secret) {
  // PDD signs sorted UTF-8 names and values before form encoding.
  const md = crypto.createHash('md5').update(secret, 'utf8');
  for (const key of Object.keys(params).sort()) {
    if (key !== 'sign') md.update(key + params[key], 'utf8');
  }
  return md.update(secret, 'utf8').digest('hex').toUpperCase();
}

function validQuery(q) {
  if (typeof q !== 'string' || !q.trim() || q.length > 2000 || /[\x00-\x1f\x7f]/.test(q)) return false;
  if (/^https:\/\//i.test(q)) {
    try {
      const u = new URL(q);
      return !u.username && !u.password && !u.port && !q.includes('\\') &&
        /(^|\.)(yangkeduo\.com|pinduoduo\.com|pdd\.cn)$/.test(u.hostname) &&
        !/\/(login|pay|order|cart|passport)/i.test(u.pathname);
    } catch { return false; }
  }
  return q.length <= 100 && !/https?:|www\.|@|\d{11}|验证码|收货地址|订单号/i.test(q);
}

function requestFields(q, env, now = Date.now()) {
  const params = {
    type: METHOD, client_id: env.PDD_CLIENT_ID.trim(),
    timestamp: String(Math.floor(now / 1000)), data_type: 'JSON',
    keyword: q, page: '1', page_size: '50'
  };
  const pid = (env.PDD_PID || '').trim();
  if (pid) params.pid = pid;
  params.sign = sign(params, env.PDD_CLIENT_SECRET.trim());
  return params;
}

function hint(e) {
  const msg = [e.error_msg, e.sub_msg, e.sub_code].filter(Boolean).join(' ');
  const code = /^-?\d{1,9}$/.test(String(e.error_code)) ? String(e.error_code) : '';
  const match = [
    [/timestamp|时间戳|请求时间/i, '请检查后台服务器时间'],
    [/signature|invalid sign|sign error|签名|secret/i, '签名未通过，请在服务端检查应用编号和密钥是否配套'],
    [/client[ _]id|appkey|应用不存在/i, '请核对服务端应用编号和开放平台应用状态'],
    [/pid|p_id|推广位/i, '请在服务端核对多多进宝推广位 PID'],
    [/授权|token|oauth/i, '平台要求授权，请检查多多客授权关系和接口类型'],
    [/权限|permission|forbidden|无权|无此接口/i, '请核对应用状态与 pdd.ddk.goods.search 查询权限'],
    [/限流|频繁|limit|流量|请求次数/i, '接口请求受限，稍后再试'],
    [/白名单|ip地址|ip address/i, '请核对开放平台的来源 IP 限制']
  ].find(([pattern]) => pattern.test(msg));
  // Never expose error details that could echo the signed request.
  return (match ? match[1] : '平台拒绝了本次查询，请核对开放平台调用记录') +
    (code ? '（平台错误码 ' + code + '）' : '');
}

function fen(value) {
  return ['string', 'number'].includes(typeof value) && /^\d{1,9}$/.test(String(value)) ? Number(value) : 0;
}
function clean(text, max) {
  return typeof text === 'string' ? text.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}
function normalize(payload) {
  if (payload?.error_response) return { ok: false, message: hint(payload.error_response) };
  const response = payload?.goods_search_response;
  const list = response?.goods_list ?? (String(response?.total_count) === '0' ? [] : null);
  if (!Array.isArray(list)) return { ok: false, message: '平台未返回有效的商品列表，请核对接口权限' };
  const seen = new Set(), items = [];
  for (const p of list.slice(0, 50)) {
    const title = clean(p?.goods_name, 155), shop = clean(p?.mall_name, 60);
    const group = fen(p?.min_group_price), single = fen(p?.min_normal_price);
    const key = JSON.stringify([title, shop, group]);
    if (!title || !group || seen.has(key)) continue;
    seen.add(key);
    // Integer fen. No assumptions about shipping, coupon eligibility or SKU.
    items.push({ title, shop, group, ...(single ? { single } : {}) });
  }
  items.sort((a, b) => a.group - b.group);
  return { ok: true, count: list.length, items };
}
async function search(q, env = process.env, request = globalThis.fetch) {
  if (!validQuery(q)) return { ok: false, message: '请填写商品名或拼多多商品链接' };
  if (!env.PDD_CLIENT_ID?.trim() || !env.PDD_CLIENT_SECRET?.trim())
    return { ok: false, message: '服务端未配置 PDD_CLIENT_ID 或 PDD_CLIENT_SECRET' };
  if (env.PDD_PID?.trim() && !/^\d{1,24}_\d{1,24}$/.test(env.PDD_PID.trim()))
    return { ok: false, message: '服务端 PDD_PID 格式不正确，可先留空' };
  try {
    const res = await request(GATEWAY, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(7200),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Accept: 'application/json' },
      body: new URLSearchParams(requestFields(q, env)).toString()
    });
    if (!res.ok) return { ok: false, message: '拼多多网关返回 HTTP ' + res.status };
    const chunks = [];
    let size = 0;
    for await (const chunk of res.body) {
      if ((size += chunk.length) > 2097152) return { ok: false, message: '平台响应过大，请缩小查询范围' };
      chunks.push(chunk);
    }
    return normalize(JSON.parse(Buffer.concat(chunks).toString('utf8')));
  } catch (e) {
    return { ok: false, message: e?.name === 'TimeoutError' ? '拼多多网关响应超时' : '服务端未能取得有效的拼多多响应' };
  }
}
module.exports = { sign, validQuery, requestFields, normalize, search };
