import { fromSource } from "../draft";
import { validAddress } from "../network";
import type { Draft, Directory } from "../api";

export const maxBytes = 512 * 1024;
const fields = ["name", "category", "description", "publicUrl", "localUrl"];
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
const badText = (s: string) =>
  Array.from(s).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
function readField(value: unknown, limit: number) {
  if (value === undefined) return "";
  if (
    typeof value !== "string" ||
    badText(value) ||
    Array.from(value).length > limit
  )
    throw Error("字段超长或格式错误");
  return value.trim();
}
function address(value: unknown) {
  const s = readField(value, 2048);
  if (!s) return "";
  if (
    !validAddress(s) ||
    !/^https?:\/\/[^/]+/.test(s) ||
    /[?#]/.test(s) ||
    s.split("/")[2].includes("@") ||
    new TextEncoder().encode(s).length > 2048
  )
    throw Error("地址必须为不含凭据、查询串和锚点的 HTTP(S) 链接");
  return s;
}

export function parseManifest(raw: unknown): Draft[] {
  if (
    !record(raw) ||
    raw.version !== 1 ||
    !Array.isArray(raw.items) ||
    raw.items.length > 128 ||
    Object.keys(raw).some((k) => !["version", "items"].includes(k))
  )
    throw Error("请选择版本为 1 且不超过 128 项的发现清单");
  return raw.items.map((entry: unknown, i: number) => {
    try {
      if (!record(entry) || Object.keys(entry).some((k) => !fields.includes(k)))
        throw Error("存在未授权字段");
      const name = readField(entry.name, 80),
        publicUrl = address(entry.publicUrl),
        localUrl = address(entry.localUrl);
      if (!name || (!publicUrl && !localUrl)) throw Error("缺少名称或入口");
      return {
        ...fromSource(),
        name,
        publicUrl,
        localUrl,
        category: readField(entry.category, 40) || "Docker",
        description: readField(entry.description, 300),
      };
    } catch (e) {
      throw Error(
        "第 " +
          (i + 1) +
          " 项" +
          (e instanceof Error ? e.message : "格式不正确"),
        { cause: e },
      );
    }
  });
}
function key(s: string) {
  if (!validAddress(s)) return "";
  const url = new URL(s);
  return url.origin + url.pathname;
}

export function duplicates(rows: Draft[], directory: Directory) {
  const seen = new Set(
    directory.items.flatMap((item) => [
      key(item.publicUrl),
      key(item.localUrl),
    ]),
  );
  return rows.map((draft) => {
    const keys = [key(draft.publicUrl), key(draft.localUrl)].filter(Boolean);
    if (keys.some((url) => seen.has(url))) return true;
    keys.forEach((url) => seen.add(url));
    return false;
  });
}
