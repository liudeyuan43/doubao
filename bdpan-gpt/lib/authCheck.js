function checkKey(req, res) {
  const expect = process.env.BRIDGE_API_KEY;
  const got = req.headers['x-api-key'];
  if (!expect) {
    res.status(500).json({ error: '缺少环境变量 BRIDGE_API_KEY' });
    return false;
  }
  if (got !== expect) {
    res.status(401).json({ error: 'X-API-KEY 不正确' });
    return false;
  }
  return true;
}

module.exports = { checkKey };
