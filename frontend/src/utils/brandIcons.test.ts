import { describe, expect, it } from "vitest";
import starterGroups from "../constants/starterGroups.json";
import { brandForHost } from "./brandIcons";

describe("starter brand lookup", () => {
  it("matches each listed hostname and its explicit aliases without collisions", () => {
    for (const { sites } of starterGroups) {
      for (const site of sites) {
        const host = new URL(site.url).hostname;
        for (const name of [host, ...site.aliases]) {
          expect(brandForHost(name)).toEqual({
            name: site.name,
            url: `/brands/${site.id}.svg`,
          });
        }
      }
    }
  });

  it("normalizes case, www and trailing dot, without guessing subdomains or paths", () => {
    expect(brandForHost("WWW.GITHUB.COM.")).toEqual({
      name: "GitHub",
      url: "/brands/github.svg",
    });
    for (const value of [
      "github.com.example.org",
      "unknown.github.com",
      "example.com/github.com",
      "https://github.com",
      "github.com/../../uploads/a.svg",
      "mail.google.com",
      "__proto__",
    ]) {
      expect(brandForHost(value)).toBeUndefined();
    }
  });
});
