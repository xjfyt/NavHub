import { renderToStaticMarkup } from "react-dom/server";
import { it, expect } from "vitest";
import type { Sample } from "./api";
import { LatencyChart } from "./LatencyChart";

const at = (
  checkedAt: number,
  latencyMs: number | null,
  scope: Sample["scope"] = "external",
  state: Sample["state"] = "up",
): Sample => ({
  checkedAt,
  latencyMs,
  scope,
  state,
  httpStatus: 200,
  certDays: null,
  reason: "",
  metrics: {},
});
const render = (samples: Sample[]) =>
  renderToStaticMarkup(<LatencyChart samples={samples} />);

it("只显示有效读数，无样本或所有探测失败时不绘制伪曲线", () => {
  for (const samples of [
    [],
    [
      at(0, 200),
      at(1, null),
      at(2, NaN),
      at(3, -1),
      at(4, 560, "external", "down"),
    ],
  ]) {
    const html = render(samples);
    expect(html).toContain("暂无有效响应时间");
    expect(html).not.toMatch(/<svg|NaN|560 ms|role="slider"/);
  }
});

it("只有一次采样时居中显示，零毫秒是有效的响应时间", () => {
  const html = render([at(23, 0)]);
  expect(html).toContain("0 ms");
  expect(html).toContain("left:50%;top:100%");
  expect(html).not.toMatch(/NaN|Infinity|内网|stroke="currentColor"/);
});

it("保留不同步的双路径时间比例，合并同一秒的键盘读数，不改变来源顺序", () => {
  const samples = [
    at(140, 8),
    at(110, 4),
    at(140, 2, "internal"),
    at(100, 6),
    at(130, 1, "internal"),
  ];
  const html = render(samples);
  expect(html).toContain('d="M0 25L25 50L100 0"');
  expect(html).toContain('d="M75 87.5L100 75"');
  expect(html).toContain('aria-valuemax="3"');
  expect(html).toMatch(/aria-valuetext="[^"]*外网 8 ms 内网 2 ms"/);
  expect(samples[0].checkedAt).toBe(140);
});

it("未测或失败分割曲线，响应慢的有效样本仍保留", () => {
  const html = render([
    at(1, 20),
    at(2, null),
    at(3, 120),
    at(4, 45, "external", "down"),
    at(5, 1300, "external", "slow"),
  ]);
  expect(html.match(/<i /g)).toHaveLength(3);
  expect(html).toContain("1300 ms");
  expect(html).not.toMatch(/stroke="currentColor"|45 ms/);
});
