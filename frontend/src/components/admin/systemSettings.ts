// 002_seed.sql 的初始配置位于 system，管理页历来只 PATCH 单个顶层键。
// 读取时尊重显式保存的 false，不能在读取或保存时重写旧 system 对象。
const legacyKeys = {
  auto_assign_user_role: "auto_assign_role",
  enable_drag_sort: "enable_drag",
  enable_iframe_preview: "enable_iframe",
  enable_audit_log: "audit_enabled",
  public_access: "public_access",
  developer_mode: "dev_mode",
} as const;

export type SystemSettingKey = keyof typeof legacyKeys;

export function readSystemSetting(
  settings: Record<string, unknown>,
  key: SystemSettingKey,
): boolean | undefined {
  const current = settings[key];
  if (typeof current === "boolean") return current;
  const system = settings.system;
  if (!system || typeof system !== "object" || Array.isArray(system))
    return undefined;
  const legacy = (system as Record<string, unknown>)[legacyKeys[key]];
  if (key === "auto_assign_user_role" && typeof legacy === "string")
    return legacy === "user";
  return typeof legacy === "boolean" ? legacy : undefined;
}
