import { expect, it } from "vitest";
import { canUseServices } from "./access";
it("匿名、游客和未授权成员不展示服务入口", () => {
  expect(canUseServices(null)).toBe(false);
  expect(canUseServices({ role: "guest", serviceCenterAllowed: true })).toBe(
    false,
  );
  expect(canUseServices({ role: "user", serviceCenterAllowed: false })).toBe(
    false,
  );
  expect(canUseServices({ role: "user", serviceCenterAllowed: true })).toBe(
    true,
  );
  expect(canUseServices({ role: "superadmin" })).toBe(true);
});
