const { findFile, getDlink, downloadFile } = require('../lib/bdpan');
const { extractText } = require('../lib/extract');
const { checkKey } = require('../lib/authCheck');

const MAX_CHARS = 40000;
const MAX_BYTES = 25 * 1024 * 1024;

module.exports = async function handler(req, res) {
  if (!checkKey(req, res)) return;

  const path = (req.query.path || '').toString();
  if (!path) {
    res.status(400).json({ error: '缺少参数 path，例如 /资料/金刚经.pdf' });
    return;
  }

  try {
    const file = await findFile(path);
    if (file.size > MAX_BYTES) {
      res.status(413).json({
        error: '文件太大（' + Math.round(file.size / 1024 / 1024) + 'MB），目前只处理 25MB 以内的文档',
        name: file.name,
        size: file.size,
      });
      return;
    }

    const dlink = await getDlink(file.fsId);
    const buf = await downloadFile(dlink);
    const text = await extractText(buf, file.name);
    const body = text.replace(/\r/g, '').trim();
    const truncated = body.length > MAX_CHARS;

    res.status(200).json({
      name: file.name,
      path: file.path,
      size: file.size,
      chars: body.length,
      truncated,
      text: truncated ? body.slice(0, MAX_CHARS) : body,
    });
  } catch (e) {
    res.status(502).json({ error: String(e.message || e) });
  }
};
