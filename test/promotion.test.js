'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { search, checkPromotion, sign } = require('../lib/pdd');
const api = require('../api/search');
const env = { PDD_CLIENT_ID:'test-example', PDD_CLIENT_SECRET:'sample-only' };
const pid = '12345_999';
const fixed = { ...env, PDD_PID:pid };
const business = { error_response:{ error_code:50001, error_msg:'业务服务错误' } };
const unbound = { error_response:{ error_code:'50001', sub_code:'60001', sub_msg:'未绑定已经授权的推广位' } };
const one = { p_id_query_response:{ p_id_list:[{p_id:pid,status:0}],total_count:'1' } };
const bind = n => ({ authority_query_response:{bind:n} });
const link = url => ({ rp_promotion_url_generate_response:{url_list:[{mobile_url:url}]} });
const prices = { goods_search_response:{goods_list:[{goods_name:'测试键盘',min_group_price:2160}]} };
function stub(...responses) {
  const calls = [];
  const request = async (url, options) => {
    calls.push({url, params:Object.fromEntries(new URLSearchParams(options.body))});
    const data = responses.shift();
    if (data instanceof Error) throw data;
    return Response.json(data);
  };
  return {request,calls};
}

test('generic 50001 with no configured PID looks up a single active slot and retries once', async () => {
  const {request,calls} = stub(business,one,prices);
  const result = await search('键盘', env, request);
  assert.equal(result.items[0].group,2160);
  assert.deepEqual(calls.map(c=>c.params.type),['pdd.ddk.goods.search','pdd.ddk.goods.pid.query','pdd.ddk.goods.search']);
  for (const {url,params} of calls) {
    assert.equal(url,'https://gw-api.pinduoduo.com/api/router');
    assert.equal(params.sign,sign(params,env.PDD_CLIENT_SECRET));
    assert.ok(!JSON.stringify(params).includes(env.PDD_CLIENT_SECRET));
  }
  assert.equal(calls[0].params.pid,undefined);
  assert.equal(calls[1].params.status,'0');
  assert.equal(calls[1].params.keyword,undefined);
  assert.equal(calls[2].params.pid,pid);
  assert.equal(calls[2].params.keyword,'键盘');
  assert.match(JSON.parse(calls[2].params.custom_parameters).uid,/^[a-f0-9]{24}$/);
  assert.ok(!JSON.stringify(result).includes(pid));
});

test('no guessing when no active PID or more than one is present', async () => {
  for (const [data,issue] of [[{total_count:'0'},'missing'],[{p_id_list:[{p_id:pid,status:1}]},'missing'],
    [{total_count:2,p_id_list:[{p_id:pid}]},'multiple'],[{p_id_list:[{p_id:pid},{p_id:'1_2'}]},'multiple']]) {
    const {request,calls} = stub(business,{p_id_query_response:data});
    const r = await search('键盘',env,request);
    assert.equal(r.ok,false);
    assert.equal(r.issue,issue);
    assert.match(r.message,/50001/);
    assert.ok(r.message.length<=155 && !r.message.includes(pid));
    assert.equal(calls.length,2);
  }
});

test('50001/60001 includes actionable codes, no raw platform values, and no registration or link', async () => {
  const {request,calls} = stub(unbound,one,{error_response:{...unbound.error_response,
    sub_msg:'未备案 ' + pid + ' bj_123 ' + env.PDD_CLIENT_SECRET, request_id:env.PDD_CLIENT_ID}});
  const r = await search('键盘',env,request);
  assert.equal(r.ok,false);
  assert.match(r.message,/检测推广位.*50001.*60001/);
  assert.ok(r.message.length<=155);
  for (const secret of [pid,'bj_',env.PDD_CLIENT_SECRET,env.PDD_CLIENT_ID]) assert.ok(!JSON.stringify(r).includes(secret));
  assert.equal(calls.length,3);
});

test('do not retry a successful empty list, API denial, IP block, signature or quota error', async () => {
  for (const response of [{goods_search_response:{total_count:0}}, {error_response:{error_code:20031}},
    {error_response:{error_code:20005}}, {error_response:{error_code:70036}},
    {error_response:{error_code:50001,sub_msg:'平台限制，调用过于频繁'}},
    {error_response:{error_code:20004}}]) {
    const {request,calls} = stub(response);
    const r = await search('键盘',env,request);
    assert.equal(r.ok,!response.error_response);
    assert.equal(calls.length,1);
  }
});

test('when PID lookup fails the original search error remains visible to Android',async () => {
  for (const response of [new Error('do not expose'), {error_response:{error_code:20031}}, {error_response:{error_code:'50001',sub_code:9999999}}]) {
    const {request} = stub({error_response:{error_code:50001,sub_code:3000000}},response);
    const result = await search('键盘',env,request);
    assert.match(result.message,/50001.*3000000/);
    assert.ok(result.message.length<=155 && !result.message.includes('do not expose'));
  }
});

test('check only reads, and the same personal uid is used for authorized link generation and search', async () => {
  const url = 'https://mobile.yangkeduo.com/example.html?ref=demo';
  const {request,calls} = stub(bind(0),bind('0'),link(url),bind(1),business,prices);
  assert.equal((await checkPromotion('check',fixed,request)).state,'unbound');
  assert.equal(calls.length,1);
  assert.equal((await checkPromotion('link',fixed,request)).url,url);
  assert.equal((await checkPromotion('link',fixed,request)).state,'bound');
  assert.equal((await search('键盘',fixed,request)).items[0].group,2160);
  assert.deepEqual(calls.map(c=>c.params.type),['pdd.ddk.member.authority.query','pdd.ddk.member.authority.query',
    'pdd.ddk.rp.prom.url.generate','pdd.ddk.member.authority.query','pdd.ddk.goods.search','pdd.ddk.goods.search']);
  assert.equal(calls[2].params.channel_type,'10');
  assert.equal(calls[2].params.p_id_list,JSON.stringify([pid]));
  assert.equal(calls[0].params.pid,pid);
  assert.equal(calls[0].params.custom_parameters,calls[2].params.custom_parameters);
  assert.equal(calls[0].params.custom_parameters,calls[5].params.custom_parameters);
});

test('unrecognized binding status, unauthorized actions and non-platform URLs never produce links', async () => {
  const unknown = stub({});
  assert.equal((await checkPromotion('link',fixed,unknown.request)).ok,false);
  assert.equal((await checkPromotion('other',fixed,unknown.request)).ok,false);
  assert.equal(unknown.calls.length,1);
  for (const url of ['http://mobile.yangkeduo.com/','javascript:alert(1)','https://mobile.yangkeduo.com.other.example/',
     'https://user@mobile.yangkeduo.com/','https://mobile.yangkeduo.com:81/']) {
    const {request} = stub(bind(0),link(url));
    const result = await checkPromotion('link',fixed,request);
    assert.equal(result.ok,false);
    assert.equal(result.url,undefined);
  }
});

test('diagnosis requires the same bearer, ignores injected PID and never accepts an arbitrary method', async t => {
  const token = 'bj_'+'x'.repeat(32);
  Object.assign(process.env,fixed,{BIJIA_TOKEN:token});
  const {request,calls} = stub(bind(1));
  t.mock.method(globalThis,'fetch',request);
  const invoke = async (auth,action) => {
    const res = {setHeader(){},status(code){this.code=code;return this},json(body){this.body=body}};
    await api({method:'POST',headers:{authorization:auth,'content-type':'application/json'},body:{action,pid:'3_4'}},res);
    return res;
  };
  assert.equal((await invoke('', 'link')).code,401);
  assert.equal((await invoke('Bearer '+token,'pdd.ddk.goods.pid.generate')).code,400);
  assert.equal(calls.length,0);
  const res = await invoke('Bearer '+token,'check');
  assert.equal(res.code,200);
  assert.equal(res.body.state,'bound');
  assert.equal(calls[0].params.pid,pid);
  assert.ok(!JSON.stringify(res.body).includes(pid));
});

test('a configured two-part PID skips discovery for both price and binding checks',async () => {
  for (const provided of [pid,' 12345 999 ','12345 ＿ 999','12345 _ 999']) {
    const config = {...env,PDD_PID:provided};
    const {request,calls}=stub(prices,bind(1));
    const result = await search('键盘',config,request);
    assert.equal(result.ok,true);
    assert.equal((await checkPromotion('check',config,request)).state,'bound');
    assert.deepEqual(calls.map(c=>c.params.type),['pdd.ddk.goods.search','pdd.ddk.member.authority.query']);
    for (const {params} of calls) {
      assert.equal(params.pid,pid);
      assert.equal(params.sign,sign(params,env.PDD_CLIENT_SECRET));
    }
  }
  const {request,calls}=stub();
  assert.equal((await search('键盘',{...env,PDD_PID:'12 3 456'},request)).ok,false);
  assert.equal(calls.length,0);
});

test('account, application status and user authorization are distinct and never echo supplied values',async () => {
  for (const [sub_code,sub_msg,expected] of [
    [20001,'client_id未绑定多多客','account'],[20001,'业务服务错误','account'],
    [20001,'client_id不存在','client'],[60001,'client_id 对应推广位未备案','binding']]) {
    const {request,calls}=stub(business,{error_response:{error_code:50001,sub_code,sub_msg:sub_msg+' '+env.PDD_CLIENT_ID}});
    const result = await search('键盘',env,request);
    assert.equal(calls.length,2);
    assert.equal(result.issue,expected);
    assert.ok(result.message.includes(String(sub_code)) && result.message.length<=155);
    assert.ok(!result.message.includes(env.PDD_CLIENT_ID));
    if (sub_msg === '业务服务错误') assert.doesNotMatch(result.message,/提示应用未绑定/);
    if (sub_msg.includes('未绑定')) assert.match(result.message,/提示应用未绑定/);
  }
});

test('only an authenticated account error provides a local ID comparison digest',async t=>{
  const token='bj_'+'z'.repeat(32);
  Object.assign(process.env,env,{BIJIA_TOKEN:token,PDD_PID:''});
  const {request,calls}=stub({error_response:{error_code:50001,sub_code:20001,sub_msg:'client_id'}},bind(1));
  t.mock.method(globalThis,'fetch',request);
  const invoke=async auth=>{
    const res={setHeader(){},status(code){this.code=code;return this},json(body){this.body=body}};
    await api({method:'POST',headers:{authorization:auth,'content-type':'application/json'},body:{action:'check'}},res);
    return res;
  };
  const unauthorized = await invoke('');
  assert.equal(unauthorized.body.clientCheck,undefined);
  assert.equal(unauthorized.body.pidConfigured,undefined);
  const error = await invoke('Bearer '+token);
  assert.equal(error.body.pidConfigured,false);
  assert.equal(error.body.clientCheck,require('node:crypto').createHash('sha256').update('bijia-check:'+env.PDD_CLIENT_ID).digest('hex'));
  assert.ok(!JSON.stringify(error.body).includes(env.PDD_CLIENT_ID));
  process.env.PDD_PID=pid;
  const ok = await invoke('Bearer '+token);
  assert.equal(ok.body.pidConfigured,true);
  assert.equal(ok.body.clientCheck,undefined);
  assert.equal(calls.length,2);
});
