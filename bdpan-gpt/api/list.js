const { listDir } = require('../lib/bdpan');
const { checkKey } = require('../lib/authCheck');

module.exports = async function handler(req, res) {
  if (!checkKey(req, res)) return;

  const dir = (req.query.dir || '/').toString();

  try {
    const items = await listDir(dir);
    const top = items.slice(0, 300).map((it) => ({
      name: it.name,
      path: it.path,
      type: it.isDir ? 'dir' : 'file',
      size: it.size,
      modified: it.modified,
    }));
    res.status(200).json({ dir, count: items.length, shown: top.length, items: top });
  } catch (e) {
    res.status(502).json({ error: String(e.message || e) });
  }
};
