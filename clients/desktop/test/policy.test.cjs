const test = require("node:test");
const assert = require("node:assert/strict");
const {
  DEMO,
  website,
  instance,
  route,
  partition,
  probe,
} = require("../src/policy.cjs");
const examples = require("../../shared/instances.json");

test("shared release and debug address contract", () => {
  for (const { input, expected, debug = expected } of examples) {
    assert.equal(instance(input), expected, input);
    assert.equal(instance(input, true), debug, input);
  }
  for (const bad of [
    "https://@example.test/",
    "https://nav.test:1234567",
    "https://nav.test/?",
    "https:///oops",
    "https://example.test/#",
    "https://a\tb.test/",
  ]) {
    assert.equal(instance(bad), null);
  }
});

test("routing stays within the configured deployment boundary", () => {
  assert.equal(route(DEMO, DEMO + "index.html"), "stay");
  assert.equal(route(DEMO, DEMO + "#test"), "stay");
  assert.equal(route(DEMO, DEMO + "docs", true, true), "child");
  assert.equal(route(DEMO, DEMO + "../NavHub-other/"), "child");
  assert.equal(
    route(DEMO, "https://xjfyt.github.io.evil.test/NavHub/"),
    "child",
  );
  assert.equal(route(DEMO, "https://example.test/", false), "stay");
  assert.equal(
    route("https://nav.test/", "https://nav.test/auth/login?return_to=/"),
    "sso",
  );
  for (const url of [
    "file:///etc/hosts",
    "javascript:void(0)",
    "data:text/html,x",
    "mailto:test",
    "about:blank",
    "https://admin:secret@example.test/",
  ]) {
    assert.equal(website(url), null);
    assert.equal(route(DEMO, url, false, true), "block");
  }
  assert.notEqual(partition(DEMO, true), partition(DEMO + "test", true));
  assert.notEqual(partition(DEMO, true), partition(DEMO, false));
});

test("only the demo accepts a static page", async () => {
  const html = async () =>
    new Response("<html/>", { headers: { "Content-Type": "text/html" } });
  await probe(DEMO, html);
  await assert.rejects(probe("https://example.org/", html), /未识别/);
});

test("probe rejects redirects to another host and HTTP failures", async (t) => {
  const { startFixture } = await import("../../shared/fixture.mjs");
  const fixture = await startFixture(0, 0);
  t.after(fixture.close);
  await probe(fixture.home);
  await assert.rejects(probe(fixture.home + "/away"), /跳转/);
  await assert.rejects(probe(fixture.home + "/unavailable"), /503/);
});
