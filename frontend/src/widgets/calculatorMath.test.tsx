import { it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CalculatorDetail, CalculatorWidget } from "./CalculatorWidget";
import {
  elapsedDays,
  baseValues,
  mortgage,
  estimateTax,
} from "./calculatorMath";

it("日期间隔按自然日计算，包含闰日并支持反向输入", () => {
  expect(elapsedDays("2024-02-28", "2024-03-01")).toBe(2);
  expect(elapsedDays("2024-03-11", "2024-03-10")).toBe(-1);
  expect(elapsedDays("2023-02-29", "2024-01-02")).toBeNull();
  expect(elapsedDays("", "2025-01-01")).toBeNull();
});
it("进制转换保留大整数精度并拒绝越界数字", () => {
  expect(baseValues("-FF", 16)?.find((v) => v.radix === 10)?.value).toBe(
    "-255",
  );
  expect(
    baseValues("9007199254740993", 10)?.find((v) => v.radix === 16)?.value,
  ).toBe("20000000000001");
  expect(baseValues("128", 8)).toBeNull();
  expect(baseValues("1".repeat(129), 2)).toBeNull();
  expect(baseValues("0xF", 16)).toBeNull();
});
it("零利率只还本金，等额本息和等额本金总利息均为零", () => {
  expect(mortgage("12000", "0", "12")).toEqual({
    fixed: 1000,
    fixedInterest: 0,
    first: 1000,
    last: 1000,
    decliningInterest: 0,
  });
});
it("等额本金逐月递减，等额本息月供恒定", () => {
  const r = mortgage("12000", "12", "12");
  expect(r?.first).toBeCloseTo(1120);
  expect(r?.last).toBeCloseTo(1010);
  expect(r?.decliningInterest).toBeCloseTo(780);
  expect(r?.fixed).toBeCloseTo(1066.19, 2);
  expect(r?.fixedInterest).toBeCloseTo(794.23, 2);
});
it("房贷空白利率、负本金或小数期数不显示估算", () => {
  expect(mortgage("100", "", "12")).toBeNull();
  expect(mortgage("-1", "3", "12")).toBeNull();
  expect(mortgage("3000", "3", "1.5")).toBeNull();
});
it("个税只使用填写的数值，不默认套入税率", () => {
  expect(estimateTax("1000", "10", "25")).toBe(75);
  expect(estimateTax("1000", "", "0")).toBeNull();
  expect(estimateTax("1000", "101", "0")).toBeNull();
  expect(estimateTax("100", "5", "10")).toBe(0);
});
it("桌面和详情均可键盘录入，详情有五个计算页", () => {
  expect(renderToStaticMarkup(<CalculatorWidget />)).toContain(
    'aria-label="算式"',
  );
  const html = renderToStaticMarkup(<CalculatorDetail />);
  expect(html.match(/aria-pressed=/g)).toHaveLength(5);
  expect(html).toContain("请以贷款合同和还款计划为准");
});
