# NavHub for iPhone and iPad

SwiftUI + WKWebView，要求 iOS / iPadOS 17 或更新版本。工程使用 Xcode 16 支持的同步目录格式，无第三方依赖。版本为 0.3.1 (1)。

## 一、运行

在本目录打开 `NavHub.xcodeproj`，选择 NavHub 和目标设备。真机安装需要配置开发团队和签名。Debug 与 Release 使用不同的 bundle ID 和独立数据目录。

- 首次启动显示连接选择页。直接体验 [Pages 演示站](https://xjfyt.github.io/NavHub/)，或填写自建 HTTPS 地址，点击「连接并登录」。测试和保存都会验证首页，自建站还要返回标准的 `/auth/status` 响应。选择成功后下次直接打开上次使用的服务器。
- 只有 Debug 构建接受启动环境变量 `NAVHUB_DEBUG_URL`，仅在尚未保存过地址时使用。Xcode 中请在本机非共享 Scheme 设置。回环 HTTP 仅此构建可用。
- 首次连接自建地址时附加 `#navhub-login`。新版站点会自行处理。旧站仍留有此片段时，客户端只在同源首页查找「点击登录」的访客头像并触发一次。关闭登录框后可继续访客浏览。
- 密码登录使用网站本身的会话。单点登录会先提示转交系统浏览器，授权后的会话不会自动回传 App。不要在外站页面输入 NavHub 密码。
- 切换服务器会关闭子窗口。每个完整入口地址使用独立 WebKit 数据目录，切回后可恢复有效会话。要退出并清除数据，请在对应服务器下选择「清除网站数据」。恢复演示不会清除其他服务器的登录。

## 二、浏览与标签页

- 手机底部保留紧凑的工具栏，不占用网页顶端。点小房子回导航首页，保留当前网页。点返回箭头先回到历史页，退到底时关闭标签。点 × 关闭当前页，优先返回原来打开它的页面。
- 点带数字的方框管理标签页，选择、关闭单页，或确认「关闭全部」回到首页。宽屏 iPad 会显示可横向滚动的标签栏，分屏较窄时自动切换为手机布局。
- 点域名复制、分享和在系统浏览器中打开。手机上的刷新、前进与服务器设置也在这里。返回首页后可直接点齿轮。
- 最多保留 50 个外部标签。首页与当前网页常驻，iPhone 另保留最近 3 个后台网页，iPad 另保留 5 个。其余标签及内存警告时的后台页尝试保留 WebKit 的浏览历史与滚动状态并释放视图，月亮图标表示已休眠。唤醒可能触发重新加载，无法保证未提交的表单或视频进度不丢失。退出进程后不保留标签。

## 三、模拟器与验证

在本目录执行以下命令。用 `xcrun simctl list devices available` 确认模拟器名称，换成已安装的 iPhone 或 iPad。

```sh
DEVICE='iPhone 18 Pro'
xcodebuild -project NavHub.xcodeproj -scheme NavHub -configuration Debug \
  -destination "platform=iOS Simulator,name=$DEVICE" -derivedDataPath .build build
xcrun simctl bootstatus "$DEVICE" -b
xcrun simctl install "$DEVICE" .build/Build/Products/Debug-iphonesimulator/NavHub.app
SIMCTL_CHILD_NAVHUB_DEBUG_URL=https://nav.example.com/ \
  xcrun simctl launch --terminate-running-process "$DEVICE" cn.xjfyt.navhub.debug
```

地址与路由测试在 macOS 执行，覆盖 [共享样例](../shared/instances.json)、同源判断、路径边界和隔离标识。

```sh
mkdir -p .build
swiftc NavHub/Instance.swift Tests/main.swift -o .build/rules && .build/rules
swiftc -DDEBUG NavHub/Instance.swift Tests/main.swift -o .build/debug-rules && .build/debug-rules
```

在另一终端运行 `node ../shared/fixture.mjs` 后，使用测试专用模拟器运行界面测试。测试服务绑定回环地址，不能直接用于实机。

```sh
swiftc -DDEBUG NavHub/Instance.swift Tests/Connection.swift -o .build/connection && .build/connection
xcodebuild -project NavHub.xcodeproj -scheme NavHub -configuration Debug \
  -destination "platform=iOS Simulator,name=$DEVICE" -parallel-testing-enabled NO \
  -derivedDataPath .build test
```

可用以下命令确认设备 Release 构建能通过编译。未签名的 .app 无法直接安装到 iPhone。

```sh
xcodebuild -project NavHub.xcodeproj -scheme NavHub -configuration Release \
  -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO -derivedDataPath .build build
```
