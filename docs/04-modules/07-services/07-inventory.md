# 多主机 Docker 服务清点

> **对应代码**
> - `scripts/docker_inventory.py` — 按运行中容器的镜像识别应用，生成站点映射和可选状态快照
> - `scripts/discover_docker.py` — 共用发现清单格式、限制和原子写入
> - `scripts/test_docker_inventory.py` — 模拟多主机、异常输出与清单校验
> - `frontend/src/services/connectors/Inventory.tsx` 和 `snapshot.ts` — 浏览器本地预览、按主机汇总健康状态
>
> **维护提示** — 新增镜像时核对仓库路径、应用类型和端点。服务入口与探测目标分别授权
> **最后验证** — 2026-12-12，使用模拟 Docker 和 SSH 输出验证两步导出

已有 Compose 服务没有 NavHub 标签时，可在管理电脑上清点多台主机，再为需要的应用填写访问入口。运行过程不会修改容器、探测站点或向 NavHub 写入数据。已经使用标签的部署可继续用[按标签发现](03-connectors.md)。

## 一、清点运行中的容器

在项目根目录使用 Python 3.9 或更高版本。每台目标机都需要可用的 Docker CLI 和容器列表读取权限。`local` 在当前电脑执行，其他目标通过 SSH 执行。先确认各自的 [Docker context](https://docs.docker.com/engine/manage-resources/contexts/) 指向预期的引擎。SSH 使用非交互模式和严格的主机指纹校验。请提前确认主机身份与密钥登录，特殊端口或 IPv6 主机可使用已有 SSH 配置别名。

以下示例包含两台远端主机和本机。按实际情况替换或删减 `--host` 参数。等号左侧是清点别名，不能重复。建议在项目外的私有目录保存结果。

```sh
work=$(mktemp -d)
python3 -B scripts/docker_inventory.py \
  --host web=ops@web.example.org --host files=nas --host lab=local \
  --output "$work/sites.json" --snapshot "$work/status.json"
printf '%s\n' "$work"
```

- 默认只通过 [docker ps](https://docs.docker.com/reference/cli/docker/container/ls/) 的运行状态过滤与格式模板读取容器名、镜像名。终端显示别名、容器名、应用、分类和检查建议。不会读取标签、环境变量、映射端口、日志或卷。
- `sites.json` 是待填写的本地映射。键为「别名/容器名」，可区分不同主机上的同名容器。所有入口初始留空。省略 `--output` 时 JSON 输出到标准输出，摘要输出到标准错误。
- 可选的 `--snapshot` 额外读取 `.Status`，将所有运行中容器的应用、分类和状态保存到 `status.json`。例如 `Up 2 hours (healthy)` 反映当时 Docker 报告的状态。应用能否通过外部域名访问还需单独检查。快照不持续刷新，不包含停止的容器。
- 映射模板和快照仅新建，文件权限至多 0600。再次清点请使用新文件名。两份文件都含本地清点信息，请勿提交到仓库、公开分享或上传到服务中心。

### 1、在浏览器预览状态

在「服务中心 → 集成 → 容器状态 · 离线快照」点击「选择快照」，选择 `status.json`。浏览器仅读取本地文件，不上传或持久化。展开主机可查看容器名称、应用分类、Docker 原始状态和健康检查结果。点击「清除快照」释放当前预览，不修改磁盘文件。

快照最多 512 KiB、2048 个容器。健康、异常和检查启动中分别对应 Docker 返回的 `(healthy)`、`(unhealthy)` 和 `(health: starting)`。仅显示 `Up` 和运行时长的容器计为「未配置健康检查」。其他未识别状态标为「状态未知」。没有运行中容器的主机不会出现在快照中。

## 二、填写站点入口

编辑 `sites.json`，保留生成的键和 `app` 字段。可以修改显示名称和分类。只为需要的服务填写 `publicUrl` 或 `localUrl`，两者可同时填写。无须导入的条目可删除或保留空地址。

```json
{
  "web/wiki": {
    "app": "Outline",
    "name": "团队文档",
    "category": "协作",
    "publicUrl": "https://docs.example.org",
    "localUrl": ""
  },
  "files/list": {
    "app": "OpenList",
    "name": "家庭文件",
    "category": "文件管理",
    "publicUrl": "",
    "localUrl": "http://files.home.arpa:5244"
  }
}
```

入口供用户在浏览器打开，采用明确的 HTTP(S) 地址。不要放入密码、签名、密钥、查询串或锚点。反向代理可能承载多个站点，存储服务的管理页面和 S3 API 也可能分属不同域名。请根据实际部署选择访问入口。

## 三、生成发现清单并预览

使用相同的主机与别名再次读取容器，确认映射中的容器仍在运行且识别出的应用一致。

```sh
python3 -B scripts/docker_inventory.py \
  --host web=ops@web.example.org --host files=nas --host lab=local \
  --map "$work/sites.json" --output "$work/services.json"
```

管理员登录后，进入「服务中心 → 集成 → 选择 JSON」，只选择 `services.json`。核对预览并导入所选条目。生成文件遵循[发现清单 v1](03-connectors.md)，只含名称、分类、空描述和站点入口，不附加清点别名、容器名、状态或探测配置。需要健康检查时，由部署者单独[授权只读目标](02-targets.md)并在服务中心绑定。

| 识别的应用 | 分类 | 目标配置建议 |
|---|---|---|
| NavHub | 导航 | `navhub` 访问 `/api/readyz` |
| OpenResty | 网关 | 对已配置的健康页执行 HTTP(S) 检查 |
| OpenList | 文件管理 | `openlist` 访问 `/api/public/settings` |
| Headscale | 网络 | `headscale` 访问 `/health` |
| Headplane | 网络 | 对实际管理入口执行 HTTP(S) 检查，核对认证跳转 |
| Outline | 协作 | `outline` 访问 `/_health` |
| Casdoor | 身份认证 | `casdoor` 访问 `/.well-known/openid-configuration` |
| RustFS | 对象存储 | 对 S3 API 的 [`/health/ready`](https://github.com/rustfs/cli/blob/main/docs/reference/rc/ops.md) 执行 HTTP(S) 检查 |
| MinIO | 对象存储 | 对 S3 API 的 [`/minio/health/ready`](https://docs.min.io/aistor/operations/monitoring/healthcheck-probe/) 执行 HTTP(S) 检查 |
| Tailscale、PostgreSQL、Redis | 网络、数据库、缓存 | 仅清点，无法通过此映射生成入口 |

脚本按列出的镜像仓库精确匹配，忽略版本标签和摘要。未识别的镜像仅清点。自建镜像可通过显式 Docker 标签接入。不同版本、代理前缀和访问控制可能导致路径变化，启用前请核对实例。

## 四、失败处理与复测

- 任意主机读取失败时整批停止。检查终端给出的别名、SSH 指纹、Docker 权限和 CLI 输出格式。每台主机命令超时为 20 秒。
- 没有填写入口、存在失效的容器映射、重复地址或无效字段时不会替换旧清单。容器重命名、应用替换或别名变更后，先生成新模板再核对地址。避免用 shell 重定向覆盖旧文件。
- 每次最多导出 128 项，映射及发现文件各限 512 KiB。成功后原子替换发现文件，权限至多 0640。名称最长 80 字符，分类最长 40 字符，每条地址最长 2048 字节。

以下测试使用模拟命令，无须连接 Docker 或 SSH。

```sh
python3 -B -W error scripts/test_docker_inventory.py
python3 -B -W error scripts/test_discover_docker.py
(cd frontend && npx vitest run src/services/connectors)
```

---
- [集成中心与 Docker 服务发现](03-connectors.md)
- [返回文档中心](../../README.md)
