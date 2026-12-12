import { expect, it } from "vitest";
import { statusMap } from "./desktopStatus";
import type { Service } from "./api";
it("keeps separate public and local samples and ignores unrelated paths", () => {
  const item = {
    publicUrl: "https://media.example.com/",
    localUrl: "http://home.local/a?tenant=1",
    internal: { state: "down" },
    external: { state: "up" },
  } as Service;
  const m = statusMap([item]);
  expect(m.get("https://media.example.com")).toBe("up");
  expect(m.get(item.localUrl)).toBe("down");
  expect(m.has("http://home.local/a?tenant=2")).toBe(false);
  expect(statusMap([{ ...item, maintenance: true }]).get(item.localUrl)).toBe(
    "maintenance",
  );
});
