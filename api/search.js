'use strict';
const { timingSafeEqual, createHash } = require('node:crypto');
const { search, validQuery, checkPromotion } = require('../lib/pdd');
const windows = [];
// Single-user quota guard, scoped to this serverless instance.
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Bijia-Revision', 'ddk-pid-2');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  function error(status, message) { return res.status(status).json({ ok: false, message }); }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return error(405, '请通过查价页面或应用发起请求');
  }
  const code = (process.env.BIJIA_TOKEN || '').trim();
  if (!/^bj_[A-Za-z0-9_-]{24,96}$/.test(code) || code === process.env.PDD_CLIENT_SECRET)
    return error(503, '请在服务端配置独立的 BIJIA_TOKEN 比价访问码');
  const supplied = Buffer.from(req.headers.authorization || '');
  const expected = Buffer.from('Bearer ' + code);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected))
    return error(401, '比价访问码不正确，请检查后重试');
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || ''))
    return error(415, '只接收 JSON 格式');
  if (Number(req.headers['content-length']) > 8192) return error(413, '请求内容过长');
  let q, action;
  try { action = req.body?.action; q = typeof req.body?.q === 'string' ? req.body.q.trim() : ''; }
  catch { return error(400, '请求格式不正确'); }
  if (action !== undefined && !['check','link'].includes(action)) return error(400, '不支持该操作');
  if (!action && !validQuery(q)) return error(400, '请填写商品名或拼多多商品链接');
  const now = Date.now();
  while (windows.length && windows[0] <= now - 60000) windows.shift();
  if (windows.length >= 40) return error(429, '查价次数过多，请稍后再试');
  windows.push(now);
  const result = action ? await checkPromotion(action) : await search(q);
  if (action || result.issue === 'client' || result.issue === 'account')
    result.pidConfigured = Boolean(process.env.PDD_PID?.trim());
  // An authenticated owner can compare the ID locally without uploading
  // their paste or receiving any part of the server's ID or secret.
  if (result.issue === 'client' || result.issue === 'account') {
    result.clientCheck = createHash('sha256').update('bijia-check:' + process.env.PDD_CLIENT_ID.trim()).digest('hex');
  }
  return res.status(result.ok ? 200 : 502).json(result);
};
