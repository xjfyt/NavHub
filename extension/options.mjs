import { home } from "./links.mjs";
const input = document.querySelector("#url");
const status = document.querySelector("[role=status]");
try {
  const { base } = await chrome.storage.local.get("base");
  input.value = home(base) ?? "";
} catch {
  status.textContent = "读取配置失败，请重新打开扩展设置。";
}
document.querySelector("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const base = home(input.value);
  if (!base) {
    status.textContent = "地址无效，请检查协议和参数。";
    return;
  }
  try {
    await chrome.storage.local.set({ base });
    input.value = base;
    status.textContent = "已保存，打开新标签页即可使用。";
  } catch {
    status.textContent = "设置保存失败，请稍后再试。";
  }
});
