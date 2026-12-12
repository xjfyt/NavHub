# 增量配置与权限

使用 `nh sync plan.json` 预览。识别范围见下表，所有根字段可省略。省略项保留，未提及的内容不会删除。预览中的 `@new1` 等是执行期引用，新建后自动绑定服务端 UUID。

```json
{
  "scene": {"name":"开发","activate":true,"groupsFirst":true},
  "style": {"theme":"ocean","mode":"dark","backgroundMode":"theme","sidebar":"autohide","dockEnabled":true},
  "groups": [{
    "name":"研发常用","icon":"code","front":true,
    "items":[
      {"widget":"clock","size":"small","config":{"timeZone":"Asia/Shanghai","hour12":false}},
      {"name":"GitHub","url":"https://github.com/","pin":true},
      {"name":"文档","url":"https://docs.example.org/","letter":"文","color":3},
      {"widget":"calendar","size":"medium"}
    ]
  }]
}
```

| 字段 | 行为 |
| --- | --- |
| `scene` | 默认 `"active"`，沿用活动场景，没有则用默认桌面。`"base"` 只改基础布局和外观，不切换。对象按唯一 name 找或新建，首次仅含指定组，既有场景保留其他组。activate 为 true 才切换，groupsFirst 按输入顺序把这些组放最前 |
| `style` | mode 为 auto/light/dark，theme 为 dawn/ocean/mist/night/daylight/cloud/sand，backgroundMode 为 theme/wallpaper，sidebar 为 pinned/autohide/hidden，sidebarPos 为 left/right，iconSize 为 auto/lg/md/sm。可调 sidebarWidth 48–84、sidebarGap 2–18、iconAreaWidth 0–2400、searchWidth 360–820、searchOpacity 0.1–1，以及 hideIconName、hideAddIcon、dockEnabled、wallpaperShuffle |
| `groups[]` | `id` 指定已有组，此时 name 是改名。缺 id 时按唯一 name 匹配本人私有组，没找到就新建。已有推送组仅当本人的目标和编辑权限完全相同才可按名复用。涉及他人或共享优先用 id。front 为 true 时按 items 顺序置顶，其余项保序，search 不进网格 |
| `items[]` 网站 | 新建须 name 和完整 url。按同组 URL 匹配，换地址、重名歧义或只改样式用 id。新建时自动匹配内置品牌，未命中用首字符。已有图片不自动覆盖。可设 `imageUrl`、`size` 等，见 [桌面](desktop.md)。pin 为 true 追加至个人 Dock，为 false 取消固定，最多 10 个，显示开关另设 |
| `items[]` 组件 | 按同组唯一 widget 类型或指定 id 更新。查 `nh catalog`。size 为 small/medium/large。config 在第一层合并，内层对象和数组需自行保留原项。新加第二个同类组件需用 POST /api/widgets，回读其 ID。仅传 id 可参与排序 |
| `push`、`roles` | 显式设置才会变更。示例见下文 |

前端以当前场景投影展示。对活动场景添加项目也会把对应分类纳入该场景。场景内重排只写个人布局，分类内容、组件配置及尺寸会影响所有引用处。切换回默认桌面、搭建仅含部分已有组的场景、调整复杂偏好时参照 [场景 API](desktop.md)。当前版本的增量偏好要求工作区返回匹配的 ownerId，旧版请根据实际支持的接口处理，避免盲目全量覆盖。

## Key、角色与资源权限

- `nh inspect` 返回的 `me.apiKeyScope` 是当前 Key 的范围。read 允许查询与预览，write 才能执行。预览仍需资源可见，计划涉及管理员操作时仍检查角色。
- 普通成员可新建和维护自己的分组，编辑有权修改的共享内容。分组或条目只读时，可引用现有项目 ID 调整个人场景顺序，或固定可见网站到自己的 Dock。不可改原组名称、图标、组件内容或基础排序。例如 `{"scene":{"name":"我的桌面"},"groups":[{"id":"G","items":[{"id":"I","pin":true}]}]}`。
- `roles` 和 `push` 仅管理员可配置。403 时说明权限限制，停止相应步骤。不要将写权限不足视为需要切换到管理员账户。

## 分组推送和角色

先查 `nh inspect`。用 `nh api GET /api/admin/users` 在本机按 username 查唯一用户 ID，尽量只提取所需字段。下面每行是一份独立的 JSON，G 和 U 均替换为真实本地 UUID。

```jsonl
{"groups":[{"id":"G","push":{"targetType":"user","targetUserId":"U","pushAllowEdit":false}}]}
{"groups":[{"id":"G","push":{"targetType":"role","targetRole":"user","pushAllowEdit":false}}]}
{"groups":[{"id":"G","push":{"targetType":"all","pushAllowEdit":false}}]}
{"groups":[{"id":"G","push":null}]}
{"roles":[{"id":"U","role":"admin"}]}
```

- 每个组只有一个推送目标，后写覆盖前值。all 包含匿名访客，role 精确匹配，guest 也向匿名开放。未明确授权公开时别用 all。ownerId 为空的组对登录用户原本可见。撤回推送不会取消组所有者、管理员或原有公共可见性。
- 共享会暴露整组，包括内部地址、便签内容与组件配置。pushAllowEdit 默认 false，开启可修改甚至删除原组。已推送组的非管理员即使是原主也要匹配受众且允许编辑才可写。变更受众并调整敏感内容时，先单独撤回并核验，再改内容，最后重新推送。
- 角色可选 user/admin/guest/superadmin。角色变化清除目标会话并撤销其所有 API Key。超管升降仅限超管，脚本拒绝自改。管理员降级可能删除其公开状态页，恢复角色无法找回。删除账号会级联删除其分组及定向推给他的组。没有普通用户新建 API，通常由 SSO 首次登录创建。
- push 后检查 `nh inspect --guest`。精确用户权限需用收件人的实际界面核对。管理员自己的 readOnly 不能证明受众可编辑。服务中心访问名单、空间读者与共享入口另见 [服务与部署](advanced.md)。

## 失败与恢复

- `--expect` 会对站点、账号、请求、工作区和涉及的用户角色列表比对指纹。写入跨多个请求，没有跨接口事务或持续加锁。冲突、权限错误或超时会停止，读最新数据再继续。
- sync 有变更且应用时保存到 `~/.navhub/backups/sync-*/`（或 `--backup-dir` 目录）。`before.json` 仅保存涉及组及项目、待改偏好键、原角色，`applied.jsonl` 记录成功步骤及新建 ID。文件含私人数据。它们是核对和补偿修改的依据，不是整站恢复包。
- 优先对照当前值恢复修改前字段，布局可用历史撤销。新建项只有确认仍是本次创建且无后续编辑后才考虑按 ID 删除。角色变更、外发、发布及删除可能有不可逆副作用。
- 源码依据为 `backend/src/handlers/{workspace,util,groups,admin/push,admin/users,prefs}.rs`、`backend/migrations/041_portal.sql` 和 `frontend/src/utils/scenes.ts`。
