const OAUTH = 'https://openapi.baidu.com/oauth/2.0';
const PAN = 'https://pan.baidu.com/rest/2.0';

let cache = { token: '', exp: 0 };

function env(name) {
  const v = process.env[name];
  if (!v) throw new Error('缺少环境变量 ' + name);
  return v;
}

const UA = 'pan.baidu.com';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// 优先用环境变量里手填的 access_token（30 天有效），避免频繁刷新触发百度风控
async function refreshAccessToken() {
  if (cache.token && Date.now() < cache.exp) return cache.token;

  const fixed = process.env.BDPAN_ACCESS_TOKEN;
  if (fixed && fixed.trim()) {
    cache = { token: fixed.trim(), exp: Date.now() + 30 * 60 * 1000 };
    return cache.token;
  }

  const rt = env('BDPAN_REFRESH_TOKEN');
  const url =
    OAUTH +
    '/token?grant_type=refresh_token' +
    '&refresh_token=' + encodeURIComponent(rt) +
    '&client_id=' + encodeURIComponent(env('BDPAN_API_KEY')) +
    '&client_secret=' + encodeURIComponent(env('BDPAN_SECRET_KEY'));

  let last = null;
  for (let i = 0; i < 3; i += 1) {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'User-Agent': UA, Referer: 'https://pan.baidu.com/' },
    });
    const j = await r.json();
    if (j.access_token) {
      if (j.refresh_token && j.refresh_token !== rt) process.env.BDPAN_REFRESH_TOKEN = j.refresh_token;
      cache = {
        token: j.access_token,
        exp: Date.now() + ((j.expires_in || 3600) - 120) * 1000,
      };
      return cache.token;
    }
    last = j;
    if (!/security policy|try again later/i.test(JSON.stringify(j))) break;
    await sleep(2000 * (i + 1));
  }
  throw new Error('刷新 access_token 失败：' + JSON.stringify(last));
}

async function listDir(dir) {
  const token = await refreshAccessToken();
  const url =
    PAN + '/xpan/file?method=list' +
    '&access_token=' + encodeURIComponent(token) +
    '&dir=' + encodeURIComponent(dir || '/') +
    '&start=0&limit=1000&order=name';

  const r = await fetch(url, { headers: { 'User-Agent': 'pan.baidu.com' } });
  const j = await r.json();
  if (j.errno) throw new Error('列目录失败 errno=' + j.errno + ' ' + (j.errmsg || ''));

  const items = (j.list || []).map((it) => ({
    name: it.server_filename,
    path: (dir === '/' || !dir ? '' : dir) + '/' + it.server_filename,
    isDir: it.isdir === 1,
    size: it.size,
    fsId: it.fs_id,
    modified: new Date(it.server_mtime * 1000).toISOString(),
  }));
  return items;
}

async function findFile(path) {
  const clean = path.startsWith('/') ? path : '/' + path;
  const idx = clean.lastIndexOf('/');
  const dir = idx <= 0 ? '/' : clean.slice(0, idx);
  const name = clean.slice(idx + 1);

  const items = await listDir(dir);
  const hit = items.find((it) => it.name === name);
  if (!hit) throw new Error('找不到文件：' + clean);
  if (hit.isDir) throw new Error('这是一个目录，不是文件：' + clean);
  return hit;
}

async function getDlink(fsId) {
  const token = await refreshAccessToken();
  const url =
    PAN + '/xpan/multimedia?method=filemetas' +
    '&access_token=' + encodeURIComponent(token) +
    '&fsids=[' + fsId + ']&dlink=1&thumb=0&extra=0';

  const r = await fetch(url, { headers: { 'User-Agent': 'pan.baidu.com' } });
  const j = await r.json();
  if (j.errno) throw new Error('取下载地址失败 errno=' + j.errno);
  const info = (j.list || [])[0];
  if (!info || !info.dlink) throw new Error('该文件没有可用的下载地址');
  return info.dlink;
}

async function downloadFile(dlink) {
  const token = await refreshAccessToken();
  const url = dlink + (dlink.includes('?') ? '&' : '?') + 'access_token=' + encodeURIComponent(token);
  const r = await fetch(url, {
    headers: {
      'User-Agent': 'pan.baidu.com',
      Referer: 'https://pan.baidu.com/',
    },
    redirect: 'follow',
  });
  if (!r.ok) throw new Error('下载失败 HTTP ' + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  return buf;
}

module.exports = { refreshAccessToken, listDir, findFile, getDlink, downloadFile };
