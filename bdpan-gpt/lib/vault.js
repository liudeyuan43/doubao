const crypto = require('node:crypto');
function seal(key,obj) {
  const iv=crypto.randomBytes(12);
  const c=crypto.createCipheriv('aes-256-gcm',key,iv);
  return Buffer.concat([iv,c.update(JSON.stringify(obj)),c.final(),c.getAuthTag()]).toString('base64');
}
function open(key,data) {
  const b=Buffer.from(data,'base64');
  const d=crypto.createDecipheriv('aes-256-gcm',key,b.subarray(0,12));
  d.setAuthTag(b.subarray(-16));
  return JSON.parse(Buffer.concat([d.update(b.subarray(12,-16)),d.final()]).toString());
}
const origin='https://doubao-bdpan-gpt.vercel.app';
const redirect=origin+'/api/callback';
function key(){
  if(process.env.VERCEL_ENV!=='production'||!process.env.BDPAN_SECRET_KEY||!process.env.BDPAN_API_KEY||!process.env.BLOB_READ_WRITE_TOKEN)
    throw Error('请检查生产环境授权存储配置');
  return crypto.createHmac('sha256',process.env.BDPAN_SECRET_KEY).update('pan-private:'+process.env.BDPAN_API_KEY).digest();
}
const path='auth/baidu-v1.enc';
async function read(){
  const k=key();
  const {get}=await import('@vercel/blob');
  const r=await get(path,{access:'private',useCache:false});
  if(!r) return {state:{},tag:null};
  if(r.statusCode!==200||!r.blob.etag) throw Error('授权存储读取失败');
  return {state:open(k,await new Response(r.stream).text()),tag:r.blob.etag};
}
async function write(state,tag){
  const content=seal(key(),state);
  const {put}=await import('@vercel/blob');
  const result=await put(path,content,{access:'private',addRandomSuffix:false,
    ...(tag?{ifMatch:tag}:{allowOverwrite:false})});
  if(!result.etag) throw Error('保存授权失败');
  return result.etag;
}
function invite(tag){
  const expires=Date.now()+1800000;
  const sig=crypto.createHmac('sha256',key()).update('bind:'+tag+':'+expires).digest('hex');
  return expires+'.'+sig;
}
function valid(ticket,tag){
  if(!/^\d{13}\.\w{64}$/.test(ticket)) return false;
  const [expires,sig]=ticket.split('.');
  const expected=crypto.createHmac('sha256',key()).update('bind:'+tag+':'+expires).digest('hex');
  return Number(expires)>Date.now()&&crypto.timingSafeEqual(Buffer.from(expected),Buffer.from(sig));
}
async function exchange(params){
  const response=await fetch('https://openapi.baidu.com/oauth/2.0/token',{
    method:'POST',body:new URLSearchParams({...params,client_id:process.env.BDPAN_API_KEY,client_secret:process.env.BDPAN_SECRET_KEY}),
    redirect:'error',signal:AbortSignal.timeout(10000)});
  const j=await response.json();
  if(response.status===429||/security policy|try again later/i.test([j.error,j.error_description].join(' '))) throw Error('百度暂时限制授权，请稍后再试');
  if(!response.ok||!j.access_token||!(j.refresh_token||params.refresh_token)) throw Error('百度授权未成功，请重新连接');
  return {access:j.access_token,refresh:j.refresh_token||params.refresh_token,
    until:Date.now()+Math.max(1,Number(j.expires_in||3600)-120)*1000};
}
async function access(){
  const {state,tag}=await read();
  if(state.access&&state.until>Date.now()) return state.access;
  if(state.busy>Date.now()) throw Error('授权正在进行，请稍后重试');
  if(!state.refresh) {
    const current=tag||await write({unlinked:true},null);
    throw Error('需要本人授权，30分钟内打开 '+origin+'/api/auth#'+invite(current));
  }
  if(state.blockedUntil>Date.now()) throw Error('百度授权暂停刷新，请稍后重试');
  const locked=await write({...state,busy:Date.now()+45000},tag);
  let next;
  try {next=await exchange({grant_type:'refresh_token',refresh_token:state.refresh});}
  catch(e){
    if(e.message==='百度授权未成功，请重新连接'){
      const current=await write({unlinked:true},locked);
      throw Error('请重新授权 '+origin+'/api/auth#'+invite(current));
    }
    await write({...state,blockedUntil:Date.now()+900000},locked);
    throw Error('百度暂未完成刷新，15 分钟后再试');
  }
  await write(next,locked);
  return next.access;
}
module.exports={origin,redirect,read,write,valid,invite,exchange,access};
