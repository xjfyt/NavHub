// UX-6: 把审计日志的查询参数拼装抽成纯函数,便于单测,且与后端
// /api/admin/audit 的 clamp 行为对齐(limit 1..=500, offset >= 0)。

/** 审计日志的对象类型(kind)。与后端 util::audit 写入的取值一一对应。 */
export const AUDIT_KINDS: { id: string; label: string }[] = [
  { id: "layout", label: "桌面整理" },
  { id: "fleet", label: "设备与事件" },
  { id: "service", label: "服务中心" },
  { id: "group", label: "分组" },
  { id: "icon", label: "图标" },
  { id: "user", label: "用户" },
  { id: "widget", label: "小组件" },
  { id: "auth", label: "登录认证" },
  { id: "sso", label: "单点登录" },
  { id: "message", label: "系统消息" },
  { id: "settings", label: "系统设置" },
];

const VALID_KINDS = new Set(AUDIT_KINDS.map((k) => k.id));

export const DEFAULT_AUDIT_PAGE_SIZE = 50;

/** 后端 limit 上限,见 audit.rs 的 clamp(1, 500)。 */
export const AUDIT_MAX_LIMIT = 500;

export interface AuditFilterState {
  q: string;
  kind: string;
  page: number;
  pageSize: number;
}

export interface AuditParams {
  q?: string;
  kind?: string;
  limit: number;
  offset: number;
}

/**
 * 把 UI 的筛选状态转换为后端可识别的查询参数。
 * - 空白 q 视为未填(不下发)。
 * - 非法 kind 被忽略,避免下发后端不认识的过滤条件。
 * - pageSize 非法时回退到默认值,并夹到 [1, 500]。
 * - page 负值夹到 0,offset = page * pageSize。
 */
export function buildAuditParams(state: AuditFilterState): AuditParams {
  let limit = Math.floor(state.pageSize);
  if (!Number.isFinite(limit) || limit < 1) limit = DEFAULT_AUDIT_PAGE_SIZE;
  if (limit > AUDIT_MAX_LIMIT) limit = AUDIT_MAX_LIMIT;

  const page = Number.isFinite(state.page)
    ? Math.max(0, Math.floor(state.page))
    : 0;
  const offset = page * limit;

  const params: AuditParams = { limit, offset };

  const q = state.q.trim();
  if (q) params.q = q;

  if (state.kind && VALID_KINDS.has(state.kind)) params.kind = state.kind;

  return params;
}

/** 审计行为码 -> 中文。未知码去掉下划线后原样展示,避免 password_login 这类生词。 */
export const AUDIT_ACTION_LABELS: Record<string, string> = {
  "fleet.create": "登记设备",
  "fleet.mute": "调整设备静默",
  "fleet.rotate": "轮换设备令牌",
  "fleet.delete": "移除设备",
  "space.create": "新建空间",
  "space.update": "更新空间",
  "space.restore": "恢复空间模板",
  "space.delete": "删除空间",
  "portal.publish": "发布状态页",
  "portal.revoke": "撤销状态页",
  "service.create": "添加服务",
  "service.update": "编辑服务",
  "service.delete": "删除服务",
  "service.check": "请求检查服务",
  password_login: "密码登录",
  sso_login: "SSO 登录",
  first_sso_bind: "首次绑定 SSO",
  layout_drop: "拖动整理",
  layout_batch: "批量整理",
  layout_undo: "撤销整理",
  update_folder_item: "编辑文件夹内图标",
  delete_folder_item: "移除文件夹内图标",
  import_starter: "添加精选导航",
  create_icon: "添加图标",
  update_icon: "更新图标",
  delete_icon: "删除图标",
  merge_icons: "合并为文件夹",
  extract_folder_item: "移出文件夹",
  create_group: "创建分类",
  update_group: "更新分类",
  delete_group: "删除分类",
  create_widget: "添加小组件",
  upload: "上传文件",
  admin_update_user: "修改用户",
  admin_delete_user: "删除用户",
  update_settings: "更新系统设置",
  update_sso: "更新 SSO 配置",
  admin_create_message: "发送系统消息",
  admin_delete_message: "删除系统消息",
  push_group: "推送分类",
  unpush_group: "撤回推送",
  import_group: "导入分类",
};

export function humanizeAuditAction(action: string | null | undefined): string {
  const a = (action || "").trim();
  if (!a) return "—";
  if (AUDIT_ACTION_LABELS[a]) return AUDIT_ACTION_LABELS[a];
  return a.replace(/_/g, " ");
}

export function humanizeAuditActor(name: string | null | undefined): string {
  const n = (name || "").trim();
  if (!n || n.toLowerCase() === "system") return "系统";
  return n;
}
