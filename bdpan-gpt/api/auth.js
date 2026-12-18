const v=require('../lib/vault');
const {randomBytes}=require('node:crypto');
module.exports=async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','same-origin');
  res.setHeader('X-Frame-Options','DENY');
  if(process.env.VERCEL_ENV!=='production'||'https://'+req.headers.host!==v.origin) return res.status(403).end();
  if(req.method==='GET'){
    res.setHeader('Content-Type','text/html; charset=utf-8');
    return res.end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>百度网盘授权</title>
    <main style="max-width:30em;margin:12vh auto;padding:20px;font:18px/1.7 system-ui"><h2>连接百度网盘</h2>
    <p id="info">请从你自己的 ChatGPT 对话打开完整授权链接。</p>
    <form method="POST" action="/api/auth" hidden><input name="ticket" type="hidden">
    <button style="padding:15px;background:#174ec9;color:white;border:0;border-radius:10px;font-size:18px">前往百度授权</button></form></main>
    <script>const t=location.hash.slice(1);history.replaceState(null,'','/api/auth');if(t.length===78){document.querySelector('input').value=t;document.querySelector('form').hidden=false;document.querySelector('#info').textContent='仅在这是你自己的插件时继续。授权凭据将加密保存到你的 Vercel 私有存储，供插件读取网盘资料。请核对百度展示的权限。'}</script>`);
  }
  if(req.method!=='POST'||req.headers.origin!==v.origin) return res.status(403).send('浏览器未能确认来源，请用 Chrome 重新打开完整链接。');
  try{
    const ticket=typeof req.body==='string'?new URLSearchParams(req.body).get('ticket'):req.body?.ticket;
    if(typeof ticket!=='string'||ticket.length!==78) return res.status(400).end();
    const {state,tag}=await v.read();
    if(!tag||!v.valid(ticket,tag)||state.refresh) return res.status(403).send('链接已失效，请回到对话重新获取。');
    const nonce=randomBytes(32).toString('hex');
    await v.write({nonce,busy:Date.now()+600000},tag);
    res.setHeader('Set-Cookie','__Host-pan='+nonce+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600');
    const query=new URLSearchParams({response_type:'code',client_id:process.env.BDPAN_API_KEY,redirect_uri:v.redirect,scope:'basic,netdisk',display:'page',state:nonce});
    res.writeHead(303,{Location:'https://openapi.baidu.com/oauth/2.0/authorize?'+query});res.end();
  }catch{res.status(503).send('授权初始化失败，请返回对话。');}
};
