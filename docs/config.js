const el = (id) => document.getElementById(id);
const password = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(24)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
function origin(input) {
  const url = new URL(input);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))
    )
  )
    throw Error();
  return url.origin;
}
function download(name, text) {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(
    new Blob([text], { type: "text/plain;charset=utf-8" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const form = document.querySelector("form");
form.addEventListener("input", () => {
  el("files").hidden = true;
  el("result").textContent = "";
  el("env").onclick = el("toml").onclick = null;
});
form.addEventListener("submit", (event) => {
  event.preventDefault();
  try {
    const site = origin(el("origin").value);
    const endpoint = origin(el("storage").value || "https://s3.example.com");
    const port = el("port").valueAsNumber;
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error();
    const env = [
      "PG_USER=navhub",
      "PG_DATABASE=navhub",
      "PG_PASSWORD=" + password(),
      "NAVHUB_PUBLISH=127.0.0.1:" + port,
      "",
    ].join("\n");
    let toml = template;
    const replace = (key, old, value) => {
      const token = key + " = " + JSON.stringify(old);
      if (!toml.includes(token)) throw Error();
      toml = toml.replace(token, () => key + " = " + JSON.stringify(value));
    };
    replace("public_url", "http://localhost:8088", site);
    replace(
      "redirect_uri",
      "http://localhost:8088/auth/callback",
      site + "/auth/callback",
    );
    replace("password", "superadmin", password());
    replace("endpoint", "https://s3.example.com", endpoint);
    replace("bucket", "navhub", el("bucket").value);
    if (el("admins").checked) toml += "\n[services]\nallowed_user_ids = []\n";
    el("env").onclick = () => download("navhub.env", env);
    el("toml").onclick = () => download("config.toml", toml);
    el("files").hidden = false;
    el("result").textContent =
      "配置已生成。请下载两个文件并妥善保存，刷新后将清空。";
  } catch {
    el("files").hidden = true;
    el("result").textContent =
      "请填写 HTTPS 或本机根地址，不含凭据、路径与参数。";
  }
});
if (typeof template === "string") form.querySelector("button").disabled = false;
else el("result").textContent = "未能加载配置模板，请刷新页面。";
