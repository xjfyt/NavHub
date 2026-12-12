# 服务中心项目图标

> **对应代码**
> - [项目识别](../../../frontend/src/services/projectMarks.ts) — 内置项目、名称别名、监控类型和镜像识别
> - [图标组件](../../../frontend/src/services/ProjectIcon.tsx) — 图片加载、无障碍和失败处理
> - [资源来源和版权说明](../../../frontend/public/projects/NOTICE.txt) — 版本、原始文件及许可
>
> **维护提示** — 新增适配器时同步检查图标、项目别名、来源与亮暗主题下的可读性
> **最后验证** — 2026-12-12，本地桌面 Edge、TypeScript、ESLint 和 Vitest

## 一、使用入口

在「服务中心 → 集成」查看项目图标。下图使用演示配置，展示 Docker 发现入口、17 种专用适配器和 MinIO 的 HTTP 模板。图标和服务健康状态相互独立。状态、用量和证书日期以各自的检查结果为准。

![本地 Edge 中的集成目录](../../assets/navhub-projects.png)

服务概览、详情、全局搜索、工作空间、服务依赖、巡检发现、证书、服务响应时间、Docker 容器和服务小组件展开后的异常明细也使用这套标识。无需更新已有服务数据，管理员不必为旧记录批量换图。

## 二、匹配规则

| 数据来源 | 识别方式 | 示例 |
|---|---|---|
| 专用检查 | 在可编辑服务上优先使用已绑定的检查类型。单独展示内外网读数时只看对应入口 | 「家庭相册」绑定 `immich` 后显示 Immich |
| 普通 HTTP(S)、TCP 检查，或未绑定的服务 | 仅匹配名称中的完整项目词或别名，忽略大小写。只读共享服务同样只按可见名称识别 | 「主库 · PostgreSQL 17」显示 PostgreSQL。「相册」保留通用图标 |
| Docker 详情 | 优先使用镜像的末段仓库名，去掉仓库域名、端口、标签和摘要。已上报未识别的镜像时不根据项目名猜测 | `immich-db` 的镜像为 `postgres:17-alpine` 时显示 PostgreSQL |
| 无镜像的容器及离线清单 | 按容器名或清单中的应用名匹配 | `nginx-proxy-manager` 优先匹配 Nginx Proxy Manager |

有两个不同专用目标，或名称同时出现多个项目且缺少明确类型时，不强行选取一个品牌。未识别和资源加载失败时，服务卡片保留通用类别图标，文字列表保留原始名称。图标为辅助识别元素，读屏器直接读取项目名。

## 三、内置资源

49 个项目共用本地资源。新增 47 个文件约 138 KiB，另复用 NavHub 和 Docker 标识。图标根据需要加载，使用 NavHub 自身静态路径，兼容子路径演示。不会请求受监控服务的 favicon、外部 CDN 或第三方图标查询接口。地址、镜像或服务名称均不能指定图片 URL。

| 项目 | 来源 |
|---|---|
| OpenList、Outline、PostgreSQL、Redis、MinIO、Immich 等 44 个 SVG | [Dashboard Icons 固定版本](https://github.com/homarr-labs/dashboard-icons/tree/a3b1928ca23eb004d33577c7473474aeb0d58bef/svg)，[Apache 2.0](../../../frontend/public/projects/Apache-2.0.txt) |
| Casdoor | [官网项目图标](https://github.com/casdoor/casdoor-website/blob/5b21431e73e965ba7c336cbb24b060e836a87179/static/img/casdoor.png)，[网站仓库许可](https://github.com/casdoor/casdoor-website/blob/5b21431e73e965ba7c336cbb24b060e836a87179/LICENSE) |
| RustFS | [官网触屏图标](https://rustfs.com/apple-touch-icon.png)，保留原项目标识 |
| OpenResty | [官网标识](https://github.com/openresty/openresty.org/blob/fda7e0686256767cd68708e9cb21069958e33c06/v2/images/logo.webp)，[网站仓库 BSD 声明](https://github.com/openresty/openresty.org#copyright-and-license) |
| Docker、NavHub | 复用[内置品牌目录](../../../frontend/public/brands/LICENSE.txt)和[站点图标](../../../frontend/public/icon.svg) |

品牌和商标归各自权利人所有。图标仅用于标识服务。新增图标时核对项目来源、许可和品牌规范，保留出处与版权说明。优先选用清晰的方形标识，检查 SVG 是否含脚本、事件、外部引用或嵌入内容。组件使用图片元素显示资源，禁止将下载的 SVG 文本直接注入页面。

## 四、复测

```sh
cd frontend
npx vitest run src/services/ProjectIcon.test.tsx src/services/projectMarks.test.mjs
npm run lint
npm run lint:eslint
```

桌面验收时切换亮暗主题，确认目录中的标识可见，搜索和展开模板不受影响。检查中文昵称、数据库容器、未识别镜像和离线状态。网络面板中的项目图标应全部来自当前站点。

---
- [只读适配与服务发现](03-connectors.md)
- [Docker 项目与异常事件](10-docker-events.md)
- [返回文档中心](../../README.md)
