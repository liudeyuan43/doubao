'use strict';
const get = id => document.getElementById(id);
const staticSite = location.hostname.endsWith('.github.io') || location.protocol === 'file:';
if (staticSite) {
  get('heading').textContent = '连接查价后台';
  get('intro').textContent = '这里是 GitHub 静态网站，原来的本地记账功能可以继续使用。首次查价请先部署后端。';
  get('guide').hidden = false;
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const token = 'bj_' + Array.from(bytes, x => x.toString(16).padStart(2, '0')).join('');
  get('generated').value = token;
  get('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(token);
      get('tip').textContent = '已复制，请存到密码管理器并妥善保管。';
    } catch {
      get('generated').type = 'text';
      get('generated').select();
      get('tip').textContent = '请长按选中并复制。';
    }
  };
} else {
  get('query').hidden = false;
  get('connect').hidden = false;
  get('query').addEventListener('submit', ev => {ev.preventDefault(); run();});
  get('trial').onclick = () => run('trial');
  get('check').onclick = () => run('check');
  get('link').onclick = () => run('link');
  get('code').oninput = clearSetup;
  if (location.hash === '#setup') get('connect').scrollIntoView();
}
function element(tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}
function row(item) {
  const box = document.createElement('article');
  box.append(element('p',item.title),element('small',item.shop || '拼多多'));
  const price = document.createElement('div');
  price.className = 'price';
  price.append(element('b','¥' + (item.group / 100).toFixed(2)),'拼单起价');
  if (item.single) price.append(element('small','单买 ¥' + (item.single / 100).toFixed(2) + ' 起'));
  box.append(price);
  return box;
}
function clearSetup() {
  get('diagnosis').textContent = '';
  get('binding').hidden = get('manage').hidden = get('official').hidden = true;
  get('official').removeAttribute('href');
  get('link').hidden = false;
}
function showSetup(body) {
  get('manage').hidden = !['missing','multiple'].includes(body.issue);
  if (body.state === 'unbound') get('binding').hidden = false;
  if (body.state === 'link' && body.ok) {
    const url = new URL(body.url);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !/(^|\.)(yangkeduo\.com|pinduoduo\.com|pdd\.cn)$/.test(url.hostname)) {
      get('diagnosis').textContent = '无法验证备案地址，请在多多进宝核实';
      return;
    }
    get('official').href = url.href;
    get('link').hidden = true;
    get('binding').hidden = get('official').hidden = false;
  }
}
async function run(action) {
  clearSetup();
  const check = action === 'check' || action === 'link';
  const q = action === 'trial' ? '键盘' : get('kw').value.trim(), code = get('code').value.trim();
  const message = get(action ? 'diagnosis' : 'notice'), output = get('results');
  get('notice').textContent = '';
  output.replaceChildren();
  if (!check && !q) { message.textContent = '请输入商品名称或拼多多商品链接'; return; }
  if (!/^bj_[a-zA-Z0-9_-]{24,96}$/.test(code)) {
    message.textContent = '请填写部署时设置的比价访问码，不能使用平台密钥。';
    get('code').focus(); return;
  }
  message.textContent = '正在查询多多进宝…';
  const controls = ['submit','check','link','trial','code'].map(get);
  controls.forEach(control => {control.disabled = true;});
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15000);
  try {
    const res = await fetch('/api/search',{
      method:'POST', redirect:'error', cache:'no-store', signal:abort.signal,
      headers:{ 'Content-Type':'application/json', Authorization:'Bearer ' + code },
      body:JSON.stringify(check ? {action} : {q})
    });
    if (!res.headers.get('Content-Type')?.includes('application/json')) {
      message.textContent = '当前域名没有返回查价接口数据，请检查 Vercel 部署。'; return;
    }
    const body = await res.json();
    if (check || !res.ok || !body.ok) {
      message.textContent = body.message || '查询失败，请核对后台配置';
      showSetup(body);
      return;
    }
    message.textContent = !body.items.length ? '接口已连接，未返回可用拼单价。试试更短的品牌和型号。' :
      '本次返回 ' + body.items.length + ' 条拼单价 · 可能包含不同型号';
    if (action === 'trial' && body.items.length)
      message.textContent = '“键盘”测试成功，取得 ' + body.items.length + ' 条拼单价。请回比价簿点「验证并保存」';
    for (const item of body.items) output.append(row(item));
  } catch {
    message.textContent = '查价服务暂时无法连接，请检查网络或部署。';
  } finally {
    clearTimeout(timer);
    controls.forEach(control => {control.disabled = false;});
  }
}
