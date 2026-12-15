'use strict';
const crypto = require('node:crypto');
const { failure } = require('./errors');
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

function fields(type, data, env, now = Date.now()) {
  const params = { type, client_id: env.PDD_CLIENT_ID.trim(),
    timestamp: String(Math.floor(now / 1000)), data_type: 'JSON', ...data };
  params.sign = sign(params, env.PDD_CLIENT_SECRET.trim());
  return params;
}

function configuredPid(env) {
  // Mobile copy/paste may turn the separator into a space or full-width underscore.
  return (env.PDD_PID || '').trim().replace(/^(\d{1,24})(?:[ \t]*[_＿][ \t]*|[ \t]+)(\d{1,24})$/, '$1_$2');
}

function requestFields(q, env, now, identity) {
  const pid = configuredPid(env);
  return fields(METHOD, {keyword: q, page: '1', page_size: '50',
    ...(identity || (pid ? {pid} : {}))}, env, now);
}

function fen(value) {
  return ['string', 'number'].includes(typeof value) && /^\d{1,9}$/.test(String(value)) ? Number(value) : 0;
}
function clean(text, max) {
  return typeof text === 'string' ? text.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}
function normalize(payload) {
  if (payload?.error_response) return failure(payload.error_response, METHOD);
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

const PID_QUERY = 'pdd.ddk.goods.pid.query';
const CHECK = 'pdd.ddk.member.authority.query';
const LINK = 'pdd.ddk.rp.prom.url.generate';
const validPid = pid => typeof pid === 'string' && /^\d{1,24}_\d{1,24}$/.test(pid);

function gateway(request) {
  // Share a single deadline across discovery and the one optional retry.
  const signal = AbortSignal.timeout(8300);
  return async params => {
    const res = await request(GATEWAY, {
      method: 'POST', redirect: 'error', signal,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Accept: 'application/json' },
      body: new URLSearchParams(params).toString()
    });
    const chunks = [];
    let size = 0;
    for await (const chunk of res.body || []) {
      if ((size += chunk.length) > 2097152) throw new Error('size');
      chunks.push(chunk);
    }
    let payload;
    try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { if (res.ok) throw new Error('json'); }
    if (payload?.error_response) return {error: failure(payload.error_response, params.type),
      business: String(payload.error_response.error_code) === '50001'};
    if (!res.ok) return {error: {ok: false, message: '拼多多网关返回 HTTP ' + res.status}};
    return {payload};
  };
}

async function resolvePid(env, call) {
  const configured = configuredPid(env);
  if (configured) return {pid: configured};
  const result = await call(fields(PID_QUERY, {status:'0', page:'1', page_size:'10'}, env));
  if (result.error) return {error: {...result.error, message: '当前部署未指定 PDD_PID，自动查询失败。' + result.error.message}};
  const data = result.payload?.p_id_query_response;
  const list = data?.p_id_list ?? (String(data?.total_count) === '0' ? [] : null);
  if (!Array.isArray(list)) return {error: {ok:false, message:'平台未返回有效的推广位列表，请核对推广位查询权限'}};
  if (list.length > 1 || Number(data.total_count) > 1)
    return {error: {ok:false, issue:'multiple', message:'有多个推广位，请在 Vercel 设置 PDD_PID 并重新部署'}};
  if (!list.length || (list[0]?.status != null && String(list[0].status) !== '0'))
    return {error: {ok:false, issue:'missing', message:'未查到可用推广位，请在多多进宝的推广位管理中检查或新建推广位'}};
  const pid = list[0]?.p_id;
  return validPid(pid) ? {pid} : {error: {ok:false, message:'平台返回的推广位格式异常，请核对 PDD_PID'}};
}

// This deployment has one owner. The same opaque uid is used in all three
// operations and remains stable if the owner rotates the phone access code.
function identity(env, pid) {
  const uid = crypto.createHash('sha256').update('bijia-owner:' + env.PDD_CLIENT_ID.trim()).digest('hex').slice(0,24);
  return {pid, custom_parameters: JSON.stringify({uid})};
}

function linkFrom(data) {
  const entry = data?.rp_promotion_url_generate_response?.url_list?.[0];
  for (const value of [entry?.mobile_url, entry?.url, entry?.mobile_short_url, entry?.short_url]) {
    if (typeof value !== 'string' || value.length > 4096) continue;
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' && !url.port && !url.username && !url.password &&
          ['mobile.yangkeduo.com','mobile.pinduoduo.com','p.pinduoduo.com','pdd.cn',
           'p.pdd.cn','jinbao.pinduoduo.com'].includes(url.hostname)) return url.href;
    } catch { /* try the next official URL */ }
  }
}

async function setup(action, env, call) {
  const {pid, error} = await resolvePid(env, call);
  if (error) return error;
  const who = identity(env, pid);
  const check = await call(fields(CHECK, who, env));
  if (check.error) return check.error;
  const bind = String(check.payload?.authority_query_response?.bind);
  if (bind === '1') return {ok:true, state:'bound', message:'推广位已备案，请返回比价簿点「验证并保存」测试取价'};
  if (bind !== '0') return {ok:false, message:'未能确认推广位备案状态，请在多多进宝核实'};
  if (action === 'check') return {ok:true, state:'unbound', message:'找到了推广位。当前比价用户尚未在这个推广位备案'};
  const link = await call(fields(LINK, {channel_type:'10', p_id_list: JSON.stringify([pid]),
    custom_parameters: who.custom_parameters, generate_short_url:'true'}, env));
  if (link.error) return link.error;
  const url = linkFrom(link.payload);
  if (!url) return {ok:false, message:'未取得可用的拼多多官方 HTTPS 备案链接'};
  return {ok:true, state:'link', url, message:'请在拼多多核对授权内容。完成后回来重新检测'};
}

function append(first, next) {
  // The Android client rejects messages longer than 155 UTF-16 units.
  const message = first.message + '。' + next.message;
  if (message.length <= 155) return {...next, message};
  const codes = first.message.match(/（[^（）]+）$/)?.[0] || '';
  return {...next, message: '商品查询失败' + codes + '。' + next.message};
}

async function run(q, env, request, action) {
  if (!env.PDD_CLIENT_ID?.trim() || !env.PDD_CLIENT_SECRET?.trim())
    return {ok:false, message:'服务端未配置 PDD_CLIENT_ID 或 PDD_CLIENT_SECRET'};
  if (configuredPid(env) && !validPid(configuredPid(env)))
    return {ok:false, message:'服务端 PDD_PID 格式不正确，请填写数字_数字格式的推广位 ID'};
  const call = gateway(request);
  let first;
  try {
    if (action) return await setup(action, env, call);
    const original = await call(requestFields(q, env));
    if (!original.error) return normalize(original.payload);
    first = original.error;
    // Do not change successful searches, or retry access, risk or quota failures.
    // A generic 50001 alone is not evidence that a PID is required.
    const needsPid = ['pid','binding'].includes(first.issue);
    const canCheck = original.business && ['unknown','params'].includes(first.issue);
    if (!needsPid && !canCheck) return first;
    const {pid, error} = await resolvePid(env, call);
    if (error) return append(first, error);
    const retry = await call(requestFields(q, env, Date.now(), identity(env, pid)));
    if (!retry.error) return normalize(retry.payload);
    if (retry.error.issue === 'unknown') return append(retry.error,
      {ok:false, message:'已带推广位重试，仍未取价。可在查价网页点「检测推广位」核实备案'});
    return retry.error;
  } catch (e) {
    const message = e?.name === 'TimeoutError' ? '拼多多网关响应超时' :
      e?.message === 'size' ? '平台响应过大，请缩小查询范围' : '服务端未能取得有效的拼多多响应';
    return first ? append(first, {ok:false, message}) : {ok:false, message};
  }
}

async function search(q, env = process.env, request = globalThis.fetch) {
  if (!validQuery(q)) return {ok:false, message:'请填写商品名或拼多多商品链接'};
  return run(q, env, request);
}

async function checkPromotion(action, env = process.env, request = globalThis.fetch) {
  if (action !== 'check' && action !== 'link') return {ok:false, message:'不支持该操作'};
  return run(null, env, request, action);
}

module.exports = { sign, validQuery, requestFields, normalize, search, checkPromotion };
