const test=require('node:test'), assert=require('node:assert/strict');
test('rotating refresh survives cold start, coalesces calls',async t=>{
  Object.assign(process.env,{BDPAN_API_KEY:'test',BDPAN_SECRET_KEY:'test',BDPAN_REFRESH_TOKEN:'first',
    UPSTASH_REDIS_REST_URL:'https://test.invalid',UPSTASH_REDIS_REST_TOKEN:'dummy'});
  let saved,calls=0;
  t.mock.method(global,'fetch',async(url,options)=>{
    if(url.startsWith('https://openapi.')) {
      assert.equal(new URL(url).searchParams.get('refresh_token'),calls?'second':'first');
      calls++;
      return Response.json({access_token:'access'+calls,refresh_token:'second',expires_in:3600});
    }
    const cmd=JSON.parse(options.body);
    if(cmd[0]==='GET') return Response.json({result:saved||null});
    if(cmd[0]==='EVAL' && cmd[2]===2) saved=cmd.at(-1);
    return Response.json({result:'OK'});
  });
  const token=require('../lib/tokens');
  assert.deepEqual(await Promise.all([token(),token()]),['access1','access1']);
  assert.ok(saved && !saved.includes('second'));
  delete require.cache[require.resolve('../lib/tokens')];
  assert.equal(await require('../lib/tokens')(),'access1');
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  process.env.KV_REST_API_URL='https://test.invalid';
  process.env.KV_REST_API_TOKEN='dummy';
  const now=Date.now();
  t.mock.method(Date,'now',()=>now+4000000);
  assert.equal(await token(),'access2');
  assert.equal(calls,2);
});
test('fee gate and invalid time',async()=>{
  delete process.env.ENABLE_TRANSCRIPTION;
  const {media}=require('../lib/media');
  await assert.rejects(media({path:'/course.mp4'},true),/付费/);
  await assert.rejects(media({path:'/course.mp4',second:-1}),/秒数/);
});
test('local media ranges',{skip:!process.env.TEST_MP4},async t=>{
  const data=require('node:fs').readFileSync(process.env.TEST_MP4);
  t.mock.method(global,'fetch',async(_,o)=>{
    const [a,b]=o.headers.Range.slice(6).split('-').map(Number);
    return new Response(data.subarray(a,b+1),{status:206,headers:{'Content-Range':'bytes '+a+'-'+b+'/'+data.length}});
  });
  const {clip}=require('../lib/media');
  const jpg=await clip('mock',data.length,3,false);
  assert.equal(jpg.readUInt16BE(0),0xffd8);
  const wav=await clip('mock',data.length,2,true);
  assert.equal(wav.toString('ascii',0,4),'RIFF');
  assert.ok(wav.length>950000 && wav.length<961000);
});

test('preview blocks credentials and fixed access skips network',async t=>{
  const access=require('../lib/tokens');
  const spy=t.mock.method(global,'fetch',async()=>{throw Error('unexpected network')});
  process.env.BDPAN_ACCESS_TOKEN='test-only';
  process.env.VERCEL_ENV='preview';
  try {
    await assert.rejects(access(),/预览/);
    process.env.VERCEL_ENV='production';
    assert.equal(await access(),'test-only');
    assert.equal(spy.mock.calls.length,0);
  } finally {delete process.env.BDPAN_ACCESS_TOKEN;delete process.env.VERCEL_ENV;}
});
test('Baidu temporary denial pauses subsequent attempts',async t=>{
  let saved=null,calls=0;
  t.mock.method(global,'fetch',async(url,options)=>{
    if(url.startsWith('https://openapi.')) {
      calls++;
      return Response.json({error:'Trigger security policy'});
    }
    const cmd=JSON.parse(options.body);
    if(cmd[0]==='GET') return Response.json({result:saved});
    if(cmd[0]==='SET' && !cmd[1].endsWith(':lock')) saved=cmd[2];
    return Response.json({result:'OK'});
  });
  const access=require('../lib/tokens');
  await assert.rejects(access(),/暂停/);
  await assert.rejects(access(),/稍后/);
  assert.equal(calls,1);
});
test('read_file extracts a video frame through MCP without changing shared credentials',{skip:!process.env.TEST_MP4},async t=>{
  const data=require('node:fs').readFileSync(process.env.TEST_MP4);
  const path='/课程/课件.mp4';
  const handler=require('../api/mcp');
  const fixed=process.env.BDPAN_ACCESS_TOKEN;
  process.env.BRIDGE_API_KEY='test-key';
  t.mock.method(global,'fetch',async(u,o)=>{
    const url=new URL(u);
    assert.equal(url.searchParams.get('access_token'),'mock');
    if(url.searchParams.get('method')==='list')return Response.json({list:[{server_filename:'课件.mp4',size:data.length,server_mtime:12,fs_id:42}]});
    if(url.searchParams.get('method')==='filemetas')return Response.json({list:[{dlink:'https://pan.baidu.com/mock'}]});
    const [start,end]=o.headers.Range.slice(6).split('-').map(Number);
    return new Response(data.subarray(start,end+1),{status:206,headers:{'Content-Range':'bytes '+start+'-'+end+'/'+data.length}});
  });
  for(const suffix of ['','#t=8','#audio=2','#audio=0,4']){
    let output;
    await handler({method:'POST',query:{at:'mock'},headers:{'x-api-key':'test-key'},body:{id:1,method:'tools/call',params:{name:'read_file',arguments:{path:path+suffix}}}},
      {status(){return this},setHeader(){},json(value){output=value.result}});
    assert.equal(output.isError,false,output.content[0].text);
    if(suffix.startsWith('#audio')){
      assert.equal(output.content[1].type,'audio');
      const wav=Buffer.from(output.content[1].data,'base64');
      assert.equal(wav.readUInt32LE(4),wav.length-8);
      assert.equal(wav.readUInt32LE(40),32000*(suffix.endsWith(',4')?4:20));
      continue;
    }
    assert.match(output.content[0].text,suffix?/8 秒/:/5 秒/);
    assert.equal(output.content[1].type,'image');
    assert.equal(process.env.BDPAN_ACCESS_TOKEN,fixed);
  }
});

test('standalone MP3 preview and seeking do not invoke transcription',{skip:!process.env.TEST_MP3},async t=>{
  const bytes=require('node:fs').readFileSync(process.env.TEST_MP3);
  const handler=require('../api/mcp');
  process.env.BRIDGE_API_KEY='test-key';
  t.mock.method(global,'fetch',async(url,options)=>{
    const u=new URL(url);
    assert.equal(u.hostname,'pan.baidu.com');
    if(u.searchParams.get('method')==='list')return Response.json({list:[{server_filename:'录音.mp3',size:bytes.length,server_mtime:1,fs_id:42}]});
    if(u.searchParams.get('method')==='filemetas')return Response.json({list:[{dlink:'https://pan.baidu.com/sample'}]});
    const [start,end]=options.headers.Range.slice(6).split('-').map(Number);
    return new Response(bytes.subarray(start,end+1),{status:206,headers:{'Content-Range':'bytes '+start+'-'+end+'/'+bytes.length}});
  });
  for(const [suffix,duration] of [['',20],['#audio=9,7',7]]){
    let out;
    const body={id:1,method:'tools/call',params:{name:'read_file',arguments:{path:'/音频/录音.mp3'+suffix}}};
    await handler({method:'POST',query:{at:'mock'},headers:{'x-api-key':'test-key'},body},
      {status(){return this},setHeader(){},json(r){out=r.result}});
    assert.equal(out.isError,false,out.content[0].text);
    assert.equal(out.content[1].mimeType,'audio/wav');
    const wav=Buffer.from(out.content[1].data,'base64');
    assert.equal(wav.readUInt32LE(40),duration*32000);
  }
});
