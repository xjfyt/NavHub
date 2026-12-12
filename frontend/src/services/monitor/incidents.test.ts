import { it, expect } from "vitest";
import type { Service, Target } from "../api";
import { certificates, phase, type Alert } from "./incidents";
const now = 1800000000;
const target: Target = {
  id: "probe",
  kind: "http",
  tls: true,
  intervalSecs: 60,
  label: "入口",
};
const service = (days: number | null) =>
  ({
    canEdit: true,
    publicTarget: target.id,
    external: { state: "up", certDays: days },
  }) as Service;
it("证书按风险排序，旧采样可读，不从桌面网址推测监控类型", () => {
  const rows = certificates(
    [null, 90, 0, 14, -1, 3, 15].map(service),
    [target],
    now,
  );
  expect(rows.map((r) => r.status)).toEqual([
    "已过期",
    "不足 24 小时",
    "3 天",
    "14 天",
    "15 天",
    "90 天",
    "未取得证书",
  ]);
  expect(rows.map((r) => r.tone)).toEqual([
    "bad",
    "bad",
    "bad",
    "warn",
    "ok",
    "ok",
    "quiet",
  ]);
  expect(
    certificates(
      [{ ...service(null), publicUrl: "https://example.org" }],
      [{ ...target, tls: false }],
      now,
    ),
  ).toEqual([]);
});
it("优先使用精确时间，维护、失联和缺测都不能算有效", () => {
  const s = service(20);
  const precise = {
    ...s,
    external: { ...s.external!, certExpiresAt: now + 5000 },
  };
  const stale = {
    ...precise,
    external: { ...precise.external, state: "stale" as const },
  };
  const cards = certificates(
    [precise, stale, { ...s, maintenance: true }, { ...s, canEdit: false }],
    [target],
    now,
  );
  expect(cards.map((r) => r.tone)).toEqual(["bad", "quiet", "quiet"]);
});
it("告警确认与恢复相互独立，结束后归入历史", () => {
  const a = { acknowledgedAt: null, endedAt: null, muted: false } as Alert;
  expect(phase(a)).toBe("open");
  expect(phase({ ...a, acknowledgedAt: now })).toBe("seen");
  expect(phase({ ...a, muted: true })).toBe("muted");
  expect(phase({ ...a, muted: true, endedAt: now })).toBe("closed");
});
