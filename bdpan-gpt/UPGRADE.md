# 百度网盘只读插件 1.1 试运行

本分支尚未连接真实网盘。保留原来的项目目录 bdpan-gpt。使用 Node 22 或更新版本，安装依赖时允许 ffmpeg-static 下载对应平台的执行文件。不要把生产密钥配置给预览部署。

1. 在 Vercel 的生产环境保留 BDPAN_API_KEY、BDPAN_SECRET_KEY、BRIDGE_API_KEY。准备专用的持久化 Upstash Redis，禁止主动淘汰授权记录。通过 Vercel Marketplace 连接到生产环境即可自动使用 KV_REST_API_URL 和 KV_REST_API_TOKEN。也可以在生产环境手动设置 UPSTASH_REDIS_REST_URL 和 UPSTASH_REDIS_REST_TOKEN（读写令牌）。服务端只写授权缓存和锁，网盘保持只读。存储不可用时不消耗刷新令牌。
2. 旧授权已经失效时，在自己的原生产域名访问 /api/auth，按回调页提示把新值直接填入生产环境 BDPAN_REFRESH_TOKEN。避免旧版服务使用新令牌。新令牌与新版代码一起上线，停止旧实例接收请求。请勿将密钥发到聊天或提交到仓库。若存在旧缓存丢失、密钥变更或百度刷新成功但 Redis 未写入等情况，请重新授权。
3. 部署后刷新 ChatGPT 的工具列表，先用 list_files 测试授权，再读一个小型文档或 SRT/VTT 字幕。原版 read_file 仍只返回前两万字。视频工具仅用于受信任的本人课程，支持 MP4、MOV、M4V。先用 video_frame 取第 5 秒的 JPEG。百度下载端必须支持精确的 HTTP Range，单次最多请求 48 MiB，超限、网络过慢或运行环境不能执行 FFmpeg 时会失败。工具不自动遍历整个网盘。
4. 可选的 transcribe_clip 每次最多截取 30 秒。只有同意把音频发送给 OpenAI 付费接口后，才在生产环境配置 ENABLE_TRANSCRIPTION=yes 和 OPENAI_API_KEY。字幕时间相对片段开头。默认关闭，启用前请限制调用权限和预算。请勿将带 key 的连接地址公开。没有设置自动研习或后台批量转录。
5. 本地验证可运行 node --test。另设 TEST_MP4 为自制的至少 33 秒、含音轨的 MP4 路径，并设 FFMPEG_PATH 为本机 FFmpeg 的路径，即可执行分段测试。测试使用模拟网络。

如生产环境设置了 BDPAN_ACCESS_TOKEN，将优先使用该固定令牌，不执行自动刷新。启用自动轮换前请移除固定令牌。遇百度临时限制时插件暂停刷新 15 分钟，实际恢复时间由百度决定。预览环境不使用网盘授权。
