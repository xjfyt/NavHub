import type { Draft, Service } from "./api";
import { validAddress } from "./network";
export type Source = { name: string; url: string | null; category: string };
export function fromSource(source?: Source): Draft {
  let publicUrl = "";
  if (source?.url && validAddress(source.url)) {
    const url = new URL(source.url);
    publicUrl = url.origin + url.pathname;
  }
  return {
    name: source?.name.slice(0, 80) ?? "",
    category: source?.category.slice(0, 40) ?? "",
    publicUrl,
    localUrl: "",
    description: "",
    shared: false,
    shareLocal: false,
    maintenance: false,
    publicTarget: "",
    localTarget: "",
  };
}
export function toDraft(s: Service | Draft): Draft {
  return {
    name: s.name.trim(),
    category: s.category.trim(),
    description: s.description.trim(),
    publicUrl: s.publicUrl.trim(),
    localUrl: s.localUrl.trim(),
    shared: s.shared,
    shareLocal: s.shared && !!s.localUrl.trim() && s.shareLocal,
    maintenance: s.maintenance,
    publicTarget: s.publicUrl.trim() ? s.publicTarget : "",
    localTarget: s.localUrl.trim() ? s.localTarget : "",
  };
}
export function validate(d: Draft): string {
  if (!d.name) return "请填写服务名称";
  if (!d.publicUrl && !d.localUrl) return "请至少填写一个访问地址";
  if (
    (d.publicUrl && !validAddress(d.publicUrl)) ||
    (d.localUrl && !validAddress(d.localUrl))
  )
    return "请填写不含账号和密码的完整 HTTP 或 HTTPS 地址";
  if (d.shared && !d.publicUrl && !d.shareLocal)
    return "仅有内网地址的服务需要同时共享内网入口";
  return "";
}
