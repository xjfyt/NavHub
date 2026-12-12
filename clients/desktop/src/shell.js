const $ = (selector) => document.querySelector(selector);
const field = $("#url");
const message = $("#message");
let timer;
let busy = false;

function notice(text) {
  clearTimeout(timer);
  $("#notice").hidden = false;
  $("#notice").textContent = text;
  timer = setTimeout(() => {
    $("#notice").hidden = true;
  }, 3200);
}

let last = "";
const strip = $("#strip");
strip.addEventListener("wheel", (event) => {
  if (Math.abs(event.deltaY) > Math.abs(event.deltaX))
    strip.scrollLeft += event.deltaY;
});
function renderTabs(state) {
  document.body.classList.toggle("first", state.first);
  $("#count").textContent = state.tabs.length;
  $(".brand").classList.toggle("active", state.active === state.tabs[0]?.id);
  const snapshot = JSON.stringify([state.active, state.tabs]);
  if (snapshot === last) return;
  last = snapshot;
  strip.replaceChildren();
  for (const tab of state.tabs.slice(1)) {
    const item = document.createElement("div");
    item.className = "tab" + (state.active === tab.id ? " active" : "");
    const name = document.createElement("button");
    name.className = "switch";
    name.title = tab.title + " · " + tab.host;
    name.textContent = tab.title;
    name.onclick = () => run("select", tab.id);
    item.onauxclick = (event) => {
      if (event.button === 1) run("close", tab.id);
    };
    const close = document.createElement("button");
    close.title = "关闭标签页";
    close.className = "close";
    close.textContent = "×";
    close.onclick = () => run("close", tab.id);
    item.append(name, close);
    strip.append(item);
  }
  strip
    .querySelector(".active")
    ?.scrollIntoView({ inline: "nearest", block: "nearest" });
}
window.client.onNotice(notice);
window.client.onState((state) => {
  document.body.classList.toggle("mac", state.mac);
  document.body.classList.toggle("loading", state.loading);
  $("#host").textContent = (state.secure ? "" : "HTTP · ") + state.host;
  $(".address").title = "复制当前网址 · " + state.host;
  $("#lock").toggleAttribute("hidden", !state.secure);
  $("#label").textContent =
    state.active === state.tabs[0]?.id && state.demo ? "演示 · 设置" : "设置";
  $("[data-action=back]").disabled = !state.back || state.settings;
  $("[data-action=forward]").disabled = !state.forward || state.settings;
  $("[data-action=reload]").disabled = state.settings;
  renderTabs(state);
  $("#failure").hidden = !state.error || state.settings;
  $("#reason").textContent = state.error;
  if (state.settings && $("#panel").hidden) {
    field.value = state.first && state.demo ? "" : state.home;
    if (!state.first) {
      $("#panel h1").textContent = "服务器设置";
      $("#intro").textContent =
        "切换实例将关闭所有网站标签页。不同实例的浏览数据独立保存。";
      $("[data-action=reset]").textContent = "恢复演示站";
    } else {
      $("#panel h1").textContent = "连接你的导航桌面";
      $("#intro").textContent = "输入服务器地址，登录后打开你的工作区。";
    }
    message.textContent = "";
    $("#panel").hidden = false;
    if (!state.first) {
      field.focus();
      field.select();
    }
  }
  $("#panel").hidden = !state.settings;
});

async function run(action, value) {
  if (busy) return;
  const pending = ["save", "test", "clear", "reset"].includes(action);
  if (pending) {
    busy = true;
    message.classList.remove("error");
    message.textContent = ["test", "save"].includes(action)
      ? "正在测试连接…"
      : "";
    $("#panel")
      .querySelectorAll("input, button")
      .forEach((item) => (item.disabled = true));
  }
  try {
    const result = await window.client.command(action, value ?? field.value);
    if (result?.error || result?.text) {
      if ($("#panel").hidden) notice(result.error || result.text);
      else {
        message.classList.toggle("error", Boolean(result.error));
        message.textContent = result.error || result.text;
      }
    }
  } finally {
    if (pending) {
      busy = false;
      $("#panel")
        .querySelectorAll("input, button")
        .forEach((item) => (item.disabled = false));
    }
  }
}
document.querySelectorAll("[data-action]").forEach((button) => {
  button.addEventListener("click", () => run(button.dataset.action));
});
$("form").addEventListener("submit", (event) => {
  event.preventDefault();
  run("save");
});
field.addEventListener("input", () => {
  message.textContent = "";
});
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !$("#panel").hidden) run("dismiss");
});
