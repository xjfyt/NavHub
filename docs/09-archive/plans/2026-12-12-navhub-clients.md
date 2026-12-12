# NavHub 桌面与移动客户端实施计划

> **对应代码**
> - `frontend/src/components/Shell.tsx`、`SearchBar.tsx`、`frontend/src/widgets/` — 导航入口
> - `extension/links.mjs`、`extension/links.test.mjs` — 入口地址校验与收藏草稿
> - `frontend/src/LoginScreen.tsx`、`frontend/src/utils/ssoSilent.ts`、`backend/src/routes.rs` — 登录与回调
>
> **维护提示** — 以下为待实施方案。各平台通过验收后，将实际行为和发布方法写入模块与部署文档。
>
> **最后验证** — 2026-12-12，工作区源码、线上访客页、Android 真机网络及工具链

## 一、可行性和验证范围

建议先交付可在安卓平板试用的版本。保留现有 React 导航桌面和 Rust 服务，由客户端负责实例选择、网页窗口、返回操作和系统集成。网页部署更新后，客户端直接加载新页面。普通浏览器及扩展保持现有行为。

| 本次检查 | 结果 | 还需验证 |
|---|---|---|
| [GitHub Pages](https://xjfyt.github.io/NavHub/) | Mac 和安卓平板访问首页均为 HTTP 200。静态演示只有访客和模拟数据 | 首装提示清晰，演示模式不请求登录接口 |
| 自托管调试实例 | 两端首页和 `/auth/status` 均为 200，返回的配置允许密码登录和 SSO | 在客户端内登录、退出、过期、切换实例 |
| 安卓真机 | 小米平板已授权 ADB，Android 17、API 37、arm64、WebView 157、2272 × 3408、400 dpi | 原生 WebView、返回手势、软键盘与分屏 |
| Edge 浏览器 | 在 390、909、1363、1440 CSS 像素宽度加载两站，首页未发现整页横向溢出。演示站平板尺寸下点按 Dock 会打开新页，目标由测试页替代 | 真实外站兼容性、触控拖动、菜单和弹窗 |
| 本机环境 | 可用 JDK 17、Android SDK 35、Xcode 与 iPhone/iPad 模拟器、Rust 和 Node。扩展的 3 项链接测试通过 | 确定构建目标后补齐 SDK，另验 Windows、Linux 和 iOS 真机 |

真机测试只发起未登录的 HTTPS 请求。尚未安装客户端，也未验证任何账号。演示站的能力边界见[部署说明](../../07-deployment/05-pages.md)。

## 二、用户操作与默认行为

1. **首次打开**。发行版进入 [GitHub Pages 演示](https://xjfyt.github.io/NavHub/)，标注「演示 · 数据不保存」，提供「连接自己的 NavHub」。调试版可从本机未提交的构建配置指定自建地址。已有的本机选择优先，发行包不含个人调试域名。
2. **修改地址**。客户端提供始终可达的设置入口，支持测试连接、保存、恢复演示和清除站点数据。保存完整路径，尤其是 `/NavHub/`。沿用扩展的地址校验用例，默认 HTTPS，拒绝内嵌凭证、查询和片段。仅调试版按需放行回环 HTTP。自建服务首版以站点根路径为基线，现有 `/auth` 与 `/api` 使用根路径。
3. **测试与恢复**。演示站只测首页。自建站检测首页与同源的 `/auth/status`，区分断网、TLS 错误、需要认证和地址不匹配。跨域重定向须展示目标并确认。测试失败保留旧配置。启动失败仍可重试、修改或手动恢复演示，禁止自动把自建请求转发到公共站。
4. **打开网页**。NavHub 首页常驻。点图标、Dock、文件夹、启动器、搜索结果、小组件或服务入口时，普通 HTTPS 网页默认在 App 内独立浏览页打开。手机全屏，平板先用全屏，桌面用同一应用的子窗口。显示真实域名，提供后退、前进、刷新、关闭、复制链接、在系统浏览器打开。返回先走网页历史，到首屏后再关闭，恢复原分类、滚动位置和搜索状态。
5. **特殊情况**。明确配置的内嵌预览可保留，预览失败提供「在应用内打开」。HTTP 内网服务单列兼容测试，平台阻止明文时提示原因并允许手动选择外部浏览器。下载、支付、电话和邮件按类型提示，用户确认后交给系统。拦截危险协议和未经用户触发的弹窗。第三方站点拒绝嵌入式浏览器时保留外部打开入口。

## 三、实现路径

| 建议目录 | 技术选择 | 关键任务 |
|---|---|---|
| `clients/shared/` | 共用 JSON 测试样例、导航规则和本地测试网页 | 定义输入 URL、来源、页面类型、用户手势和预期动作，各端执行相同用例 |
| `clients/android/` | Kotlin + [Android WebView](https://developer.android.com/develop/ui/views/layout/webapps/webview) | WebViewClient 处理主框架导航，[WebChromeClient.onCreateWindow](https://developer.android.com/reference/android/webkit/WebChromeClient#onCreateWindow(android.webkit.WebView,%20boolean,%20boolean,%20android.os.Message)) 接管新窗口，接入系统返回 |
| `clients/desktop/` | Tauri 2 + Rust，先 macOS，再 Windows 和 Linux | 用 [on_navigation 和 on_new_window](https://docs.rs/tauri/latest/tauri/webview/struct.WebviewWindowBuilder.html#method.on_new_window) 管理页面，按[各平台内核](https://v2.tauri.app/reference/webview-versions/)独立验证 |
| `clients/ios/` | SwiftUI + WKWebView，支持 iPhone 和 iPad | [WKNavigationDelegate](https://developer.apple.com/documentation/webkit/wknavigationdelegate) 处理导航，[WKUIDelegate](https://developer.apple.com/documentation/webkit/wkuidelegate) 处理新窗口，适配安全区、侧滑返回和分屏 |

三端共用远程页面与行为测试，分别实现系统窗口回调。代价是需要维护三套小型客户端工程。优先实测当前版本与旧实例，无须先升级服务端。若某个入口无法稳定捕获，再在 React 侧提取共享打开函数并保留普通浏览器回退。

### 1、导航分流

- 首页内的应用路由、静态资源、子框架、表单和认证请求保持原语义。仅对用户触发的主框架网页跳转及新窗口做分流。区分同源应用路由和普通网页，演示站还需匹配路径边界。
- 覆盖 `window.open`、`target="_blank"`、`location.assign` 和 `location.href`。新窗口初始地址可能为空，等待首个实际导航后再判断。表单提交不得改写为 GET。子页中的普通跳转使用该页历史，限制嵌套弹窗数量。
- 访问外站用顶层 WebView，避免受到 iframe 嵌入策略限制。调试时用本地测试站覆盖禁止 iframe 的页面、重定向、弹窗及异常协议。

### 2、登录和数据边界

- 第一版优先让自建实例在原域完成密码登录，由 WebView 管理会话。验证重启后在服务端会话有效期内保持登录，退出后不恢复旧快照。禁止复制系统浏览器 Cookie 或记录令牌。
- 单点登录独立验收。现有 `/auth/login` 与 `/auth/callback` 以浏览器会话为基础。按 [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252.html#section-8.12) 使用系统授权会话，先验证用户取消、回调和静默续期。系统授权成功不能直接视为 WebView 已登录。若需后端配合，设计绑定实例和本次请求的短时单用凭据，验证 state 和 PKCE 后在原域建立会话，拒绝重放。旧实例保留密码或外部浏览器路径。仅启用 SSO 的实例须等此流程通过。
- 客户端设置与远程内容分离。不给远程页面开放原生命令、文件系统或通用 JS 桥，桌面端按 [Tauri 权限边界](https://v2.tauri.app/security/capabilities/) 限制本地设置页。证书错误停止加载。切换实例时关闭旧页面、取消待处理授权，按实例隔离存储。平台无法隔离时，切换前提示并清除旧数据，特别测试同域不同路径。

## 四、实施顺序与验收

按一名熟悉相关工具链的开发者串行投入估算，第一阶段后按实测调整。人日不含审核等待、证书申请和第三方站点单独适配。

| 阶段 | 人日 | 交付与验收条件 |
|---|---:|---|
| 1. 安卓验证 | 1–2 | 调试 APK 在当前平板打开两个入口。分别测试图标、Dock、搜索、新窗口和当前页跳转。外站留在 App，关闭回到原分类，网页端行为不变 |
| 2. 安卓试用版 | 3–5 | 保存与恢复地址、断网处理、密码登录、退出、重启、横竖屏、分屏和返回手势。同步产出跨端共用测试样例 |
| 3. 桌面试用版 | 4–6 | macOS 首测，Windows、Linux 各自构建和冒烟。验证应用内子窗口、快捷键、关闭子窗口保留首页、外部浏览器回退 |
| 4. iOS 与 iPadOS 试用版 | 3–5 | iPhone 与 iPad 模拟器、可用真机上复测同一组用例，验证软键盘、安全区、侧滑和应用切回。配置签名后提供测试构建 |
| 5. 跨端回归与打包 | 2–4 | 产出 APK、桌面安装包与 iOS 测试构建，核对升级保留设置、清除数据、发行默认地址与隐私说明 |

**基础试用版合计 13–22 人日**。若需要新增跨端 SSO 会话交换，暂另留 3–6 人日，先做单平台验证再重估。多标签、平板双栏、离线收藏和多实例并存可随后排期。

### 1、发布前检查

- [ ] 断网或地址错误时设置可用，恢复演示无需卸载。发行包只预置公共演示地址。
- [ ] 以两套实例和两个测试账号切换，确认 Cookie、缓存、工作区和未完成的授权不会串用。
- [ ] 手机、平板、桌面分别测试网站图标、文件夹、Dock、启动器、搜索、RSS 和服务链接。自动化保存每个入口的预期动作与结果。
- [ ] 验证网页无法调用本地命令，弹窗不能覆盖真实域名。逐项检查文件上传、下载、证书失败和外部协议。
- [ ] 向 App Store 提交前单列产品验收。[Apple 审核指南 4.2、4.2.2](https://developer.apple.com/app-store/review/guidelines/#minimum-functionality) 对网页封装和链接集合有限制。建议优先加入系统分享收藏、原生站点搜索及离线收藏列表，复用[扩展收藏草稿协议](../../04-modules/04-frontend/08-extension.md)，向审核人员提供完整可用的演示流程。公开上架需单独评估。

---
- [返回文档中心](../../README.md)
