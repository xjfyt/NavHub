# GitHub Pages 演示站

> **对应代码**
> - `frontend/src/demo/App.tsx`、`frontend/src/demo/desktop.ts` — 访客入口和静态数据
> - `frontend/src/demo/Services.tsx`、`frontend/src/demo/fixtures.ts` — 演示服务中心及模拟数据
> - `frontend/src/constants/starterGroups.json` — 与新安装共享的五个分类
> - `frontend/vite.config.ts`、`frontend/scripts/check-demo.mjs` — 构建、子路径和产物检查
> - `frontend/scripts/desktop.mjs` — 本地与公网浏览器验证
>
> **维护提示** — 更改演示域名、默认分类、内置动画或发布分支时同步更新
> **最后验证** — 2026-12-12（GitHub Pages 和桌面版 Edge）

## 一、体验范围

[打开 NavHub 演示](https://xjfyt.github.io/NavHub/)。首页展示 AI 导航和搜索，侧栏可切换另外四类。按 `Alt + L` 打开[启动器](../04-modules/04-frontend/06-launchpad.md)，可搜索、翻页、拖动和隐藏默认显示的底部 Dock。右击桌面空白区域可切换四款内置动态壁纸，或从「浏览小组件」进入只读组件库，试用工具和示例数据。

演示页使用静态访客工作区，不提供登录、后台、站点图标抓取或云端保存。桌面分类只读，启动器排序和 Dock 选项在本页有效。刷新后恢复默认。主动打开站点或搜索会访问对应服务。

### 在演示站体验服务中心

1. 点击侧栏启动器上方的心电图按钮，或右击桌面空白处选择「服务中心」。右上角的「模拟数据」标记用于区分演示站和个人部署。
2. 在「服务概览」中选择 OpenList，切换内外网对比检查结果。打开「巡检摘要」查看故障、慢响应与证书到期提醒，点击条目可返回服务详情。
3. 切换到「监控面板」，点击主机卡片下方的 Docker 行查看该节点的容器。在「趋势」切换主机和备份任务，在「网络」比较节点间延迟。还可以查看流量、磁盘、证书、告警和看板。
4. 打开「集成」搜索项目并查看支持的指标。演示站不提供导入和真实采集功能。

![演示站监控面板展示三台虚拟主机的负载、存储与网络曲线](../assets/navhub-demo-services.png)

九个服务、三台主机、九个容器和一项备份任务均由浏览器生成。演示服务使用保留域名 `.invalid`，不提供跳转。刷新检查和确认告警只改变本页数据。请求层只接受列出的模拟操作，其他接口直接拒绝，不转发到后端。此入口仅包含在 `demo` 构建中，正式部署的服务中心仍需通过服务端鉴权。

## 二、构建和测试

在仓库根目录执行。浏览器测试默认使用已安装的 Edge，使用 Chrome 时可在命令前设置 `BROWSER_CHANNEL=chrome`。

```sh
cd frontend
npm ci
npm run build:demo
npm run test:desktop
npm run test:desktop -- --live
```

普通构建生成 `dist/`，演示构建单独生成 `dist-demo/`。后者使用相对地址，不注册站点根目录的 Service Worker，不读取登录快照。启动时先加载落日湖光的海报，随后播放静音视频。系统开启减少动态效果后保留静态画面。

`test:desktop` 启动临时回环预览服务，在 `/NavHub/` 子路径检查服务概览、监控页签、巡检摘要、集成、40 个图标、启动器、拖动、Dock、动态壁纸及刷新后的状态。测试发现控制台错误、警告、HTTP 错误或认证及业务接口请求时会失败。`--live` 使用同一套检查访问已发布站点。

## 三、生成独立文档站

在根目录使用 Python 3.9 或更高版本和 Markdown 3.9。构建器只读取 README、现行文档、项目截图和 config.example.toml，不复制实例配置。输出目录必须为空。访问 docs/config.html 可在浏览器本地生成同一组配置，页面不向服务器提交表单。已部署用户不要覆盖原有文件。

```sh
python3 -m venv /tmp/navhub-docs-env
/tmp/navhub-docs-env/bin/pip install Markdown==3.9
/tmp/navhub-docs-env/bin/python scripts/build-docs.py frontend/dist-demo/docs
```

请在每次 `npm run build:demo` 后执行以上步骤，再同步静态产物。构建稳定版文档时可以用 `--source` 指定从对应版本导出的仓库根目录，并用 `--ref` 指定标签，确保引用指向正确版本。部署前检查文档中没有真实凭据或内网地址。

## 四、更新演示

仓库 Pages 源为 `codex/demo-pages` 分支根目录。此分支只有构建产物。主分支的代码或镜像更新不会自动覆盖演示。构建完成后，用空临时目录单独检出发布分支，再同步本次构建产物。以下命令在项目根目录运行，只向发布分支推送普通快进提交。

```sh
set -eu
repo=$(git remote get-url origin)
site=$(mktemp -d)
git clone --depth=1 --single-branch --branch codex/demo-pages "$repo" "$site"
test -f frontend/dist-demo/docs/config.html
git -C "$site" rm -r -- .
cp -R frontend/dist-demo/. "$site/"
git -C "$site" add -f -- .
git -C "$site" diff --cached --stat
git -C "$site" commit -m "Refresh NavHub public demo"
git -C "$site" push origin HEAD:refs/heads/codex/demo-pages
```

核对 [Pages 发布记录](https://github.com/xjfyt/NavHub/deployments) 的提交号，发布完成后再执行公网测试。新建分支或迁移仓库时，按 [GitHub Pages 发布源说明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)配置分支与根目录。

---
- [桌面验收](../08-progress/01-local-validation.md)
- [返回文档中心](../README.md)
