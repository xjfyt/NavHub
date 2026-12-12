# 私有告警、每日巡检与 AI 运维助手

> **对应代码**
> - [服务端接口](../../../backend/src/integrations/mod.rs) · [任务调度](../../../backend/src/integrations/worker.rs) · [发送渠道](../../../backend/src/integrations/transport.rs)
> - [自动化页面](../../../frontend/src/services/integrations/index.tsx) · [数据库迁移 049](../../../backend/migrations/049_integrations.sql) · [部署配置示例](../../../config.example.toml)
>
> **维护提示** — 新增渠道或模型时同步检查授权、发送内容、外部地址限制和错误日志。
>
> **最后验证** — 2026-12-12，本地 PostgreSQL、模拟投递、Rust 单测、TypeScript、ESLint 和 Vitest。未向实际收件人或模型发送请求。

## 一、先试本地巡检

管理员和超级管理员打开「服务中心 → 自动化」，可以查看自己账号的主机上报、备份异常、资源峰值和告警数量。超级管理员也只看本人的数据。GitHub Pages 使用固定示例，离开页面后清空操作，不发送请求。

1. 先在服务中心接入主机、备份任务或服务检查。没有主机样本时峰值显示「无样本」。正常上报表示心跳尚未逾期，仍有可能存在资源告警。
2. 在「每日巡检」选择北京时间，例如 08:00。下次执行时间按浏览器本地时区显示。保持应用服务运行即可，浏览器可以关闭。
3. 到点后，站内信提醒本人查看结果，消息保留 7 天。回到本页点「刷新」，展开「上次报告」。页面仅保存最新一份，切换为「关闭」会删除计划及报告。停机后恢复运行只补发一次。
4. 巡检按当前配置读取主机和备份状态，使用最近 24 小时的 CPU、内存和磁盘占用率最高值。告警口径与监控列表一致，优先统计未结束事件，最多 200 条。巡检不会调用 AI 或触发外部通知。

## 二、配置个人通知渠道

默认没有外发渠道。部署者在服务器上准备好收件人和凭据，管理员在页面上单独启用。以飞书为例，先将以下配置追加到正在使用的 `config.toml`，将示例 UUID 替换为目标管理员在 NavHub 的账号 ID。

```toml
[[integrations.channels]]
owner_id = "00000000-0000-4000-8000-000000000001"
kind = "feishu"
credential_env = "NAVHUB_ALERT_FEISHU"
```

每个账号同一类型只能配置一次，全站最多 32 项。凭据变量名以 `NAVHUB_ALERT_` 开头，只使用大写字母、数字和下划线。以下示例都使用占位符。

| 渠道 | kind | 环境变量的值 |
|---|---|---|
| 飞书群机器人 | `feishu` | Webhook 地址中 `/hook/` 后的令牌，支持普通文本机器人。启用关键字校验时允许 `NavHub`。不支持签名校验 |
| 企业微信群机器人 | `wecom` | Webhook 中 `key=` 后的值 |
| [Telegram Bot](https://core.telegram.org/bots/api#sendmessage) | `telegram` | 单行 JSON，例如 `{"token":"123456:example_token","chat_id":-123456}` |
| SMTP 邮件 | `smtp` | 单行 JSON，例如 `{"host":"smtp.example.org","username":"ops","password":"example","from":"bot@example.org","to":"ops@example.org"}`。使用公网 IPv4、465 端口和隐式 TLS，收发地址均为单个邮箱 |

使用项目 Compose 部署时，保证 `config.toml` 包含原有数据库等配置。可单独创建 `docker-compose.integrations.yaml`，只列出本次需要的环境变量名。

```yaml
services:
  navhub:
    environment:
      - NAVHUB_ALERT_FEISHU
```

通过部署环境的密钥管理功能设置同名变量，再按原有部署方式重新创建 NavHub 容器。下例适用于使用仓库默认 Compose 和宿主配置文件的安装。

```bash
docker compose -f docker-compose.yaml -f docker-compose.config.yaml \
  -f docker-compose.integrations.yaml up -d --force-recreate --no-deps navhub
```

打开「告警通知」，核对收件人归属后点「启用 → 确认启用」。机器人或邮箱归属由部署者维护，页面不展示完整凭据。更换凭据后需要重新确认。停用时会删除该渠道的发送记录，已发出的消息无法撤回。

- 工作进程约每分钟合并一次可见事件，包括中断、证书、主机、容器、磁盘和备份异常及其恢复。只发送类别和数量，跳过已静默事件。短暂故障可在一条通知内同时列出异常与恢复。
- 仅处理启用后且发生在最近 24 小时内的变化。事件读取上限与巡检相同，适合小型部署。打开发送不会把历史告警全部转发给新收件人。
- 失败后按 1、2、4 分钟逐步增加重试间隔，最长 30 分钟。页面显示连续失败次数和最近发送时间。单次发送超时为 10 秒，若对方已收到但应答超时，重试可能产生重复消息。成功记录按账号、渠道、事件和阶段去重，保留约 31 天。

## 三、按次启用 AI 分析

只需本地巡检时可跳过本节。每个实例配置一个模型，授权列表最多 32 个管理员账号。以下示例使用 [OpenAI 兼容的聊天接口](https://platform.openai.com/docs/api-reference/chat)。将 `model` 改为部署中可用的模型，并通过上述 Compose 覆盖文件另行注入 `NAVHUB_AI_KEY`，密钥只填在服务端环境变量中。

```toml
[integrations.assistant]
owners = ["00000000-0000-4000-8000-000000000001"]
provider = "openai"
model = "your-model"
key_env = "NAVHUB_AI_KEY"
# endpoint = "https://ai.example.org/v1/chat/completions"
```

- `openai` 默认使用 OpenAI API。自定义地址必须填写完整 HTTPS 接口路径，以 `/chat/completions` 结尾，不能包含账号、密码、查询参数或片段。
- [DeepSeek](https://api-docs.deepseek.com/) 将 `provider` 改为 `deepseek`，删除 `endpoint` 并填写对应模型名、密钥变量名。
- [Ollama](https://docs.ollama.com/api/openai-compatibility) 将 `provider` 改为 `ollama`，删除 `endpoint` 与 `key_env`。仅连接同一网络命名空间的 `127.0.0.1:11434`。容器内回环地址指向容器自身，独立部署时可使用带认证的公网 HTTPS 兼容接口。

点「告警分诊」「容量分析」或「备份检查」，先查看接收域名、模型和待发送的完整文本。此时只生成服务端预览。点「确认发送」才会请求模型。取消或关闭页面不会发送。每个账号只有最新预览有效，5 分钟过期，仅可确认一次，两次调用至少间隔 30 秒。

分析仅包含固定问题及汇总数值。服务名、主机名、IP、日志和用户输入不会加入问题。对外请求禁用自动重定向、代理和自动重试，域名解析结果需全部为允许的公网地址，并固定到本次连接。模型请求限时 12 秒，响应体最多 128 KiB，最多展示 4,000 个字符。建议只以纯文本呈现，NavHub 不会执行指令或保存模型回复。第三方服务仍可能留存接收的内容，发送前应核对其数据处理要求。

## 四、验证与排查

| 现象 | 处理方式 |
|---|---|
| 看不到「自动化」 | 检查账号角色。普通成员没有该入口或接口权限 |
| 渠道未配置或凭据无效 | 检查配置挂载、账号 UUID、变量名和 JSON 格式，确认变量已注入运行中的 NavHub 容器。不要复制完整密钥、环境变量或机器人地址到工单 |
| 连续发送失败 | 检查机器人权限、邮件服务的 TLS 证书和账号、DNS 与出站连通性。收件人应由操作者事先验证 |
| 分析失败 | 等待 30 秒再生成预览，检查接口兼容性、模型名、服务可达性和响应时间。旧预览不能重复使用 |

本地测试使用隔离的 PostgreSQL 测试库和内存模拟发送函数。设置 `NAVHUB_SERVICES_TEST_URL` 指向回环地址的专用 `navhub_services_test` 数据库后，在 `backend` 目录执行 `cargo test --locked integrations:: -- --include-ignored`。前端在 `frontend` 目录执行 `npx vitest run src/services/integrations`。
