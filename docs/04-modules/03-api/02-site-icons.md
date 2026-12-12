# 站点图标与自动获取

> **对应代码**
> - `frontend/src/hooks/useSiteIcons.ts` — 站点识别、选择和请求取消
> - `frontend/src/components/add-icon-modal/` — 来源切换、候选预览和图库搜索
> - `frontend/src/utils/brandIcons.ts` — 本地品牌与域名匹配
> - `frontend/src/components/SiteImage.tsx` — 磁贴、文件夹和搜索结果的破图回退
> - `backend/src/handlers/favicon.rs` — 查询、缓存和图片代理
> - `backend/src/handlers/favicon/fetch.rs` — 站点发现、地址校验和图片筛选
>
> **维护提示** — 修改品牌清单、图标来源、代理参数、网络限制或缓存策略时更新
> **最后验证** — 2026-12-12

## 一、添加与编辑

添加图标时焦点落在链接输入框。输入 `github.com` 会补全 HTTPS，从本地品牌库取出 GitHub 图标和名称。手动填写的名称会保留。

- 对未收录站点，输入停顿 320 毫秒后开始查找。只发送协议、主机和端口。导航链接本身保留路径、查询参数和片段。
- 切换站点、来源或关闭弹窗时会取消旧请求。修改同站点路径不重新请求。已选择的候选优先，预览加载失败则选下一张可用图片。
- 直接按回车保存时，如果搜索尚未完成且没有手写字符，会保存本站的自动图标代理地址。下次渲染时由代理返回可用图片。
- 点击「从网站获取」可以查看站点提供的其他候选。查找失败可使用「图标库」里的本地品牌，按名称、站点地址或别名搜索。远程图库清单仅管理员可见。
- 旧版已保存的上传图、字符、内置图标和外站图片无需迁移。图片失效时，磁贴、文件夹和搜索结果优先显示匹配的本地品牌，再回退到字符。不会批量改写既有布局或图标。

## 二、接口与缓存

下表的两个接口均使用 GET。推荐调用者只传站点源，可省略协议，默认 HTTPS。参数 `domain` 是 `url` 的兼容别名。

| 接口 | 结果 |
| --- | --- |
| `/api/favicon/search?url=www.rust-lang.org` | JSON 数组，最多四个 `{url, source}` 对象。无结果时返回空数组 |
| `/api/favicon?url=www.rust-lang.org&sz=128` | 最佳图片。无结果时返回短时缓存的首字母 SVG |
| 搜索返回的含 `asset` 参数的代理地址 | 优先按文件 SHA-256 匹配候选。重新发现后若站点已替换文件，回退到当前最佳图片 |

`sz` 默认 64，允许 16、32、64、128、256，其他值取最接近的一档。它用于第三方尺寸偏好和缓存分组，站点原图不会被强制缩放。客户端应直接保存搜索返回的相对地址。

Redis 使用 `favicon:v2:` 前缀。缓存按站点源、尺寸和网络策略隔离。成功结果缓存 24 小时，空结果缓存 15 秒。更改配置或升级后无需清空旧 Redis 数据。缓存失效时同进程相同站点和尺寸的请求共用抓取结果。

## 三、发现顺序与边界

服务端并行读取根页和 `/favicon.ico`。根据跳转后的页面地址及 `<base>` 解析图标链接，支持跨域 CDN、触屏图标、SVG 和多分辨率图标。

1. 根页最多读取 384 KiB。每条抓取链最多跟随三次重定向，连接前校验实际 DNS 地址或 IP 字面量。单张图最多 3 MiB。
2. 按图片内容筛选，排除误返回的 HTML，按 SVG 和实际分辨率排序，再去重。浏览器从 NavHub 自身获取图片。图片响应使用沙箱策略并禁止 MIME 嗅探。
3. 普通公网域名在本站没有找到图标时，可回退到 DuckDuckGo 和 Google 图标服务，仅发送域名。IP 地址、非默认端口和常见本地域名不走该回退。
4. 默认拒绝私网地址。仅在可信的内部部署中按需开启 `app.favicon_allow_private_targets`。开启后会关闭第三方图标回退。环回、链路本地等地址仍被拒绝。此配置不改变 TLS 校验设置。

## 四、排查与验证

在本机运行后端后，用实际服务端口替换下例的 8088。检查第一条命令返回的地址能否直接获取图片。空数组通常表示站点未提供可识别图片或网络请求失败。HTTP 400 时检查网址、DNS 与私网限制。HTTP 503 时稍后重试。

```sh
curl -fsS --get http://127.0.0.1:8088/api/favicon/search --data-urlencode 'url=https://www.rust-lang.org'
curl -fsS -D - -o /dev/null 'http://127.0.0.1:8088/api/favicon?url=www.rust-lang.org&sz=128'
```

离线测试与可选联网验证均可在仓库根目录执行。最后一条命令会请求百度、GitHub、Rust 官网和 MDN，结果受运行环境的外网访问条件影响。

```sh
(cd frontend && npx vitest run src/utils/iconSources.test.ts)
(cd backend && cargo test --locked handlers::favicon)
(cd backend && cargo test --locked live_site_icons -- --ignored --nocapture)
```
