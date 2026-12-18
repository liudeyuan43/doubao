const v=require('../lib/vault');
module.exports=async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Type','text/plain; charset=utf-8');
  const {code,state:nonce}=req.query;
  const cookie=(req.headers.cookie||'').split(/; */).find(x=>x.startsWith('__Host-pan='));
  if(req.method!=='GET'||'https://'+req.headers.host!==v.origin||typeof code!=='string'||typeof nonce!=='string'||!nonce||cookie!=='__Host-pan='+nonce)
    return res.status(403).end('未完成授权，请使用同一浏览器重新连接。');
  try{
    const {state,tag}=await v.read();
    if(!tag||state.nonce!==nonce||!(state.busy>Date.now())) return res.status(403).end('本次请求已失效。');
    const lock=await v.write({busy:Date.now()+45000},tag);
    const next=await v.exchange({grant_type:'authorization_code',code,redirect_uri:v.redirect});
    await v.write(next,lock);
    res.setHeader('Set-Cookie','__Host-pan=; Path=/; Secure; HttpOnly; Max-Age=0');
    res.end('授权已加密保存。请回到 ChatGPT 回复“已授权”，继续测试课程读取。');
  }catch{res.status(503).end('未能保存授权。请返回对话，不要分享本页网址。');}
};
