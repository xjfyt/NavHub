import { expect, it } from "vitest";
import { readSystemSetting } from "./systemSettings";

const system = Object.freeze({
  public_access: false,
  auto_assign_role: "user",
  enable_drag: true,
  enable_iframe: true,
  audit_enabled: true,
  dev_mode: false,
  extension: "保留",
});
it("旧版嵌套设置只读回退并保留未知字段", () => {
  const legacy = Object.freeze({ system });
  expect(readSystemSetting(legacy, "auto_assign_user_role")).toBe(true);
  expect(readSystemSetting(legacy, "enable_drag_sort")).toBe(true);
  expect(readSystemSetting(legacy, "enable_iframe_preview")).toBe(true);
  expect(readSystemSetting(legacy, "enable_audit_log")).toBe(true);
  expect(readSystemSetting(legacy, "public_access")).toBe(false);
  expect(readSystemSetting(legacy, "developer_mode")).toBe(false);
  expect(legacy.system.extension).toBe("保留");
});

it("明确保存的布尔值优先于旧设置，包括关闭值", () => {
  const settings = { system, enable_drag_sort: false, public_access: true };
  expect(readSystemSetting(settings, "enable_drag_sort")).toBe(false);
  expect(readSystemSetting(settings, "public_access")).toBe(true);
  expect(readSystemSetting(settings, "enable_audit_log")).toBe(true);
});

it("缺失的键与格式异常的值不被当作开启或关闭", () => {
  for (const system of [null, 42, [], { enable_drag: "false" }]) {
    expect(
      readSystemSetting(
        { system, enable_drag_sort: "false" },
        "enable_drag_sort",
      ),
    ).toBeUndefined();
  }
});
