import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { lifeWidgets, lifeDemo } from "./life";
import {
  dayNumber,
  nextBirthday,
  offsetDate,
  currentStreak,
  lunarInfo,
  upcoming,
} from "./lifeDates";
import people from "./lifeBirths.json";
import { zonedTime } from "./LifeInteractive";
import LifePanel from "./LifePanel";
import { PREVIEW_WIDGET_ID } from "./types";
import { CalendarDetail } from "./CalendarWidget";

vi.mock("../hooks/useWorkspace", () => ({
  useWorkspace: () => ({ isGuest: false, updateWidgetLocal: vi.fn() }),
}));

const widget = {
  id: PREVIEW_WIDGET_ID,
  groupId: "",
  wSpan: 6,
  wRow: 6,
  sortOrder: 0,
  gridX: null,
  gridY: null,
  readOnly: true,
};

describe("生活组件", () => {
  it.each(Object.keys(lifeWidgets))("%s 预览和详情用真实组件渲染", (kind) => {
    const w = { ...widget, widget: kind, config: lifeDemo[kind] };
    for (const detail of [false, true]) {
      const html = renderToStaticMarkup(
        <LifePanel kind={kind} w={w} detail={detail} />,
      );
      expect(html).toContain("life-" + kind);
      expect(html).not.toMatch(/NaN|undefined|Invalid Date/);
      expect(html.length).toBeGreaterThan(140);
    }
  });
  it("农历节日、除夕大小月与闰月", () => {
    expect(lunarInfo("2026-02-17").label).toBe("正月初一");
    expect(lunarInfo("2026-02-16").holiday).toBe("除夕");
    expect(lunarInfo("2024-02-09").holiday).toBe("除夕");
    expect(lunarInfo("2026-09-25").holiday).toBe("中秋节");
    expect(lunarInfo("2025-07-25").label).toBe("闰六月初一");
    expect(lunarInfo("2025-07-25").holiday).toBeUndefined();
    expect(upcoming("2026-02-17", "lunar", 1)[0]).toMatchObject({
      name: "春节",
      days: 0,
    });
    expect(upcoming("2026-02-17", "solar", 1)[0]).toMatchObject({
      name: "妇女节",
    });
    expect(
      renderToStaticMarkup(
        <CalendarDetail
          w={{
            ...widget,
            widget: "calendar",
            config: { viewYear: 2026, viewMonth: 1 },
          }}
        />,
      ),
    ).toContain("春节");
  });
  it("生日跨年、闰日与连续打卡按本地日历日处理", () => {
    expect(nextBirthday("2000-02-29", "2026-02-26")).toBe("2026-02-28");
    expect(nextBirthday("2000-02-29", "2027-12-23")).toBe("2028-02-29");
    expect(nextBirthday("2000-01-01", "2026-12-31")).toBe("2027-01-01");
    expect(currentStreak(["2026-12-31", "2027-01-01"], "2027-01-02")).toBe(2);
    expect(currentStreak(["2026-12-31", "2027-01-01"], "2027-01-03")).toBe(0);
    expect(dayNumber("2026-02-29")).toBeNaN();
    expect(offsetDate("2024-02-28", 2)).toBe("2024-03-01");
  });
  it("世界时钟使用目标城市夏令时", () => {
    expect(
      zonedTime(new Date("2026-01-01T08:30:00Z"), "America/New_York").time,
    ).toBe("03:30");
    expect(
      zonedTime(new Date("2026-07-01T08:30:00Z"), "America/New_York").time,
    ).toBe("04:30");
  });
  it("人物索引含二月二十九日，全年每日三位", () => {
    for (let i = 0; i < 366; i++) {
      const key = offsetDate("2024-01-01", i).slice(5) as keyof typeof people;
      expect(people[key]).toHaveLength(3);
    }
  });
});
