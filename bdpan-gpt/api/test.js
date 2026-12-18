// 手机浏览器可用的自检接口：/api/test?key=你的BRIDGE_API_KEY&dir=/
const { listDir } = require('../lib/bdpan');

module.exports = async function handler(req, res) {
  const expect = process.env.BRIDGE_API_KEY;
  const key = (req.query.key || '').toString();

  if (!expect) {
    res.status(500).json({ ok: false, error: '缺少环境变量 BRIDGE_API_KEY' });
    return;
  }
  if (key !== expect) {
    res.status(401).json({
      ok: false,
      error: '请在地址后面加上 &key=你的BRIDGE_API_KEY 后再打开',
    });
    return;
  }

  const dir = (req.query.dir || '/').toString();
  try {
    const items = await listDir(dir);
    res.status(200).json({
      ok: true,
      dir,
      count: items.length,
      items: items.slice(0, 50).map((it) => ({
        name: it.name,
        path: it.path,
        type: it.isDir ? 'dir' : 'file',
        size: it.size,
      })),
    });
  } catch (e) {
    res.status(502).json({ ok: false, error: String(e.message || e) });
  }
};
