import starterGroups from "../constants/starterGroups.json";

type Brand = { name: string; url: string };

function normalize(hostname: string): string {
  return hostname
    .toLowerCase()
    .replace(/^www\./, "")
    .replace(/\.$/, "");
}

// Only match explicit hosts. A service on a subdomain can have its own identity.
const brands = new Map<string, Brand>();
for (const group of starterGroups) {
  for (const site of group.sites) {
    const brand = { name: site.name, url: `/brands/${site.id}.svg` };
    for (const host of [new URL(site.url).hostname, ...site.aliases]) {
      brands.set(normalize(host), brand);
    }
  }
}

export function brandForHost(hostname: string): Brand | undefined {
  return brands.get(normalize(hostname));
}
