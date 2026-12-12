import { request } from "../api";

export type Network = "auto" | "external" | "internal";
export interface Target {
  id: string;
  label: string;
  kind: string;
  intervalSecs: number;
  tls?: boolean;
}
export interface Sample {
  scope: Exclude<Network, "auto">;
  state: "up" | "slow" | "down" | "stale" | "unknown";
  checkedAt: number;
  latencyMs: number | null;
  httpStatus: number | null;
  certDays: number | null;
  certExpiresAt?: number | null;
  reason: string;
  metrics: Record<string, string>;
}
export interface Draft {
  name: string;
  description: string;
  category: string;
  publicUrl: string;
  localUrl: string;
  shared: boolean;
  shareLocal: boolean;
  maintenance: boolean;
  publicTarget: string;
  localTarget: string;
}
export interface Service extends Draft {
  id: string;
  canEdit: boolean;
  external: Sample | null;
  internal: Sample | null;
}
export interface Space {
  id: string;
  canEdit: boolean;
  owner: string;
  readers: string[];
  name: string;
  revision: number;
  serviceIds: string[];
}
export type Portable = Pick<
  Draft,
  "name" | "description" | "category" | "publicUrl" | "localUrl"
>;
export type SpaceInput = Pick<
  Space,
  "name" | "revision" | "serviceIds" | "readers"
> & { restore?: Portable[] };
export interface Directory {
  spaces?: Space[];
  items: Service[];
  targets: Target[];
  localHosts: string[];
}
export interface History {
  samples: Sample[];
  uptime24h: number | null;
  uptime7d: number | null;
  uptime30d: number | null;
}

const endpoint = (id: string) => "/api/services/" + encodeURIComponent(id);
export const serviceApi = {
  saveSpace: (input: SpaceInput, id?: string) =>
    request<{ id: string }>(
      "/api/service-spaces" + (id ? "/" + encodeURIComponent(id) : ""),
      { method: id ? "PUT" : "POST", body: JSON.stringify(input) },
    ),
  deleteSpace: (space: Space) =>
    request<void>(
      "/api/service-spaces/" +
        encodeURIComponent(space.id) +
        "?revision=" +
        space.revision,
      { method: "DELETE" },
    ),
  list: (signal?: AbortSignal) =>
    request<Directory>("/api/services", { signal }),
  create: (draft: Draft) =>
    request<Service>("/api/services", {
      method: "POST",
      body: JSON.stringify(draft),
    }),
  edit: (id: string, draft: Draft) =>
    request<Service>(endpoint(id), {
      method: "PUT",
      body: JSON.stringify(draft),
    }),
  remove: (id: string) => request<void>(endpoint(id), { method: "DELETE" }),
  check: (id: string) =>
    request<void>(endpoint(id) + "/check", { method: "POST" }),
  history: (id: string, signal?: AbortSignal) =>
    request<History>(endpoint(id) + "/history", { signal }),
};
