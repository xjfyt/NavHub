import { describe, it, expect } from "vitest";
import type { AdminUser } from "../../../types";
import {
  filterUsers,
  audience,
  messageIssue,
  matchesText,
  validWebLink,
} from "./tabFilters";

const users = [
  {
    id: "1",
    username: "sue",
    email: "hello@example.org",
    displayName: "小苏",
    casdoorBound: true,
    role: "user",
  },
  {
    id: "2",
    username: "jay",
    email: "hi@example.org",
    displayName: "小苏",
    casdoorBound: false,
    role: "admin",
  },
] as AdminUser[];

describe("后台筛选和推送确认", () => {
  it("按昵称、账号、邮箱及来源组合过滤", () => {
    expect(filterUsers(users, "  小苏   HELLO@  ")).toEqual([users[0]]);
    expect(filterUsers(users, "小苏", "admin", "sso")).toEqual([]);
    expect(filterUsers(users, "", "admin", "local")).toEqual([users[1]]);
    expect(matchesText("发布者 alpha", "Alpha计划", "发布者一", null)).toBe(
      true,
    );
  });
  it("同名用户用登录名区分，不能向失效用户发送", () => {
    expect(audience(users, "user", null, "1")).toBe("小苏 (@sue)");
    expect(audience(users, "user", null, "3")).toBe("");
    expect(audience(users, "role", "admin")).toBe("管理员");
    expect(audience(users, "all", "guest", "2")).toBe("全体用户");
  });
  it("拦截空消息、无效链接和已经过期的通知", () => {
    const draft = {
      title: "公告",
      content: "维护",
      expiresAt: "",
      linkUrl: "https://example.org",
    };
    const now = Date.parse("2026-01-01T00:00:00Z");
    expect(messageIssue(draft, now)).toBe("");
    expect(messageIssue({ ...draft, content: "  " }, now)).toContain("正文");
    expect(messageIssue({ ...draft, expiresAt: "bad" }, now)).toContain(
      "过期时间",
    );
    expect(messageIssue({ ...draft, expiresAt: "2025-12-30" }, now)).toContain(
      "过期时间",
    );
    expect(
      messageIssue({ ...draft, linkUrl: "javascript:alert(1)" }, now),
    ).toContain("链接");
    expect(validWebLink("/admin")).toBe(false);
  });
});
