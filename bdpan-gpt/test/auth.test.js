const test=require('node:test'),assert=require('node:assert/strict');
const v=require('../lib/vault');
function response(){
 return {headers:{},status(n){this.code=n;return this},setHeader(k,s){this.headers[k]=s},writeHead(n,h){this.code=n;Object.assign(this.headers,h)},end(s){this.body=s},send(s){this.end(s)}};
}
test('single use binding with browser cookie and state',async t=>{
 Object.assign(process.env,{VERCEL_ENV:'production',BDPAN_SECRET_KEY:'fake',BDPAN_API_KEY:'app',BLOB_READ_WRITE_TOKEN:'mock'});
 let state={},tag='a';
 const ticket=v.invite(tag);
 assert.equal(ticket.length,78);
 assert.equal(v.valid(ticket,'b'),false);
 t.mock.method(v,'read',async()=>({state,tag}));
 t.mock.method(v,'write',async(s,old)=>{assert.equal(old,tag);state=s;return tag+='x'});
 t.mock.method(v,'exchange',async()=>({access:'test_access',refresh:'test_refresh'}));
 const start=require('../api/auth'),end=require('../api/callback');
 const headers={host:new URL(v.origin).host,origin:v.origin};
 const req={headers,method:'POST',body:{ticket}};
 const r=response();
 await start(req,r);assert.equal(r.code,303);
 const nonce=new URL(r.headers.Location).searchParams.get('state');
 const replay=response();await start(req,replay);assert.equal(replay.code,403);
 const cb={method:'GET',query:{state:nonce,code:'test'},headers};
 const bad=response();await end(cb,bad);assert.equal(bad.code,403);
 headers.cookie=r.headers['Set-Cookie'].split(';')[0];
 const ok=response();await end(cb,ok);assert.match(ok.body,/已加密保存/);
 assert.equal(state.refresh,'test_refresh');assert.ok(!ok.body.includes('test_refresh'));
 const repeat=response();await end(cb,repeat);assert.equal(repeat.code,403);
});
test('binding form preserves same-site Origin and rejects missing or foreign Origin',async()=>{
  const start=require('../api/auth'),host=new URL(v.origin).host;
  const page=response();
  await start({method:'GET',headers:{host}},page);
  assert.equal(page.headers['Referrer-Policy'],'same-origin');
  for(const origin of [undefined,'null','https://example.org']){
    const result=response();
    await start({method:'POST',headers:{host,origin}},result);
    assert.equal(result.code,403);
  }
});
