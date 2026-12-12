import type { Network, Service, Sample } from "./api";
export function validAddress(value: string) {
  if (!/^https?:\/\//i.test(value) || /[\s\\]/.test(value)) return false;
  try {
    const url = new URL(value);
    return !!url.hostname && !url.username && !url.password;
  } catch {
    return false;
  }
}
export function chooseScope(
  network: Network,
  localHosts: string[],
  hostname: string,
): Sample["scope"] {
  if (network !== "auto") return network;
  const normalize = (s: string) => s.toLowerCase().replace(/\.$/, "");
  return hostname &&
    localHosts.some((h) => normalize(h.trim()) === normalize(hostname))
    ? "internal"
    : "external";
}
export function resolveEndpoint(
  s: Service,
  network: Network,
  localHosts: string[],
  hostname = globalThis.location?.hostname ?? "",
): { scope: Sample["scope"]; url: string; sample: Sample | null } {
  const local =
    chooseScope(network, localHosts, hostname) === "internal" && !!s.localUrl;
  const link = local ? s.localUrl : s.publicUrl;
  return {
    scope: local ? "internal" : "external",
    url: validAddress(link) ? link : "",
    sample: local ? s.internal : s.external,
  };
}
