import { ROLES } from "../../../constants/design";
import type { AdminUser, MessageTargetType } from "../../../types";

export const roleLabel = (id: string) =>
  ROLES.find((r) => r.id === id)?.label.split(" ")[0] ?? id;

export function matchesText(
  query: string,
  ...fields: (string | null | undefined)[]
) {
  const text = fields.join(" ").toLowerCase();
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

export function userName(user: AdminUser) {
  return user.displayName && user.displayName !== user.username
    ? user.displayName + " (@" + user.username + ")"
    : user.username;
}

export function filterUsers(
  users: AdminUser[],
  q: string,
  role = "",
  source = "",
) {
  return users.filter(
    (user) =>
      (!role || user.role === role) &&
      (!source || source === (user.casdoorBound ? "sso" : "local")) &&
      matchesText(q, user.username, user.displayName, user.email),
  );
}

export function audience(
  users: AdminUser[],
  type: MessageTargetType,
  role?: string | null,
  id?: string | null,
) {
  if (type === "all") return "全体用户";
  if (type === "role") return roleLabel(role ?? "");
  const target = users.find((u) => u.id === id);
  return target ? userName(target) : "";
}

export function validWebLink(value: string) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function messageIssue(
  form: { title: string; content: string; linkUrl: string; expiresAt: string },
  now: number,
) {
  if (!form.title.trim()) return "请输入消息标题";
  if (!form.content.trim()) return "请输入消息正文";
  if (form.linkUrl.trim() && !validWebLink(form.linkUrl))
    return "链接需要以 http:// 或 https:// 开头";
  if (form.expiresAt && !(Date.parse(form.expiresAt) > now))
    return "过期时间须晚于当前时间";
  return "";
}
