# 百度网盘只读插件 1.2

生产域名为 doubao-bdpan-gpt.vercel.app。BDPAN_API_KEY、BDPAN_SECRET_KEY、BRIDGE_API_KEY 必须由项目提供。关联专用私有 Vercel Blob，自动提供 BLOB_READ_WRITE_TOKEN。该路径使用加密记录与 ETag 条件更新，忽略旧的 BDPAN_REFRESH_TOKEN。不要将生产密钥交给不受信任的预览代码。设置固定 BDPAN_ACCESS_TOKEN 将优先使用固定值。

通过已认证的 list_files 首次调用取得限时绑定链接。只允许项目本人打开，请勿转发。确认页面域名和百度授权范围，使用同一浏览器完成回调。服务端保存加密授权，不展示令牌。开始后如取消请等十分钟再获取新链接。若百度临时限制，暂停十五分钟。仅在不配置 Blob 时才使用旧版 Redis 方案。

刷新 ChatGPT 工具列表后，先用 list_files 与 read_file 验证文档或字幕，再用 video_frame 取 MP4/MOV/M4V 的第 5 秒截图。百度下载端必须支持精确范围请求。每次请求上限 48 MiB。付费转录默认关闭。仅在同意将音频交给 OpenAI 付费接口时才设置 ENABLE_TRANSCRIPTION=yes 和 OPENAI_API_KEY。每次最多提取 30 秒。没有自动批量转录。

本地运行 node --test。设置 TEST_MP4 为自制的至少 33 秒且包含音轨的 MP4 文件路径和 FFMPEG_PATH 为本机 FFmpeg 路径可包含视频测试。

已连接的 read_file 支持视频路径。末尾添加 #t=10 读取第 10 秒画面，添加 #audio=10,15 读取第 10 秒起的 15 秒单声道 WAV，最长 20 秒。由当前对话读取，未调用外部付费转录。音频和画面片段不写入存储。

独立 MP3 可直接读取开头 20 秒或使用 #audio=45,15 从第 45 秒起试听 15 秒。可变码率的时间点可能有轻微偏差。运行测试可另设 TEST_MP3 指向一段至少 21 秒的 MP3。
