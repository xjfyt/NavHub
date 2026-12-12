# NavHub 桌面客户端

首次启动时，输入自托管首页的完整 HTTPS 地址，点击「连接并登录」。网页登录框可以关闭，再以访客身份使用。也可以直接选择 [GitHub Pages 演示站](https://xjfyt.github.io/NavHub/)，无需登录，刷新后恢复演示数据。

选择保存在本机。更换实例时点击右上角设置或按 `⌘/Ctrl + ,`。保存前会检测首页与同源的 `/auth/status`，检测失败时保留原设置。断网时也能打开设置并恢复演示地址。

## 使用标签页

首页始终固定在左上角，点开网站时在同一窗口创建标签页。右侧显示实际访问的域名，单击可复制网址，右侧箭头可用系统浏览器打开当前页面。点击标签数量能查看全部页面并关闭其他网站。滚动标签栏可浏览更多页面。

| 操作 | 快捷方式 |
| --- | --- |
| 回到导航桌面并保留其他页面 | 点击左上角 NavHub 或按 `⌘/Ctrl + T` |
| 切换上一个、下一个标签页 | `Ctrl + Shift + Tab`、`Ctrl + Tab` |
| 选择指定标签页 | `⌘/Ctrl + 1…8`，首页为 1。`⌘/Ctrl + 9` 选择最后一页 |
| 关闭网站，优先返回打开它的页面 | `⌘/Ctrl + W` 或鼠标中键 |
| 后退、前进、刷新 | `⌘/Ctrl + [`、`⌘/Ctrl + ]`、`⌘/Ctrl + R` |

每个实例有独立的持久浏览数据。切换地址会关闭全部网站标签页。切回时，服务端仍然有效的持久登录可继续使用。需要退出时，请先在网页中注销。清除当前实例数据会移除首页和网站的本地会话、站点存储和缓存。

在 App 内登录自建实例请使用密码。单点登录会提示切换到系统浏览器，浏览器会话暂不回传到 App。需要下载、摄像头、通用协议跳转或复杂弹窗的网站请使用系统浏览器。

最多同时打开 30 个网站标签页。只接受近期用户输入触发的普通网页弹窗。空白弹窗和向新窗口提交的表单不自动重放。

## 开发与测试

Node.js 22.12 或更高版本，在本目录运行。首次启动需获取 Electron 运行时。

```sh
npm ci
npm start
NAVHUB_DEBUG_URL=https://nav.example.org/ npm start
npm test
npm run test:desktop
npm run test:live
```

开发版使用已保存地址，其次读取 `NAVHUB_DEBUG_URL`，也可连接本机 HTTP 调试服务。发行版忽略此变量，只接受 HTTPS 实例。测试不会读取开发者日常浏览器的配置。

- `npm test` 运行共享地址用例、导航策略及 HTTP 检测测试。
- `npm run test:desktop` 在有图形界面的机器上启动真实 Electron，使用临时数据目录与两个本地站点。覆盖首屏、旧版登录入口、标签页切换与快捷键、导航分流、重定向、后退/前进、保留输入、HttpOnly Cookie 重启持久化、同域跨路径实例隔离、清除数据和离线恢复。
- `npm run test:live` 在新配置下访问演示站并测试连接。可用同一调试环境变量指定自建站。自建站应支持访客点击登录，测试会等待网页登录框出现。测试打包产物时传入可执行文件，例如 `npm run test:live -- dist/mac-arm64/NavHub.app/Contents/MacOS/NavHub`。该用例不登录账号。

## 打包

在对应系统中执行 `npm run dist`。打包配置覆盖 macOS DMG、Windows NSIS 和 Linux AppImage，输出到 `dist/`。Windows 与 Linux 便携包可在对应主机执行 `npm run dist -- --win zip --x64` 或 `npm run dist -- --linux zip --x64`，完整解压后启动 `NavHub.exe` 或 `navhub-desktop`。仅打包当前平台目录可用 `npm run pack`。macOS 本机试用可运行 `npm run dist:local` 生成临时签名 DMG，公开发布应另行配置 Developer ID 签名与公证。

## 结构和边界

本机工具栏及设置由 BrowserWindow 加载静态资源。远程网页在独立的 [WebContentsView](https://www.electronjs.org/docs/latest/api/web-contents-view) 中运行，无预加载脚本、Node 权限或通用原生桥。为兼容旧版自托管网页，仅在用户显式选择自建站并请求登录时，首次页面若仍带 `#navhub-login` 片段，会在隔离脚本环境中尝试一次点击访客登录入口。工具栏消息只接受本地页面的主框架。实例地址及视图角色决定独立的 [session 分区](https://www.electronjs.org/docs/latest/api/session#sessionfrompartitionpartition-options)。开发时应按 [Electron 安全指南](https://www.electronjs.org/docs/latest/tutorial/security) 检查版本、进程隔离和导航权限。
