import { home } from "./links.mjs";
const settings = await chrome.storage.local.get("base").catch(() => ({}));
const url = home(settings.base);
if (url) location.replace(url);
else document.querySelector("main").hidden = false;
