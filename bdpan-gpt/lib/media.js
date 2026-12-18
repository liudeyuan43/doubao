const http=require('node:http');
const {randomUUID}=require('node:crypto');
const {promisify}=require('node:util');
const exec=promisify(require('node:child_process').execFile);
const {findFile,getDlink,refreshAccessToken}=require('./bdpan');

// Only expose bounded byte ranges to FFmpeg. Keep credentials out of process arguments.
async function clip(url,size,second,audio,duration=30,mp3=false) {
  const path='/'+randomUUID();
  let issue='',requests=0;
  let remaining=48*1024*1024;
  const server=http.createServer(async(req,res)=>{
    const match=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'bytes=0-');
    if(req.url!==path || !match) return res.writeHead(400).end();
    const start=Number(match[1]), end=Math.min(size-1,Number(match[2]||size-1),start+4194303);
    const length=end-start+1;
    if(length<=0 || length>remaining) return res.writeHead(416).end();
    remaining-=length;requests++;
    const controller=new AbortController();
    res.on('close',()=>controller.abort());
    try {
      const r=await fetch(url,{headers:{Range:'bytes='+start+'-'+end,'User-Agent':'pan.baidu.com',
        Referer:'https://pan.baidu.com/'},signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15500)])});
      const expected='bytes '+start+'-'+end+'/'+size;
      if(r.status!==206 || r.headers.get('content-range')!==expected) {
        issue='分段读取失败 HTTP '+r.status+(r.headers.get('content-type')?.includes('json')?' (JSON)':'');
        controller.abort();
        return res.writeHead(502).end();
      }
      res.writeHead(206,{'Content-Range':expected,'Content-Length':length,'Accept-Ranges':'bytes'});
      let n=0;
      for await (const part of r.body) {
        n+=part.length;
        if(n>length) throw Error();
        res.write(part);
      }
      res.end();
    } catch(e) { if(!res.destroyed)issue='分段读取中断 '+e.name; res.destroy(); }
  });
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
  try {
    const out=audio?['-vn','-t',String(duration),'-ac','1','-ar','16000','-map_metadata','-1','-bitexact','-f','wav']:
      ['-an','-frames:v','1','-vf','scale=min(1280\\,iw):-2','-c:v','mjpeg','-f','image2pipe'];
    const {stdout}=await exec(process.env.FFMPEG_PATH||require('ffmpeg-static'),
      ['-nostdin','-v','error','-threads','2','-protocol_whitelist','http,tcp','-f',mp3?'mp3':'mov',
       '-ss',String(second),'-i','http://127.0.0.1:'+server.address().port+path,...out,'pipe:1'],
      {timeout:24500,maxBuffer:2097152,encoding:'buffer',env:{PATH:process.env.PATH}});
    if(stdout.length<100) throw Error();
    // A non-seekable WAV muxer emits unknown sizes. Finalize the bounded PCM clip.
    if(audio){
      const data=stdout.indexOf('data',12);
      if(data<12||data>100||stdout.toString('ascii',0,4)!=='RIFF') throw Error('WAV');
      stdout.writeUInt32LE(stdout.length-8,4);
      stdout.writeUInt32LE(stdout.length-data-8,data+4);
    }
    return stdout;
  } catch(e) {
    if(e.code==='ENOENT'||e.code==='EACCES'||e.code==='MODULE_NOT_FOUND') throw Error('视频组件不可用 '+e.code);
    throw Error(issue||'视频提取失败，已请求 '+requests+' 段，状态 '+(e.killed?'超时':e.code||'无画面'));
  }
  finally {server.close();server.closeAllConnections();}
}
async function media({path,second=0,duration=20},audio=false) {
  if(process.env.VERCEL_ENV && process.env.VERCEL_ENV!=='production') throw Error('预览环境已禁用视频');
  const mp3=audio==='listen' && typeof path==='string' && /^\/.*\.mp3$/i.test(path);
  if(typeof path!=='string'||(!mp3&&!/^\/.*\.(mp4|mov|m4v)$/i.test(path))||!Number.isSafeInteger(second)||second<0)
    throw Error('需要 MP4/MOV/M4V 绝对路径和非负整数秒数');
  const listen=audio==='listen';
  if(listen && (!Number.isInteger(duration)||duration<1||duration>20)) throw Error('原声片段长度须在 1 到 20 秒之间');
  if(audio && !listen && (process.env.ENABLE_TRANSCRIPTION!=='yes'||!process.env.OPENAI_API_KEY))
    throw Error('尚未启用外部付费转录');
  const hit=await findFile(path);
  const url=new URL(await getDlink(hit.fsId));
  if(url.protocol!=='https:'||!/(^|\.)(baidu\.com|baidupcs\.com)$/i.test(url.hostname)) throw Error('下载域名未验证');
  url.searchParams.set('access_token',await refreshAccessToken());
  const buf=await clip(url,hit.size,second,audio,listen?duration:30,mp3);
  if(listen) {
    const length=buf.readUInt32LE(buf.indexOf('data',12)+4)/32000;
    return [{type:'text',text:'原声，起点 '+second+' 秒，时长 '+length.toFixed(2)+' 秒。'},
      {type:'audio',mimeType:'audio/wav',data:buf.toString('base64')}];
  }
  if(!audio) return [{type:'image',mimeType:'image/jpeg',data:buf.toString('base64')}];
  const form=new FormData();
  form.append('file',new Blob([buf],{type:'audio/wav'}),'clip.wav');
  form.append('model','whisper-1');
  form.append('language','zh');
  form.append('response_format','srt');
  const r=await fetch('https://api.openai.com/v1/audio/transcriptions',{method:'POST',body:form,
    headers:{Authorization:'Bearer '+process.env.OPENAI_API_KEY},signal:AbortSignal.timeout(20000),redirect:'error'});
  if(!r.ok) throw Error('转录请求失败 HTTP '+r.status);
  return '起点为视频第 '+second+' 秒，以下字幕时间相对此起点计算。\n'+await r.text();
}
module.exports={clip,media};
