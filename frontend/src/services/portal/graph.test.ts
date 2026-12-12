import { it, expect } from "vitest";
import { analyze, availability } from "./graph";
import type { Service } from "../api";
const entries = ["a", "b", "c", "d", "e"].map(
  (id) => ({ id, external: { state: id === "a" ? "slow" : "up" } }) as Service,
);
const edges = [
  { consumer: "b", provider: "a" },
  { consumer: "c", provider: "b" },
  { consumer: "d", provider: "b" },
  { consumer: "c", provider: "lost" },
];
it("distinguishes immediate providers, indirect incidents, and downstream impact", () => {
  const middle = analyze(entries, edges, "b"),
    leaf = analyze(entries, edges, "c");
  expect(middle.consumers.map((s) => s.id)).toEqual(["c", "d"]);
  expect(middle.candidates.map((s) => s.id)).toEqual(["e"]);
  expect(leaf.impaired.map((s) => s.id)).toEqual(["a"]);
  expect(leaf.providers.map((s) => s.id)).toEqual(["b"]);
  expect(analyze(entries, edges, "a").impacted.map((s) => s.id)).toEqual([
    "b",
    "c",
    "d",
  ]);
});
it("does not project hidden services or recurse forever on invalid data", () => {
  const graph = analyze(
    entries.slice(1),
    [...edges, { consumer: "b", provider: "c" }],
    "b",
  );
  expect(graph.impaired).toHaveLength(0);
  expect(graph.impacted.map((s) => s.id)).toEqual(["c", "d"]);
  expect(availability({ ...entries[0], maintenance: true })).toBe(
    "maintenance",
  );
});
