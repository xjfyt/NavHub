export const statuses = {
  unhealthy: "异常",
  starting: "检查启动中",
  healthy: "健康",
  none: "未配置健康检查",
  unknown: "状态未知",
};
type Health = keyof typeof statuses;
type Container = {
  name: string;
  app: string;
  category: string;
  status: string;
  health: Health;
};

function health(status: string): Health {
  if (!status.startsWith("Up ")) return "unknown";
  if (status.endsWith("(unhealthy)")) return "unhealthy";
  if (status.endsWith("(healthy)")) return "healthy";
  if (status.endsWith("(health: starting)")) return "starting";
  return status.includes("(") ? "unknown" : "none";
}

function validField(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 128 &&
    !!value.trim() &&
    !/\p{C}/u.test(value)
  );
}

export function parseSnapshot(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw Error("格式错误");
  const entries = Object.entries(raw);
  if (entries.length > 2048) throw Error("容器数量超限");
  const groups = new Map<string, Container[]>();
  for (const [key, value] of entries) {
    if (
      !/^[\w.-]{1,255}\/[\w.-]{1,255}$/.test(key) ||
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      Object.keys(value).length !== 3
    )
      throw Error("容器字段错误");
    const { app, category, status } = value as Record<string, unknown>;
    if (!validField(app) || !validField(category) || !validField(status))
      throw Error("容器字段错误");
    const [host, name] = key.split("/");
    const rows = groups.get(host) ?? [];
    rows.push({ name, app, category, status, health: health(status) });
    groups.set(host, rows);
  }
  return Array.from(groups, ([host, rows]) => {
    const counts: Record<Health, number> = {
      unhealthy: 0,
      starting: 0,
      healthy: 0,
      none: 0,
      unknown: 0,
    };
    for (const row of rows) counts[row.health]++;
    return { host, rows, counts };
  });
}
