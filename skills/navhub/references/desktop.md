# 桌面配置参考

本文路径均从 `/api` 下开始，示例是 HTTP 请求体。将 G、H、I、W、F、C、U 等占位符替换为本次读取的实际 UUID。先用 `GET /workspace` 看原始的 `groups`、`icons`、`widgets` 和 `preferences.tweaks.activeScene`。区分默认桌面、当前场景和指定场景。改后回读原始数据，再按场景投影核对可见内容。

## 分类、站点与图标

- `POST /groups` 传 `{"name":"研发","icon":"code"}`。更新 `PATCH /groups/G` 仅传变动的 `name` 或 `icon`。分类图形名称可参考 `frontend/src/components/Icon.tsx`。
- `POST /workspace/starter` 仅传 `{"name":"开发资源"}`。内置名称还包括 AI 首页、技术论坛、常用工具、影音娱乐。每次都新建，重名追加编号。返回 `{id}` 后回读，避免重复导入。
- `POST /icons` 可传下列字段。定位已有站点时保留路径、查询和片段，检查 `folderItems` 中是否已有同一链接。

```json
{"groupId":"G","name":"GitHub","url":"https://github.com/","size":"sq","imageUrl":"/brands/github.svg","imageStyle":"plain","imageRadius":"rounded"}
```

- `PATCH /icons/I` 省略的键保持不变。显式 `null` 可清空 `url/sub/title/cta/letter/imageUrl`，如 `{"imageUrl":null,"letter":"研","color":3}`。图片样式 `plain/framed`，圆角 `rounded/square`，字号 `fontSize=sm/md/lg`，对齐 `textAlign=left/center/right`。移动、合并使用下文的事务接口。
- [离线目录](../assets/catalog.json) 的 `brands` 用小写 hostname 去掉开头的 `www.` 和末尾的点后精确查找。命中则用 `/brands/<id>.svg`，未知品牌不可拼接。内置线条图标如 `builtin:code`，清单见 `frontend/src/components/add-icon-modal/constants.ts`。
- 需要查公网图标时，`GET /favicon/search?url=https%3A%2F%2Fexample.org` 仅发送编码后的站点源，可含端口。返回的数组中选合适的代理 `url` 原样保存。也可用 `/api/favicon?url=https%3A%2F%2Fexample.org&sz=128`，抓取失败可能只显示字符。内网站点优先内置图、字符或用户提供的图片。
- 用户提供图片可用 `POST /upload?purpose=icon`，以 multipart 字段 `file` 上传，把响应的 `url` 写入 `imageUrl`。上传和更新图标是两次操作，失败后先核对上传结果。
- 源码见 `backend/src/models/icon.rs`、`backend/src/handlers/{icons,starter}.rs`、`frontend/src/utils/{brandIcons,iconSources}.ts`。

## 组件

`POST /widgets` 的示例为 `{"groupId":"G","widget":"clock","wSpan":6,"wRow":3,"config":{"timeZone":"Asia/Shanghai","hour12":false}}`。查离线目录 `widgets[id]` 得到显示名与默认档位。类型必须来自前端注册表，后端接受字符串本身不保证可渲染。

| 档位 | wSpan × wRow 存储值 | 桌面占格 |
| --- | --- | --- |
| small | 6 × 3 | 3 × 1 |
| medium | 6 × 6 | 2 × 2 |
| large | 12 × 5 | 4 × 2 |

`PATCH /widgets/W` 调尺寸时只发 `wSpan` 和 `wRow`。改设置时先与最新 `config` 合并，接口会替换整个对象。待办、笔记、播放列表等数组需按条目 ID 保留无关内容。类型不能用 PATCH 替换。同组允许多个同类型组件，更新时用 ID 或唯一特征消歧。

| 类型 | config 示例或注意事项 |
| --- | --- |
| weather | `{"city":"上海","unit":"c"}`，华氏度用 `f` |
| countdown | `{"title":"发布日","targetDate":"2027-01-15","mode":"down"}`，正计时用 `up` |
| pomodoro | `{"workMin":25,"breakMin":5}`，整数范围分别为 1–180 和 1–60 |
| todo / notes | `{"items":[{"id":"t1","t":"整理书签","done":false}]}` / `{"text":"记录"}` |
| markdown | `notes` 数组每条有 `id,title,color,content,updatedAt`，时间为毫秒，`activeId` 指向实际条目 |
| rss / news | `{"source":"weibo"}` 是热搜源，`{"channel":"top"}` 是新闻频道 |
| search | `{"placeholder":"搜索"}`，独立悬浮在分类顶部，排除在常规网格外 |
| iframe | `{"url":"https://dash.example.org/","title":"仪表盘"}`。主机须与 `workspace.iframeWhitelist` 中某项相同或为其子域，空列表禁止嵌入。对端仍可能拒绝显示 |

其余类型对照 `frontend/src/widgets/{index,feeds,life,tools}.tsx`、实际组件和 `frontend/src/components/WidgetEditModal.tsx`。演示数据仅用于查格式。仓库前端依赖已安装时运行 `node scripts/update-navhub-catalog.mjs --check` 检查目录，移除 `--check` 从应用注册表和品牌清单重新生成。

## 混排、移动与文件夹

默认桌面用 `POST /groups/G/reorder-items`。将该组所有非 search 组件与顶层图标按 `sortOrder` 稳定排序，同序时组件在前，重排指定部分后带回其余条目。每个 ID 恰好一次，不传空数组。保留原 `gridX/gridY` 到 `x/y`，按需置空。

```json
{"order":[{"type":"widget","id":"W","x":null,"y":null},{"type":"icon","id":"I","x":null,"y":null}]}
```

`sq/circle-size` 占 1×1，`pill-size` 占 3×1，`lg` 占 2×2。文件夹可用 `lg-4/lg-9` 在 2×2 区域预览多个子项。前端按顺序、尺寸、可用宽度自动填补空位，不能靠写坐标保证固定行列。需要精确视觉效果时在目标视口验收。参见 `frontend/src/hooks/useNavDnd.ts` 和 `frontend/src/utils/navLayout.ts`。

`POST /workspace/drop` 单次完成移动、合并或拆分。以下各行为独立请求。

```jsonl
{"kind":"widget","id":"W","sourceGroupId":"G","targetGroupId":"H","index":0}
{"kind":"icon","id":"I","sourceGroupId":"G","targetGroupId":"H","targetId":"F"}
{"kind":"folder-item","id":"C","sourceFolderId":"F","sourceGroupId":"G","targetGroupId":"G","index":2}
{"kind":"dissolve","id":"F","sourceGroupId":"G","targetGroupId":"G"}
```

- `index` 是移除源项之后的零基位置，省略追加。仅指定目标组时移动，指定 `targetId` 则合并进目标图标或文件夹。移动可能清空相关网格的旧坐标。
- 合并普通图标时目标 ID 变成文件夹，目标的原链接获得新 ID。合并文件夹会摊平子项。取出或删除子项后，只剩一个子项会折叠回普通图标，空文件夹会消失。回读后再执行下一步。解散文件夹用 `dissolve` 保留子项。
- `PATCH /icons/F/items/C` 改单个子项，`POST /icons/F/reorder-folder-items` 传 `{"order":["C1","C2"]}`，须列出全部子项。
- `POST /workspace/batch` 传 `{"ids":["I1","I2"],"sourceGroupId":"G","targetGroupId":"G","merge":true}`，同组 2–100 个顶层图标合并到原网格顺序最前的一个。跨组移动用 `merge:false` 和不同的目标组，1–100 个。
- 记录返回的 `undoId`。重排返回 204 时，可对比前后的 `GET /workspace/history`，按操作和组确认唯一新增项。`POST /workspace/drop/undo` 传 `{"undoId":"U"}`，仅适用于仍匹配的布局历史，最近 10 条、30 分钟内有效。遇到 409 重新读取，勿盲目重放。普通创建、删除与偏好修改无此保证。
- 源码见 `backend/src/handlers/layout/{mod,board,store}.rs`。

## 场景、外观与搜索

从 `GET /me/preferences` 取 `ownerId` 与 `tweaks`，使用 `PATCH /me/preferences`。增量写入只在顶层合并，`removeTweaks` 删除顶层键，删除时也要带对象形式的 `tweakDelta`。避免把整份 `tweaks` 与增量混用。

下例创建并选中仅含 G 的独立场景。新键用随机唯一的 `scene/<标识>`。名称唯一且避开“默认桌面”，至少保留一个有效分类。若要沿用当前外观，先复制当前场景适用的样式字段再覆盖指定键。

```json
{
  "ownerId":"U",
  "tweakDelta":{
    "scene/abc":{
      "name":"研发专注","groupIds":["G"],
      "style":{"theme":"ocean","mode":"dark","backgroundMode":"theme","sidebar":"autohide","iconAreaWidth":920},
      "layouts":{"G":[{"type":"widget","id":"W","x":null,"y":null},{"type":"icon","id":"I","x":null,"y":null}]}
    },
    "activeScene":"scene/abc"
  }
}
```

- 修改场景时读最新 `tweaks[键]`，保留未动的 `style`、`layouts`、`groupIds` 和其他字段，回写这个完整的场景对象。切回默认桌面用 `{"ownerId":"U","tweakDelta":{},"removeTweaks":["activeScene"]}`，保留场景本身。
- 个人分类顺序用场景的 `groupIds`。新分类要出现在指定场景中需追加 ID。当前前端不会按 `sidebarOrder` 重排初始工作区。`POST /groups/reorder` 在管理员下改动全局顺序。
- 场景内的混排只改 `layouts[G]`。跨组移动、合并、增删内容、修改站点或组件会影响复用该分类的所有场景。要独立内容则建新分类。
- 主题、壁纸、侧栏、图标区域、Dock、启动器顺序与搜索框外观在活动场景的 `style` 内，默认桌面写顶层。固定壁纸同时设 `backgroundMode:"wallpaper"`、`wallpaperShuffle:false`、`wallpaperUrl`、`wallpaperMediaType`，具体元数据参考 `frontend/src/components/tweaks/WallpaperSection.tsx`。
- `POST /me/engines` 传 `{"name":"文档","url":"https://example.org/search?q={q}"}`，返回完整数组。默认引擎使用顶层 `tweakDelta.searchEngine` 写引擎 ID。编辑自定义引擎需按 ID 修改最新数组，再在偏好请求体顶层传 `customEngines`。
- 作用域清单与投影见 `frontend/src/utils/scenes.ts`，同步见 `frontend/src/hooks/useSyncedTweaks.ts`、`backend/src/handlers/prefs.rs`。

## 数据迁移与恢复边界

| 格式 | 用途与限制 |
| --- | --- |
| `GET /me/export` | 个人数据导出，仅含本人拥有的分类，上传图是引用。没有对应的整包导入接口 |
| `GET /admin/groups/G/export` → `POST /admin/groups/import` | 用原始 `{group,icons,widgets}` 包迁移一个分类，可带图片资产。导入新建未推送分类并重新分配 UUID，需重新处理坐标和场景引用，勿重复提交 |
| `navhub-layout` v1 | 前端“分享主题与布局”文件，最大 128 KB，只带可移植外观与相对排列。无法还原链接、名称、ID、个人壁纸或组件内容 |

恢复小改动优先使用操作前保存的目标字段和顺序。导出可能包含私人链接、笔记及其他个人数据，限制存放范围，勿提交到仓库。源码见 `backend/src/handlers/{me_export,admin/push}.rs` 和 `frontend/src/utils/scenes.ts`。
