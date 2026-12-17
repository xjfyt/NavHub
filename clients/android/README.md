# NavHub for Android

基于 Android 系统 WebView 的手机和平板客户端。支持 Android 9（API 28）及以上版本。当前版本 0.3.2（2）。

## 一、构建安装

在本目录执行。需要 JDK 17、Android SDK Platform 35、Build Tools 34.0.0 和 Platform Tools。将 `ANDROID_HOME` 指向本机 SDK，把其 `platform-tools` 目录加入 `PATH`，或由 Android Studio 配置 SDK。首次构建需联网下载 Gradle 和依赖。

```sh
./gradlew assembleDebug
adb -d install -r app/build/outputs/apk/debug/app-debug.apk
adb -d shell am start -n cn.xjfyt.navhub.debug/cn.xjfyt.navhub.MainActivity
```

- 首次启动显示原生连接页，发行版预填 [GitHub Pages 演示](https://xjfyt.github.io/NavHub/)。选择「体验演示」可直接进入访客工作区，或填写自己的地址并选择「连接并登录」。下次直接打开已保存的地址。启动时网络不可用仍能用底栏的设置按钮修改地址或恢复演示。
- 仅 Debug 构建支持通过环境变量预设首次启动地址，例如 `NAVHUB_DEBUG_URL=https://nav.example.com/ ./gradlew assembleDebug`。已保存的设置优先。调试地址会写入调试 APK，请勿在其中放入敏感信息。仅 Debug 开启 WebView 调试和回环 HTTP。
- 本机试用可执行 `./gradlew assemblePreview` 生成 `app/build/outputs/apk/preview/app-preview.apk`。使用独立包名 `cn.xjfyt.navhub.preview` 和本机调试签名，关闭调试能力，不读取调试地址。该包仅供试用。
- Release 的包名为 `cn.xjfyt.navhub`，数据与 Debug 分开。执行 `./gradlew assembleRelease` 生成 `app/build/outputs/apk/release/app-release-unsigned.apk`。发布前须由发行者使用自己的签名密钥签署。
- 如果设备上弹出 USB 调试或安装授权，请在设备上确认。使用无线设备或多台设备时将命令中的 `-d` 替换为 `-s 设备序列号`。

## 二、使用与边界

- 自建实例接受无账号、密码、查询参数和锚点的 HTTPS 地址，保留路径。保存前会检测首页和同源根目录的 `/auth/status`。如出现跳转，请核实最终目标并直接填写最终地址。失败时保留原设置。
- 首次连接自建服务时，只在首页附加一次 `#navhub-login`。新版网页处理后去除标记。旧版兼容逻辑只会在精确匹配的首页上尝试点击一次访客登录按钮，可手动关闭。已有会话不会重复提示。这个标记不包含任何凭据。
- 首页的系统状态栏和底部安全区随壁纸配色。客户端仅在前台从首页上下边缘各采一行颜色用于绘制渐变，不保存截图。点悬浮工具栏右侧箭头可收起，首页和外页分别记住上次选择。点按底部的主页按钮回到导航桌面，其他网页保留。在窄屏上点标签计数查看、切换、关闭单个页面或确认关闭全部外页。长按计数可在最近两个标签间切换。宽度达到 640 dp 后底栏提供可横滑的标签列表。
- 使用系统返回先后退，再关闭当前浏览页并回到最近使用的页面。首页无历史时退到后台。点外页域名或手机端的「更多操作」可查看完整链接、复制、手动交给系统打开或收起工具栏。收起后仍显示当前域名以及主页和展开按钮。Android 11 以上键盘弹出时底栏临时隐藏。
- 最多打开 64 个外页，另有一个常驻首页。通常保留最近六个外页的 WebView，低内存设备保留三个。更早的标签会保存导航历史并释放浏览视图，切回时可能重新加载。系统内存紧张时会进一步精简。休眠页内尚未提交的表单或视频进度可能丢失。标签页只保留在当前进程内，切换服务器时会全部关闭。
- 文件上传使用系统单文件选择器，下载交给外部浏览器。
- 密码登录和网页单点登录沿用站点会话。点击「使用 SSO 登录」后核对授权窗口顶部的域名，完成后自动返回首页。点关闭或按系统返回取消。仅在信任的服务器上登录，测试页不要输入真实凭据。
- 当前自建站仍是 OIDC 客户端。授权页使用该站点的 WebView 配置，服务端继续验证流程并写入会话。原生窗口不注入脚本，不交换授权码或在浏览器间复制 Cookie。授权回调必须返回配置的同源 `/auth/callback`，再跳回入口。若身份提供方禁止内嵌登录，请改用账号密码或在系统浏览器中使用网页版。
- 支持多配置的系统 WebView 按完整服务器地址隔离站点数据。切回某个地址可恢复仍然有效的会话。「清除站点数据」作用于当前配置及其中访问的外站。旧内核不支持多配置时，切换前会提示清除浏览数据。旧内核的清理范围由其 Cookie、缓存和网站存储 API 决定，建议及时更新 Android System WebView。

## 三、测试与真机验收

```sh
./gradlew testDebugUnitTest testReleaseUnitTest lintDebug lintRelease
```

单元测试覆盖[共享地址样例](../shared/instances.json)、子路径边界、协议与端口、异常响应、重定向拦截、无效登录接口、登录标记、标签切换顺序和休眠边界。可用[本地测试页](../shared/fixture.mjs)在调试版复测真实 WebView，需 Node.js 22 以上版本。在单独终端保持 `node ../shared/fixture.mjs` 运行，然后设置 USB 反向端口映射。

```sh
adb -d reverse tcp:18765 tcp:18765
adb -d reverse tcp:18766 tcp:18766
```

在 App 保存测试站地址，展开外页工具栏，重启应用以关闭其他标签。在此目录运行 `node ../shared/android.smoke.mjs --sso --tabs`，自动检查跨站模拟授权的取消、拒绝和成功回调、跳转、返回、保留首页输入和连续打开 9 页后的内存回收。脚本只操作通过 USB 连接且前台正在运行的测试应用。也可以按以下步骤手动验收。

1. 在 App 的设置中保存 `http://127.0.0.1:18765/`。输入临时文字，依次点按新窗口、搜索弹窗、普通链接、当前页跳转和同源新窗口。
2. 打开文章第二页，系统返回应回到文章，再返回应看到原来的临时文字。再次进入文章并打开新窗口，确认逐层关闭及横竖屏切换。
3. 连续打开七个外页，每次点「主页」返回。查看标签计数，长按切换，点按列表里的休眠页恢复历史。横屏滑动底栏，关闭一个后台页，确认主页仍在。点「关闭全部网页」并确认，检查首页中的临时文字。
4. 建立模拟会话。重启应用检查会话是否仍在，随后清除站点数据并确认回到未登录状态。此操作仅用于测试配置。
5. 测试同一地址下的 `/unavailable` 与 `/away`，确认显示失败原因和目标，旧配置不变。恢复默认演示，按需切回自己的地址。停止测试服务器后清理本次映射。

```sh
adb -d reverse --remove tcp:18765
adb -d reverse --remove tcp:18766
```
