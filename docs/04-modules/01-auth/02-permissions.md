# 角色与权限

> **对应代码**
> - `backend/src/auth/mod.rs`、`backend/src/models/user.rs`
>
> **维护提示** — 修改角色权限逻辑时同步更新本文档。
> **最后验证** — 2026-12-12（文档结构与本地链接）

本文档是角色 / 权限矩阵的唯一权威来源。管理后台不再单独展示「角色 / 权限」页（v0.1.7+），如需对照角色行为请阅读本文。

## 一、四个角色

| 角色 | 来源 | 特点 |
|---|---|---|
| `superadmin` | 首次启动自动创建 + 可 SSO 绑定 | 全局唯一推荐只保留 1 个；独占 SSO 配置；可用账号密码登录 |
| `admin` | 由 superadmin 晋升 | 所有后台权限，无 SSO 配置入口 |
| `user` | 首次 SSO 登录默认 | 可编辑自有分类和明确授予编辑权的推送分类 |
| `guest` | 登录角色与匿名访问分开处理 | 只读 |

[个人 API Key](../../02-getting-started/05-api-keys.md) 只会限制原有权限。只读范围允许 GET 和 HEAD，读写范围仍须满足角色、归属、推送与服务中心授权。已登录 guest 只能使用只读 Key，匿名访客不能创建。管理本人的 Key 和修改密码要求浏览器登录会话。

## 二、9 条权限位

| key | 说明 | superadmin | admin | user | guest |
|---|---|:-:|:-:|:-:|:-:|
| `view_nav` | 查看导航页 | ✅ | ✅ | ✅ | ✅ |
| `use_widgets` | 使用小组件 | ✅ | ✅ | ✅ | ❌ |
| `edit_own_nav` | 编辑自有分类/图标 | ✅ | ✅ | ✅ | ❌ |
| `reorder_sidebar` | 调整侧边栏顺序 | ✅ | ✅ | ✅ | ❌ |
| `edit_pushed_wallpaper` | 改推送分类壁纸 | ✅ | ✅ | ✅ | ❌ |
| `manage_groups` | 管理全局分类 / 推送 | ✅ | ✅ | ❌ | ❌ |
| `manage_users` | 管理用户与角色 | ✅ | ✅ | ❌ | ❌ |
| `manage_sso` | SSO 接入配置 | ✅ | ❌ | ❌ | ❌ |
| `audit_log` | 查看审计日志 | ✅ | ✅ | ❌ | ❌ |

服务中心另有[成员访问名单](../../02-getting-started/04-first-workspace.md#三限制服务中心访问)。管理员和超级管理员可进入，普通成员按配置校验本地账号和 SSO 关联。公开状态页和站内共享的权限各自独立，详见[服务可见性](../07-services/01-overview.md)。

## 三、登录方式矩阵

|  | 账号密码 | Casdoor SSO |
|---|:-:|:-:|
| `superadmin` | ✅ | ✅ (可绑定) |
| `admin` / `user` / `guest` | ❌ | ✅ |

超管首次 SSO 登录时，若 Casdoor 返回的 email 与 superadmin 记录匹配，则自动把 `casdoor_id` 绑定到超管账号。

## 四、推送分类（关键业务）

- 推送目标可以是全部、指定角色或指定用户。普通成员只有命中目标且启用 `pushAllowEdit` 时才能修改共享内容。
- 推送分类的 icons / widgets 由后台统一维护，命中目标的用户共享同一份基础布局
- 普通用户针对推送分类的个性化：
  - **壁纸**：存于 `user_preferences.pushed_group_wallpapers = { group_id: theme }`
  - **侧边栏顺序**：存于 `user_preferences.sidebar_order = [group_id, ...]`
- 取消推送后，原受众失去共享访问权，管理员仍可维护分类

## 五、后端权限实现

- 中间件 `require_login()`：注入 `User { id, role }` extension
- `require_at_least_admin`：拦截角色不足请求返回 403
- handler 内做细粒度检查（例如编辑 icon 前确认 `group.owner_id == user.id || user.role in [admin, superadmin]`）

---
- 上一篇：[01-overview.md](./01-overview.md)
- 下一篇：[02-database/01-overview.md](../02-database/01-overview.md)
- [返回文档中心](../../README.md)
