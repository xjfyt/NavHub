import type { Service, Target } from "../api";
import { eventLabels } from "../fleet/model";

export const labels = {
  ...eventLabels,
  down: "连续两次检查不可用",
  certificate: "证书即将到期",
};
export type Alert = {
  id: string;
  sourceId: string;
  source: "service" | "host" | "backup";
  name: string;
  kind: keyof typeof labels;
  urgent: boolean;
  startedAt: number;
  endedAt: number | null;
  acknowledgedAt: number | null;
  muted: boolean;
  containers: string[];
  drives: string[];
};
export function phase(a: Alert) {
  if (a.endedAt != null) return "closed";
  if (a.muted) return "muted";
  return a.acknowledgedAt != null ? "seen" : "open";
}

export function certificates(
  services: Service[],
  targets: Target[],
  now: number,
) {
  const configured = new Map(targets.map((t) => [t.id, t]));
  return services
    .filter((s) => s.canEdit)
    .flatMap((s) =>
      (["external", "internal"] as const).flatMap((scope) => {
        const id = scope === "external" ? s.publicTarget : s.localTarget;
        if (!id) return [];
        const target = configured.get(id);
        const sample = s[scope];
        if (
          !target?.tls &&
          target?.kind !== "https" &&
          sample?.certDays == null &&
          sample?.certExpiresAt == null
        )
          return [];
        const end = sample?.certExpiresAt;
        const days =
          end == null
            ? (sample?.certDays ?? null)
            : Math.floor((end - now) / 86400);
        const unknown =
          days == null || sample?.state === "stale" || s.maintenance;
        const tone = unknown
          ? "quiet"
          : days <= 3
            ? "bad"
            : days <= 14
              ? "warn"
              : "ok";
        const status = s.maintenance
          ? "维护中"
          : sample?.state === "stale"
            ? "样本过期"
            : days == null
              ? "未取得证书"
              : days < 0
                ? "已过期"
                : days === 0
                  ? "不足 24 小时"
                  : days + " 天";
        return [{ s, scope, sample, target, days, end, tone, status }];
      }),
    )
    .sort(
      (a, b) =>
        Number(a.tone === "quiet") - Number(b.tone === "quiet") ||
        (a.days ?? Infinity) - (b.days ?? Infinity),
    );
}

export function timeline(rows: Alert[], anchor: Alert, minutes: number) {
  return rows
    .flatMap((r) => {
      const sameSource =
        r.source === anchor.source && r.sourceId === anchor.sourceId;
      return (["startedAt", "acknowledgedAt", "endedAt"] as const).flatMap(
        (step) => {
          const at = r[step];
          if (at == null || Math.abs(at - anchor.startedAt) > minutes * 60)
            return [];
          return [{ at, step, r, sameSource }];
        },
      );
    })
    .sort((a, b) => a.at - b.at);
}
