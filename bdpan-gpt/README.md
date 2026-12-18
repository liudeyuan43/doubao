# 个人网盘阅读桥（百度网盘 → ChatGPT）

给自己的自定义 GPT 用：读你本人授权范围内的百度网盘文档，抽取正文给 GPT 分析。

## 一、整体流程

```
ChatGPT 自定义 GPT（Action）
        ↓ 带 X-API-KEY
你的 Vercel 服务
        ↓ 用 refresh_token 换 access_token
百度网盘开放平台 API
```

## 二、目录结构

```
bdpan-gpt/
├── api/
│   ├── auth.js       # 访问 /api/auth 跳去百度授权
│   ├── callback.js   # 百度回调，显示 refresh_token
│   ├── list.js       # 列目录
│   └── read.js       # 读文件正文
├── lib/
│   ├── bdpan.js      # token 刷新、列目录、取直链、下载
│   ├── extract.js    # txt/pdf/docx 抽文本
│   └── authCheck.js  # 校验 X-API-KEY
├── openapi.yaml      # 贴到 GPT Action 里的 schema
├── package.json
└── vercel.json
```

## 三、部署步骤

1. 部署前先把 `openapi.yaml` 里的 `servers.url` 改成你的域名（部署后才知道）。
2. 到 Vercel 新建项目，导入这个文件夹（或推到 GitHub 再导入）。
3. 在 Vercel 项目的 Environment Variables 里加：

| 变量名 | 值 |
|---|---|
| `BDPAN_API_KEY` | 百度网盘开放平台应用的 AppKey（client_id） |
| `BDPAN_SECRET_KEY` | 应用的 SecretKey（client_secret） |
| `BRIDGE_API_KEY` | 自己随便定一串长密码，比如 32 位随机字符，GPT 调用时用 |

4. 部署完先访问 `https://你的域名/api/auth`，在百度页面登录并同意授权。
5. 跳到 `/api/callback` 后会显示一串 `refresh_token`，复制，回到 Vercel 添加第四个变量：

| 变量名 | 值 |
|---|---|
| `BDPAN_REFRESH_TOKEN` | 刚才复制的那串 |

6. 重新部署一次（Redeploy），token 才会生效。

## 四、自测

列目录（把 `<KEY>` 换成 BRIDGE_API_KEY）：

```
https://你的域名/api/list?dir=/&X-API-KEY=<KEY>
```

读文件：

```
https://你的域名/api/read?path=/资料/测试.txt&X-API-KEY=<KEY>
```

> 注意：测试时 `X-API-KEY` 要放在请求头里，浏览器直接打开会把参数当查询串，服务端读的是 header，所以测试建议用 curl 或 Postman。

```bash
curl -H "X-API-KEY: 你的BRIDGE_API_KEY" "https://你的域名/api/list?dir=/"
```

## 五、配到 ChatGPT

1. 需要 ChatGPT Plus / Pro，进入「我的 GPT」→ 创建新 GPT
2. 在 Configure → Actions → 导入 `openapi.yaml`
3. Authentication 选 **API Key**，类型 **Custom header**，名字填 `X-API-KEY`，值填 `BRIDGE_API_KEY`
4. 保存后在对话里说「列出我网盘根目录」测试

## 六、注意

- 服务端只处理 25MB 以内的文件，正文超过 4 万字符会截断
- 支持 txt / md / csv / pdf / docx；`.doc` 老格式不支持
- 百度网盘接口有频率限制，别高频批量遍历
- `refresh_token` 等于你网盘的钥匙，只放环境变量，不要提交到 Git
- 百度网盘会校验下载请求头，代码里已经带了 `User-Agent: pan.baidu.com`
