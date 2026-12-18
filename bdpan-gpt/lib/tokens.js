const crypto = require('node:crypto');
function required(name) {
  if (!process.env[name]) throw Error('请配置 '+name);
  return process.env[name];
}
async function db(...cmd) {
  const direct = process.env.UPSTASH_REDIS_REST_URL || process.env.UPSTASH_REDIS_REST_TOKEN;
  const url = required(direct ? 'UPSTASH_REDIS_REST_URL' : 'KV_REST_API_URL');
  const credential = required(direct ? 'UPSTASH_REDIS_REST_TOKEN' : 'KV_REST_API_TOKEN');
  if (!url.startsWith('https://')) throw Error('Redis 需要 HTTPS');
  const r = await fetch(url, {method:'POST',redirect:'error',signal:AbortSignal.timeout(3000),
    headers:{Authorization:'Bearer '+credential,'Content-Type':'application/json'},
    body:JSON.stringify(cmd)});
  if (!r.ok) throw Error('授权存储不可用');
  const j=await r.json();
  if (j.error || !Object.hasOwn(j,'result')) throw Error('授权存储操作失败');
  return j.result;
}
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
async function token() {
  if(process.env.VERCEL_ENV==='preview') throw Error('预览环境禁止使用网盘授权');
  const fixed=process.env.BDPAN_ACCESS_TOKEN?.trim();
  if(fixed) return fixed;
  if(process.env.BLOB_READ_WRITE_TOKEN) return require("./vault").access();
  const seed=required('BDPAN_REFRESH_TOKEN'), id=required('BDPAN_API_KEY');
  const secret=required('BDPAN_SECRET_KEY');
  const key=crypto.createHmac('sha256',secret).update('pan-v2:'+id+':'+seed).digest();
  const name='bdpan:'+crypto.createHash('sha256').update(key).digest('hex');
  const lock=name+':lock', owner=crypto.randomUUID();
  async function read() {
    const value=await db('GET',name);
    return value ? open(key,value) : {refresh:seed};
  }
  for (let i=0;i<8;i++) {
    const prev=await read();
    if(prev.blockedUntil>Date.now()) throw Error('百度暂时限制授权，请稍后再试');
    if (prev.access && prev.until>Date.now()) return prev.access;
    if (!await db('SET',lock,owner,'NX','EX',35)) {
      await new Promise(resolve=>setTimeout(resolve,450));
      continue;
    }
    try {
      const state=await read();
      if(state.blockedUntil>Date.now()) throw Error('百度暂时限制授权，请稍后再试');
      if (state.access && state.until>Date.now()) return state.access;
      const params=new URLSearchParams({grant_type:'refresh_token',refresh_token:state.refresh,
        client_id:id,client_secret:secret});
      const response=await fetch('https://openapi.baidu.com/oauth/2.0/token?'+params,
        {method:'POST',headers:{'User-Agent':'pan.baidu.com',Referer:'https://pan.baidu.com/'},
         redirect:'error',signal:AbortSignal.timeout(8000)});
      const j=await response.json();
      if(response.status===429 || /security policy|try again later/i.test([j.error,j.error_description].join(' '))) {
        // Keep the current refresh token, including rotated values, during cooldown.
        await db('SET',name,seal(key,{...state,blockedUntil:Date.now()+900000}));
        throw Error('百度暂时限制授权，插件暂停刷新 15 分钟');
      }
      if (!response.ok || !j.access_token) throw Error('百度授权刷新失败，请检查应用配置或重新授权');
      const next=seal(key,{access:j.access_token,refresh:j.refresh_token||state.refresh,
        until:Date.now()+Math.max(1,Number(j.expires_in||3600)-120)*1000});
      const save="if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('set',KEYS[2],ARGV[2]) else return 0 end";
      for(let attempt=0;attempt<3;attempt++) {
        try {
          if (await db('EVAL',save,2,lock,name,owner,next)==='OK') return j.access_token;
        } catch {}
      }
      throw Error('新授权保存失败，请检查 Redis 并重新授权');
    } finally {
      await db('EVAL',"if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end",1,lock,owner).catch(()=>{});
    }
  }
  throw Error('正在刷新授权，请稍后重试');
}
let pending;
const local=new (require('node:async_hooks').AsyncLocalStorage)();
module.exports=()=>{
  if (process.env.VERCEL_ENV!=='preview' && local.getStore()) return Promise.resolve(local.getStore());
  return pending ||= token().finally(()=>{pending=null;});
};
module.exports.withRequest=(at,fn)=>local.run(typeof at==='string'?at.trim():'',fn);
