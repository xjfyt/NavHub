import { it, expect } from "vitest";
import { filterCatalog, sections } from "./catalog";
import { services, tools } from "./tools";
import { calculate, numbers, asPage, cleanText } from "./toolMath";
import { WIDGET_KINDS } from "./index";
const catalog =
  "股票 NBA赛事 番茄时钟 待办 天气 日历 笔记 翻译 热搜 新闻 汇率 换算器 生日 节日 纪念日 习惯养成 倒计时 今年余额 每日一言 赛博木鱼 电影日历 历史上的今日 休闲小游戏 全屏时钟 WeTabAI AIPPT AI写作 智能图像处理 思维导图 AI一键绘图 小红书模板 图片模板 图片编辑器 PPT模板 证件照 H5网页模板 论文猫 文档对话 PDF工具箱 视频工具 音频工具 图片工具 文档处理 文档转换 智能文本 办公辅助 数据图表 文本工具 数字工具 加密工具 单位转换 世界时钟 精品应用 足球赛事".split(
    " ",
  );
it("covers all 54 catalog terms with distinct types", () => {
  const keys = catalog.map((label) => {
    const results = filterCatalog(WIDGET_KINDS, "全部", label);
    expect(results.length, label).toBeGreaterThan(0);
    return results[0].id;
  });
  expect(new Set(keys).size).toBe(54);
});
it("every type is discoverable by category and has a unique id", () => {
  const list = Object.entries(sections)
    .filter(([name]) => !["全部", "精选"].includes(name))
    .flatMap(([, ids]) => ids);
  expect(list.sort()).toEqual(WIDGET_KINDS.map((k) => k.id).sort());
  expect(new Set(list).size).toBe(62);
  expect(tools.length).toBe(27);
  for (const url of Object.values(services))
    expect(new URL(url).protocol).toBe("https:");
});
it("parses keypad arithmetic and rejects non-keypad input", () => {
  for (const [expr, result] of [
    ["2+3×4", "14"],
    ["1+-2", "-1"],
    [".1+.2", "0.3"],
    ["-4÷2", "-2"],
    ["1÷0", "Err"],
    ["1+", "Err"],
    ["1;2", "Err"],
    ["9%2", "1"],
  ])
    expect(calculate(expr)).toBe(result);
  expect(numbers("0xff")).toContain("10 进制  255");
  expect(numbers("1,2,3")).toContain("平均 2");
});
it("exports plain text without interpreting markup", () => {
  expect(asPage("<img src=test> & hi", "#fff")).toContain(
    "&lt;img src=test&gt; &amp; hi",
  );
  expect(cleanText.去重("a\nb\na")).toBe("a\nb");
  expect(cleanText.提取链接("参考 https://example.org。")).toBe(
    "https://example.org",
  );
});
