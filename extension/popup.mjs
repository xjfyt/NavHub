import { home, bookmark, destination } from "./links.mjs";
const status = document.querySelector("[role=status]");
async function ready() {
  const base = home((await chrome.storage.local.get("base")).base);
  if (!base) {
    status.textContent = "请先在设置中填写自己的 NavHub 地址。";
    return;
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const link = bookmark(tab?.url);
  const url = destination(base, link);
  if (!url) {
    status.textContent = "仅支持 HTTPS 或本机 HTTP 网页，链接最长 2048 字符。";
    return;
  }
  document.querySelector("strong").textContent = link;
  document.querySelector("#base").textContent = "将打开 " + base;
  document.querySelector("section").hidden = false;
  const button = document.querySelector("button");
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await chrome.tabs.create({ url });
      window.close();
    } catch {
      status.textContent = "无法打开导航页，请检查设置。";
      button.disabled = false;
    }
  });
}
ready().catch(() => {
  status.textContent = "无法读取当前标签页，请重新打开扩展。";
});
