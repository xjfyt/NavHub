import { describe, expect, it } from "vitest";
import { UNITS, convertValue } from "./unitConversion";

describe("单位换算", () => {
  it("支持负数、偏移量与反向换算", () => {
    const [c, f, k] = UNITS.温度;
    expect(convertValue("-40", c, f)).toBe("-40");
    expect(convertValue("32", f, c)).toBe("0");
    expect(convertValue("273.15", k, f)).toBe("32");
    expect(convertValue("0", k, c)).toBe("-273.15");
  });
  it("区分十进制和二进制存储单位", () => {
    const [gib, mib, , gb, mb] = UNITS.存储;
    expect(convertValue("1", gib, mib)).toBe("1024");
    expect(convertValue("1", gb, mb)).toBe("1000");
    expect(convertValue("1", gb, gib)).toBe("0.931322574615");
  });
  it("处理小数、科学计数和输入中间态", () => {
    const [m, cm] = UNITS.长度;
    expect(convertValue(".01", m, cm)).toBe("1");
    expect(convertValue("1e-3", m, cm)).toBe("0.1");
    for (const value of ["", " ", "-", ".", "2kg", "0xF", "1e400", "Infinity"])
      expect(convertValue(value, m, cm)).toBe("");
  });
  it("每对单位往返换算的误差在精度范围内", () => {
    for (const family of Object.values(UNITS))
      for (const a of family)
        for (const b of family) {
          const str = convertValue("123.45", a, b);
          expect(Number(convertValue(str, b, a))).toBeCloseTo(123.45, 7);
        }
  });
});
