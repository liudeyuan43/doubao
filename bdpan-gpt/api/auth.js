module.exports = function handler(req, res) {
  const apiKey = process.env.BDPAN_API_KEY;
  if (!apiKey) {
    res.status(500).send('缺少环境变量 BDPAN_API_KEY');
    return;
  }

  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const redirect = 'https://' + host + '/api/callback';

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
