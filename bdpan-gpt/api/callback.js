module.exports = async function handler(req, res) {
  const code = req.query.code;
  if (!code) {
    res.status(400).send('没有拿到 code，请从 /api/auth 重新开始授权');
    return;
  }

  const apiKey = process.env.BDPAN_API_KEY;
  const secret = process.env.BDPAN_SECRET_KEY;
  if (!apiKey || !secret) {
    res.status(500).send('缺少环境变量 BDPAN_API_KEY / BDPAN_SECRET_KEY');
    return;
  }

  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const redirect = 'https://' + host + '/api/callback';

  const url =
    'https://openapi.baidu.com/oauth/2.0/token' +
    '?grant_type=authorization_code' +
    '&code=' + encodeURIComponent(code) +
    '&client_id=' + encodeURIComponent(apiKey) +
    '&client_secret=' + encodeURIComponent(secret) +
    '&redirect_uri=' + encodeURIComponent(redirect);

  const r = await fetch(url, { method: 'POST' });
  const j = await r.json();

  if (!j.refresh_token) {
    res.status(500).send('换取 token 失败：' + JSON.stringify(j));
    return;
  }

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.status(200).send(
    '<html><body style="font-family:system-ui;padding:32px;line-height:1.7">' +
      '<h2>授权成功</h2>' +
      '<p>把下面这一整行复制走，粘贴到 Vercel 的 <b>BDPAN_REFRESH_TOKEN</b> 环境变量里，然后重新部署一次即可。</p>' +
      '<textarea style="width:100%;height:120px;font-size:14px">' +
      j.refresh_token +
      '</textarea>' +
      '<p style="color:#888">这串等于你网盘的钥匙，别发给任何人。</p>' +
      '</body></html>'
  );
};
