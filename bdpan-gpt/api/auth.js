module.exports = function handler(req, res) {
  const apiKey = process.env.BDPAN_API_KEY;
  if (!apiKey) {
    res.status(500).send('缺少环境变量 BDPAN_API_KEY');
    return;
  }

  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const oob = (req.query.mode || '').toString() === 'oob';

  // oob 模式不需要在百度登记回调地址，授权后百度会直接显示授权码供手动复制
  const redirect = oob ? 'oob' : 'https://' + host + '/api/callback';

  const url =
    'https://openapi.baidu.com/oauth/2.0/authorize' +
    '?response_type=code' +
    '&client_id=' + encodeURIComponent(apiKey) +
    '&redirect_uri=' + encodeURIComponent(redirect) +
    '&scope=basic,netdisk' +
    '&display=page';

  res.writeHead(302, { Location: url });
  res.end();
};
