'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { requestFields, normalize, search, validQuery } = require('../lib/pdd');
const api = require('../api/search');
const env = {PDD_CLIENT_ID:'exampleABC',PDD_CLIENT_SECRET:'local-test-only',PDD_PID:'12345_678'};
test('UTF-8 signature uses raw values and excludes the secret from request fields',()=>{
  const f=requestFields('键盘 K75 + 黑&白',env,1700000000000);
  assert.equal(f.sign,'7778DF84B5D8214251ABE7A1CE004B1A');
  assert.equal(f.type,'pdd.ddk.goods.search');
  assert.ok(!JSON.stringify(f).includes(env.PDD_CLIENT_SECRET));
  assert.equal(f.with_coupon,undefined);
  assert.equal(requestFields('键盘',{...env,PDD_PID:''}).pid,undefined);
});
test('keep integer fen, order by group price and omit empty or invalid prices',()=>{
  const result=normalize({goods_search_response:{goods_list:[
    {goods_name:'A',min_group_price:'2099',min_normal_price:3000,coupon_discount:900},
    {goods_name:'B',min_group_price:1085},{goods_name:'B',min_group_price:1085},
    {goods_name:'C',min_group_price:0},{goods_name:'D',min_group_price:'12.5'}
  ]}});
  assert.deepEqual(result.items,[{title:'B',shop:'',group:1085},{title:'A',shop:'',group:2099,single:3000}]);
  assert.deepEqual(normalize({goods_search_response:{total_count:0}}).items,[]);
  assert.equal(normalize({}).ok,false);
});
test('user links are search terms and never replace the destination',async()=>{
  const q='https://mobile.yangkeduo.com/goods.html?ps=Example';
  assert.equal(validQuery(q),true);
  assert.equal(validQuery('https://mobile.yangkeduo.com.invalid.example/'),false);
  const result=await search(q,env,async (url,options)=>{
    assert.equal(url,'https://gw-api.pinduoduo.com/api/router');
    assert.equal(new URLSearchParams(options.body).get('keyword'),q);
    assert.equal(options.redirect,'error');
    return Response.json({error_response:{error_code:100,error_msg:'签名错误 '+env.PDD_CLIENT_SECRET}});
  });
  assert.equal(result.ok,false);assert.match(result.message,/签名/);
  assert.ok(!result.message.includes(env.PDD_CLIENT_SECRET));
});
test('POST only, no anonymous upstream calls, no credential echoes or fake fallback',async t=>{
  const token='bj_'+'a'.repeat(48);
  Object.assign(process.env,env,{BIJIA_TOKEN:token});
  const gateway=t.mock.method(globalThis,'fetch',async()=>Response.json({goods_search_response:{goods_list:[{goods_name:'示例商品',min_group_price:5678}]}}));
  const invoke=async (auth,method='POST')=>{
    const res={headers:{},setHeader(k,v){this.headers[k]=v},status(code){this.code=code;return this},json(value){this.body=value}};
    await api({method,headers:{authorization:auth,'content-type':'application/json'},body:{q:'键盘'}},res);
    assert.match(res.headers['Cache-Control'],/no-store/);
    return res;
  };
  assert.equal((await invoke('','GET')).code,405);
  assert.equal((await invoke('Bearer nope')).code,401);
  assert.equal(gateway.mock.callCount(),0);
  const ok=await invoke('Bearer '+token);
  assert.equal(ok.code,200);assert.equal(ok.body.items[0].group,5678);
  assert.ok(!JSON.stringify(ok).includes(token));
  delete process.env.PDD_CLIENT_SECRET;
  assert.equal((await invoke('Bearer '+token)).code,502);
  assert.equal(gateway.mock.callCount(),1);
});
