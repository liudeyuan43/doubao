// 百度网盘只读 MCP 服务器（Streamable HTTP，无状态）
// 给 ChatGPT 自定义连接器用：URL 形如 /api/mcp?key=<BRIDGE_API_KEY>
const { listDir, findFile, getDlink, downloadFile } = require('../lib/bdpan');
const { extractText } = require('../lib/extract');

const SERVER_INFO = { name: 'baidu-pan-reader', version: '1.2.1' };
const DEFAULT_PROTOCOL = '2025-06-18';
const MAX_CHARS = 20000;

const {media}=require('../lib/media');
const TOOLS = [
  ...['video_frame','transcribe_clip'].map(name=>({name,
    description:name==='video_frame'?'按秒提取一张课程画面，支持 MP4/MOV/M4V。':
      '向 OpenAI 付费 API 发送从指定秒数起最多 30 秒的课程音频转中文字幕。仅在用户明确同意外部处理和费用后调用。',
    inputSchema:{type:'object',properties:{path:{type:'string'},second:{type:'integer',minimum:0}},required:['path','second']}
  })),
  {
    name: 'list_files',
    description:
      '列出百度网盘某个目录下的文件和文件夹（只读）。dir 用绝对路径，根目录写 "/"。返回每行的：名称 | 类型(dir/file) | 大小 | 绝对路径。',
    inputSchema: {
      type: 'object',
      properties: {
        dir: { type: 'string', description: '目录绝对路径，例如 "/" 或 "/术数资料"' },
      },
      required: [],
    },
  },
  {
    name: 'read_file',
    description:
      '读取百度网盘里某个文件的正文（只读）。支持 txt/md/json/csv/log/html/xml/yaml/pdf/docx/srt/vtt。MP3 直接读取前 20 秒原声，或在路径末尾加 #audio=45,15 读取第 45 秒起的 15 秒原声。MP4/MOV/M4V 默认读取第 5 秒的画面，可在视频路径末尾加 #t=30 选择秒数，或 #audio=30 读取从第 30 秒开始的最多 20 秒原声，不调用付费转录。path 必须是绝对路径。',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '文件绝对路径，例如 "/笔记/六壬.txt"' },
      },
      required: ['path'],
    },
  },
];

function fmtSize(n) {
  if (!n) return '0B';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i += 1;
  }
  return v.toFixed(i === 0 ? 0 : 1) + u[i];
}

async function toolListFiles(args) {
  const dir = (args && args.dir) || '/';
  const items = await listDir(dir);
  if (!items.length) return '目录为空：' + dir;
  const lines = items
    .slice(0, 300)
    .map((it) => it.name + ' | ' + (it.isDir ? 'dir' : 'file') + ' | ' + (it.isDir ? '-' : fmtSize(it.size)) + ' | ' + it.path);
  const head = '目录 ' + dir + ' 共 ' + items.length + ' 项（最多显示 300 项）：';
  return head + '\n' + lines.join('\n');
}

async function toolReadFile(args) {
  const path = args && args.path;
  if (!path) throw new Error('缺少参数 path');
  const sound=typeof path==='string'&&path.match(/^(\/.*\.(?:mp4|m4v|mov|mp3))#audio=(\d{1,7})(?:,(\d{1,2}))?$/i);
  if(sound) return media({path:sound[1],second:Number(sound[2]),duration:Number(sound[3]??20)},'listen');
  if(typeof path==='string' && /\.mp3$/i.test(path)) return media({path},'listen');
  const video=typeof path==='string'&&path.match(/^(\/.*\.(?:mp4|m4v|mov))(?:#t=(\d{1,7}))?$/i);
  if(video) {
    const second=Number(video[2]??5);
    const out=await media({path:video[1],second});
    return [{type:'text',text:'已提取第 '+second+' 秒的 JPEG 画面'}, ...out];
  }
  const hit = await findFile(path);
  if(hit.size>25*1024*1024) throw Error("文档上限 25 MB，视频请用视频工具");
  const dlink = await getDlink(hit.fsId);
  const buf = await downloadFile(dlink);
  let text = await extractText(buf, hit.name);
  text = (text || '').replace(/\u0000/g, '').trim();
  if (!text) return '文件读取成功但没有可提取的文字（可能是扫描版或二进制）。路径：' + path;
  const truncated = text.length > MAX_CHARS;
  const body = truncated ? text.slice(0, MAX_CHARS) : text;
  return (
    '文件：' + path + '\n大小：' + fmtSize(hit.size) + '\n正文' + (truncated ? '（前 ' + MAX_CHARS + ' 字，已截断）' : '') + '：\n' + body
  );
}

const HANDLERS = {
  video_frame: args=>media(args),
  transcribe_clip: args=>media(args,true),
  list_files: toolListFiles,
  read_file: toolReadFile,
};

function authOk(req) {
  const expect = process.env.BRIDGE_API_KEY;
  if (!expect) return { ok: false, msg: '服务端缺少 BRIDGE_API_KEY' };
  const fromQuery = (req.query && (req.query.key || req.query.api_key)) || '';
  const fromHeader = (req.query && req.query.__headerKey) || '';
  const got = String(fromQuery || fromHeader || '');
  if (got !== expect) return { ok: false, msg: 'key 不正确' };
  return { ok: true };
}

function jsonRpcResult(id, result) {
  return { jsonrpc: '2.0', id: id === undefined ? null : id, result };
}

function jsonRpcError(id, code, message) {
  return { jsonrpc: '2.0', id: id === undefined ? null : id, error: { code, message } };
}

async function handleOne(msg) {
  const id = msg.id;
  const method = msg.method;

  if (method === 'initialize') {
    const asked = msg.params && msg.params.protocolVersion;
    const version = typeof asked === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : DEFAULT_PROTOCOL;
    return jsonRpcResult(id, {
      protocolVersion: version,
      capabilities: { tools: { listChanged: false } },
      serverInfo: SERVER_INFO,
      instructions: '这是用户个人百度网盘的只读接口。先用 list_files 逐步定位目录，再用 read_file 读正文；不要编造文件内容。',
    });
  }

  if (method === 'ping') return jsonRpcResult(id, {});

  if (method === 'tools/list') return jsonRpcResult(id, { tools: TOOLS });

  if (method === 'tools/call') {
    const name = msg.params && msg.params.name;
    const args = (msg.params && msg.params.arguments) || {};
    const fn = Object.hasOwn(HANDLERS,name) && HANDLERS[name];
    if (!fn) return jsonRpcError(id, -32602, '未知工具：' + name);
    try {
      const text = await fn(args);
      return jsonRpcResult(id, { content: Array.isArray(text)?text:[{ type: 'text', text }], isError: false });
    } catch (e) {
      return jsonRpcResult(id, {
        content: [{ type: 'text', text: '调用失败：' + (e && e.message ? e.message : String(e)) }],
        isError: true,
      });
    }
  }

  if (method === 'resources/list') return jsonRpcResult(id, { resources: [] });
  if (method === 'prompts/list') return jsonRpcResult(id, { prompts: [] });

  if (typeof method === 'string' && method.startsWith('notifications/')) return null;

  return jsonRpcError(id, -32601, '不支持的方法：' + method);
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method === 'GET') {
    res.status(405).json(jsonRpcError(null, -32000, '该 MCP 服务器不支持 SSE 长连接，请用 POST'));
    return;
  }

  if (req.method === 'DELETE') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json(jsonRpcError(null, -32000, '只接受 POST'));
    return;
  }

  const headerKey = req.headers['x-api-key'];
  const a = authOk({ query: Object.assign({}, req.query || {}, { __headerKey: headerKey }) });
  if (!a.ok) {
    res.status(401).json(jsonRpcError(null, -32001, a.msg));
    return;
  }

  // Keep the existing fallback isolated to the authenticated request.
  const token=require('../lib/tokens');
  return token.withRequest(req.query?.at,()=>respond(req,res));
};
async function respond(req,res){
  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch (e) {
      body = null;
    }
  }
  if (!body) {
    res.status(400).json(jsonRpcError(null, -32700, '请求体不是合法 JSON'));
    return;
  }

  try {
    if (Array.isArray(body)) {
      const out = [];
      for (const m of body) {
        const r = await handleOne(m);
        if (r) out.push(r);
      }
      if (!out.length) {
        res.status(202).end();
        return;
      }
      res.status(200).json(out);
      return;
    }

    const r = await handleOne(body);
    if (!r) {
      res.status(202).end();
      return;
    }
    res.status(200).json(r);
  } catch (e) {
    res.status(500).json(jsonRpcError(body && body.id, -32603, '服务器错误：' + (e && e.message ? e.message : String(e))));
  }
};
