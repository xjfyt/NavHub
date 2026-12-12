import type { Draft, Target } from "./api";

// Never build URLs from user-controlled names, hostnames or image paths.
const marks = new Map<string, string>();
for (const id of [
  "1panel",
  "adguard-home",
  "alist",
  "authentik",
  "beszel",
  "caddy",
  "clickhouse",
  "elasticsearch",
  "gitea",
  "gitlab",
  "glances",
  "grafana",
  "headplane",
  "headscale",
  "home-assistant",
  "immich",
  "jellyfin",
  "mariadb",
  "minio",
  "mongodb",
  "mysql",
  "nextcloud",
  "nginx-proxy-manager",
  "nginx",
  "ollama",
  "open-webui",
  "openlist",
  "outline",
  "portainer",
  "postgres",
  "prometheus",
  "proxmox",
  "qbittorrent",
  "rabbitmq",
  "redis",
  "syncthing",
  "synology-dsm",
  "tailscale",
  "traefik",
  "truenas",
  "uptime-kuma",
  "valkey",
  "vaultwarden",
  "watchtower",
])
  marks.set(id, "projects/" + id + ".svg");
marks.set("docker", "brands/docker.svg");
marks.set("navhub", "icon.svg");
marks.set("casdoor", "projects/casdoor.png");
marks.set("openresty", "projects/openresty.webp");
marks.set("rustfs", "projects/rustfs.png");

const aliases = new Map([
  ["postgresql", "postgres"],
  ["postgres-exporter", "postgres"],
  ["redis-exporter", "redis"],
  ["proxmox-ve", "proxmox"],
  ["immich-server", "immich"],
  ["immich-machine-learning", "immich"],
  ["uptimekuma", "uptime-kuma"],
  ["homeassistant", "home-assistant"],
  ["adguardhome", "adguard-home"],
  ["portainer-ce", "portainer"],
  ["portainer-ee", "portainer"],
  ["grafana-oss", "grafana"],
  ["gitlab-ce", "gitlab"],
  ["gitlab-ee", "gitlab"],
  ["mongo", "mongodb"],
  ["openwebui", "open-webui"],
  ["headscale-ui", "headscale"],
  ["beszel-agent", "beszel"],
  ["qbittorrent-nox", "qbittorrent"],
]);
function exact(key: string) {
  const id = aliases.get(key) ?? key;
  return marks.has(id) ? id : undefined;
}

// Match bounded words, with the longest product name winning at each position.
// A composite label like “Redis / PostgreSQL” cannot identify one project.
function byName(input: string) {
  const words = input
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  let match: string | undefined;
  for (let i = 0; i < words.length;) {
    let n = Math.min(3, words.length - i);
    for (; n > 0; n--) {
      const id = exact(words.slice(i, i + n).join("-"));
      if (id) {
        if (match && match !== id) return;
        match = id;
        break;
      }
    }
    i += n || 1;
  }
  return match;
}
export type Identity = {
  name?: string;
  kind?: string;
  image?: string;
  service?: Draft & { canEdit?: boolean };
  targets?: Target[];
  scope?: "external" | "internal";
};
function fromKind(kind: string) {
  return kind === "kuma" ? "uptime-kuma" : exact(kind);
}
function identify({
  name,
  kind,
  image,
  service,
  targets,
  scope,
}: Identity): string | undefined {
  if (kind) return fromKind(kind);
  if (image) {
    const repo = image
      .split("@", 1)[0]
      .split("/")
      .at(-1)!
      .split(":", 1)[0]
      .toLowerCase();
    // A container named “immich-db” running postgres is the database.
    return exact(repo);
  }
  if (service && service.canEdit !== false) {
    const ids =
      scope === "external"
        ? [service.publicTarget]
        : scope === "internal"
          ? [service.localTarget]
          : [service.publicTarget, service.localTarget];
    const matches = new Set(
      targets
        ?.filter((t) => ids.includes(t.id))
        .map((t) => fromKind(t.kind))
        .filter(Boolean),
    );
    if (matches.size === 1) return matches.values().next().value;
    if (matches.size > 1) return;
  }
  return byName(service?.name ?? name ?? "");
}

export function projectMark(input: Identity) {
  const id = identify(input);
  const path = id && marks.get(id);
  return path ? { id, src: import.meta.env.BASE_URL + path } : undefined;
}
