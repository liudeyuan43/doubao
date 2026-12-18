// 免回调换 token：把百度授权页显示的授权码填进来
// 用法：/api/token?code=授权码
module.exports = async function handler(req, res) {
  const code = (req.query.code || '').toString().trim();

  if (!code) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.status(400).send(
      '<html><body style="font-family:system-ui;padding:24px;line-height:1.8">' +
        '<h3>缺少 code 参数</h3>' +
        '<p>先打开 <b>/api/auth?mode=oob</b> 授权，百度页面上会显示一串「授权码」，复制后粘到地址后面：</p>' +
        '<p style="word-break:break-all">/api/token?code=这里放授权码</p>' +
        '</body></html>'
    );
    return;
  }

  const apiKey = process.env.BDPAN_API_KEY;
  const secret = process.env.BDPAN_SECRET_KEY;
  if (!apiKey || !secret) {
    res.status(500).send('缺少环境变量 BDPAN_API_KEY / BDPAN_SECRET_KEY');
    return;
  }

  const url =
    'https://openapi.baidu.com/oauth/2.0/token' +
    '?grant_type=authorization_code' +
    '&code=' + encodeURIComponent(code) +
    '&client_id=' + encodeURIComponent(apiKey) +
    '&client_secret=' + encodeURIComponent(secret) +
    '&redirect_uri=oob';

  const r = await fetch(url, { method: 'POST' });
  const j = await r.json();

  if (!j.refresh_token) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.status(500).send(
      '<html><body style="font-family:system-ui;padding:24px;line-height:1.8">' +
        '<h3>换取失败</h3><pre style="white-space:pre-wrap">' +
        JSON.stringify(j, null, 2) +
        '</pre><p>授权码有效期很短，重新打开 /api/auth?mode=oob 再授权一次即可。</p></body></html>'
    );
    return;
  }

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.status(200).send(
    '<html><body style="font-family:system-ui;padding:24px;line-height:1.8">' +
      '<h2>授权成功</h2>' +
      '<p>把下面这一整行复制，粘贴到 Vercel 的 <b>BDPAN_REFRESH_TOKEN</b> 环境变量里，然后重新部署一次。</p>' +
      '<textarea style="width:100%;height:120px;font-size:14px">' +
      j.refresh_token +
      '</textarea></body></html>'
  );
};
