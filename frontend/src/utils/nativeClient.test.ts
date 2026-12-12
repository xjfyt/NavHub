import { describe, expect, it } from "vitest";
import { isNavHubClient, opensInPlace, supportsWebSso } from "./nativeClient";

describe("NavHub app presentation", () => {
  it("matches a distinct product token, not a generic WebView", () => {
    expect(isNavHubClient("Mobile/15 NavHubClient/1.0")).toBe(true);
    expect(isNavHubClient("NavHubClient/2.1.4 Safari/610")).toBe(true);
    for (const ua of [
      "",
      "Android; wv",
      "NotNavHubClient/1",
      "NavHubClient/x",
      "NavHubClient/1test",
    ])
      expect(isNavHubClient(ua)).toBe(false);
  });
  it("requires the web SSO capability and app token together", () => {
    expect(supportsWebSso("NavHubClient/1.0 NavHubWebSSO/1")).toBe(true);
    expect(supportsWebSso("NavHubWebSSO/1")).toBe(false);
    expect(supportsWebSso("NavHubClient/1.0")).toBe(false);
    expect(supportsWebSso("NavHubClient/1.0 NavHubWebSSO/10")).toBe(false);
  });
  it("keeps the native home mounted without changing browser preferences", () => {
    expect(opensInPlace("current", false)).toBe(true);
    expect(opensInPlace("current", true)).toBe(false);
    for (const preference of [undefined, "newtab"]) {
      expect(opensInPlace(preference, false)).toBe(false);
      expect(opensInPlace(preference, true)).toBe(false);
    }
  });
});
