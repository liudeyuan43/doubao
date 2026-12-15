# 比价助手

[打开本地报价本](https://liudeyuan43.github.io/doubao/) · [首次部署指引](https://liudeyuan43.github.io/doubao/prototype-api.html)

## 保留原有的本地报价

打开 `index.html`，点「＋ 录一条报价」，填写商品名、平台、到手价和运费。同一名称下按到手价加运费排序，也可查看性价比和好评率。继续使用原来的浏览器和 GitHub Pages 地址可以读到已有记录。记录保存在这个域名的浏览器本地存储中，换域名或设备不会自动同步。清除网站数据会删除记录。

## 部署拼多多查价

GitHub Pages 托管静态文件。服务端函数位于 `api/search.js`，需部署到可运行 Node.js 的环境。查询时不需要打开购物 App 或使用无障碍权限。适合个人自用，访问码持有者都可以使用同一份接口额度。

1. 用浏览器打开[首次部署指引](https://liudeyuan43.github.io/doubao/prototype-api.html)，复制随机生成的比价访问码，存入密码管理器。不要公开分享。这个页面不会保存访问码。
2. 在 [Vercel 导入仓库](https://vercel.com/new/import?s=https%3A%2F%2Fgithub.com%2Fliudeyuan43%2Fdoubao)，使用根目录和 Other 预设。不需要自行搭建端口。部署前在 Environment Variables 填下列值。已有项目时在 Settings 中修改 Production 环境变量，再重新部署。
3. 打开部署成功的正式 HTTPS 域名，点「拼多多查价」，输入访问码后查询“键盘”。安卓体验版 2.4.0 可在「多多进宝 → 连接」填同一个域名和访问码，验证时会查询“键盘”。客户端只需要这两项。
4. 价格按多多进宝本次返回的拼单起价排序。仅返回联盟可查商品，部分链接无法查询，不能保证所有商品都参与。核对具体型号、规格、优惠和运费后再记账。查询失败时显示错误或空结果。

| Vercel 变量 | 内容 |
| --- | --- |
| `PDD_CLIENT_ID` | 拼多多开放平台应用编号 |
| `PDD_CLIENT_SECRET` | 对应应用密钥，仅配置在服务端，建议设为 Sensitive |
| `BIJIA_TOKEN` | 本项目独立生成的访问码，使用 `bj_` 开头的随机值，建议设为 Sensitive |
| `PDD_PID` | 已有的推广位 ID，按账号要求配置，无需时可先不填 |

不要将应用密钥填入手机、网页、网址、源代码或聊天。访问码泄露后请在 Vercel 更新变量并重新部署，再更新手机设置。使用 GitHub Pages 重新生成访问码不会自动修改 Vercel 配置。

## 协议与检查

- 网页或安卓端向部署域名的 `POST /api/search` 提交 JSON 请求体 `{"q":"键盘"}`，携带 `Authorization: Bearer <比价访问码>`。服务端只调用 `pdd.ddk.goods.search`，不跟随用户链接，不返回上游原始错误。单实例限制每分钟 40 次查询。如供多人使用，需另行配置账号认证和集中限流。
- 成功时返回 `ok`、`count` 和 `items`，商品含 `title`、`shop`、`group` 及可选 `single`。金额为整数分，分别代表最低拼单价、最低单买价。不推断包邮、券后实付、售后或好评率。
- 401 请核对访问码。503 请检查访问码环境变量。502 请根据提示核对应用状态、接口权限、推广位或网关连通性。网关可达性及应用权限需用部署环境验证。
- 使用 Node.js 22 执行 `npm test`。测试使用合成数据与模拟网关，不调用真实商家。开发时可用 `vercel dev`。
