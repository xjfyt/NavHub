---
name: navhub
description: 使用个人 API Key 管理自托管 NavHub，适用于 SSO 或本地用户的导航配置、网站图标、组件、布局、壁纸、个人偏好、角色、共享权限、服务中心、监控、后台管理、实例配置以及本机预演和测试。
---

# NavHub 配置助手

把用户意图转成当前实例支持的最小变更。区分个人偏好、共享内容和实例配置。只要求方案、预览或调研时保留只读。用户已指定修改对象及范围时执行并回读。

## 连接和身份

技能随 Git 存放在 `skills/navhub`。以下以 `nh` 表示本技能的 macOS/Linux Python 3.9+ 命令，无第三方依赖。在仓库根目录可按下例运行，已安装时换成本次实际加载的技能路径。安装和测试见 [本机验收](references/testing.md)。

```sh
nh() { python3 -B "$PWD/skills/navhub/scripts/navhub.py" "$@"; }
nh resources 服务
nh catalog 时钟
```

1. 缺少 `~/.navhub.env` 时运行 `nh init` 创建 0600 模板，保留已有文件。登录 NavHub 后进入「偏好设置 → API Key」，创建个人 Key，名称 1–64 字符，有效期 1–365 天，默认 90 天。只做检查或预演选只读，按需写入选读写。SSO 和本地账号均可使用，已登录的 guest 只能创建只读 Key，匿名访客不能创建。
2. 完整 Key 仅创建时显示。由用户在本机点「复制配置」并保存到文件，勿让用户在聊天中发送。只保留下列两个字段，替换示意值。旧版用户名、密码字段需要移除。站点填根地址，远端使用 HTTPS，本机可用 `http://127.0.0.1:8088`。确保文件归本人所有、权限 600，不使用软链接。不要 source、输出文件或把 Key 放到命令参数、仓库、日志中。多实例用 `nh --env /私有路径/env inspect` 指定整份文件。

```dotenv
NAVHUB_URL=https://navhub.example.org
NAVHUB_API_KEY=<仅在本机填入个人密钥>
```

3. `nh status` 仅查公开就绪状态和登录方式。`nh inspect` 用 Bearer Key 调用 `GET /api/me`，核对站点、账号、role、apiKeyScope 和服务能力后读取工作区。`nh inspect --group UUID` 查指定组条目。管理员可见他人私有分组，同名项需按归属和 ID 消歧。`nh inspect --guest` 和 `nh api GET /api/workspace --guest` 显式匿名访问，无需 Key。
4. `read` 仅 GET，可查询和预览有权限的变更。`write` 同时受角色、分组 readOnly、资源归属和服务能力限制。403 时说明缺少的权限并保留可读结果，不切换账号。401 时检查 Key 是否过期或撤销。角色、密码、SSO 绑定主体变化或强制改密会使旧 Key 失效。改密、创建或撤销 Key 仅在浏览器内完成。

## 桌面和权限

按需阅读 [增量配置格式和权限](references/sync.md)。`nh catalog 关键词` 离线查组件、默认尺寸和品牌主机。可把分组、站点、组件、排序、Dock、场景、角色或推送放入一份 JSON，使用权限 600 的临时文件或 stdin。下面只做预览。

```sh
nh sync - <<'JSON'
{"groups":[{"name":"研发常用","front":true,"items":[{"widget":"clock","config":{"timeZone":"Asia/Shanghai","hour12":false}},{"name":"GitHub","url":"https://github.com/","pin":true}]}]}
JSON
```

核对预览的站点、账号、目标归属、顺序、受众和变更量。已获授权时对同一文件执行 `nh sync 文件 --apply --expect 预览返回的fingerprint`。脚本保存涉及对象的快照和逐步记录，回读并再次计算差异。空差异跳过。失败可能已部分成功，先读执行记录和现状，冲突后重新规划。不要自动重放或清空整个桌面。分享、提权、删除、外发或重启只按用户指定范围执行，受众不明确时先澄清。

## 其他资源

- `nh resources 关键词` 离线查 [业务接口索引](references/resources.md)，支持中文、路径或方法。用 `nh api GET /api/services` 等接口先查询，按真实 ID 操作。非 GET 需要读写 Key 和 `--apply`，包括查询型 POST。JSON 用 `--data 文件` 或 `--data -`，上传用 `--upload 路径`。直接请求不会自动去重、备份或回读，写前保存目标字段，写后独立 GET 或界面验证。
- 原始 JSON 和图片用 `--out 新文件` 私下保存，可用于导出、核对带查询参数的 URL 或接收设备令牌。终端只做常见敏感字段和 URL 查询脱敏，避免展示整份私人数据。
- [桌面高级操作](references/desktop.md) 涵盖图标发现、上传、文件夹、跨组移动、撤销、精选导入、组件配置、壁纸、引擎和迁移。当前场景和默认桌面可能不同，调整本人分类顺序优先用场景，避免误改管理员全局排序。
- [后台、服务与部署](references/advanced.md) 涵盖个人资料、图库、公告、SSO、服务、空间、状态页、监控、通知和 TOML 配置。接口以已部署版本为准。部署级设置还需主机权限，检查实际挂载和环境覆盖，保留可恢复副本。
- 开发和测试用项目根目录的 `python3 scripts/test-navhub-skill-local.py` 启动临时实例，勿在日用站点试写。固定视口布局、浏览器本地偏好、SSO 和受众权限按需用前端核验。最终简述实际修改、回读结果、未验证部分和恢复路径，区分已排队与最终完成。
