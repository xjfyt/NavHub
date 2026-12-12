import { useState, useMemo, useEffect, useRef } from "react";
import { Icon } from "./Icon";
import { useWorkspace } from "../hooks/useWorkspace";
import { BUILTIN_ENGINES, EngineLogo } from "../utils/engines";
import { nextEngineId } from "../utils/engineHelpers";
import { safeHttpUrl } from "../utils/iconSources";
import { rovingIndex } from "../utils/focusTrap";
import { toast } from "sonner";

export const SearchBar = () => {
  const { workspace, updateTweaks } = useWorkspace();
  const tweaks = workspace.preferences.tweaks || {};
  const [val, setVal] = useState("");
  const [, setFocused] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  // UX-7: Tab 切换引擎后短暂高亮当前引擎名,给出可见反馈。
  const [switchHint, setSwitchHint] = useState(false);
  const hintTimer = useRef<number | null>(null);

  const { customEngines } = workspace.preferences;
  const allEngines = useMemo(() => {
    if (!Array.isArray(customEngines)) return BUILTIN_ENGINES;
    const map = { ...BUILTIN_ENGINES };
    customEngines.forEach((e) => {
      map[e.id] = {
        id: e.id,
        name: e.name,
        url: e.url,
        color: e.color,
        label: e.label,
      };
    });
    return map;
  }, [customEngines]);

  const engineKey = tweaks.searchEngine || "google";
  const cur = allEngines[engineKey] || BUILTIN_ENGINES.google;
  const tabSwitchOn = tweaks.tabSwitchEngine !== false;

  useEffect(() => {
    return () => {
      if (hintTimer.current) window.clearTimeout(hintTimer.current);
    };
  }, []);

  const flashHint = () => {
    setSwitchHint(true);
    if (hintTimer.current) window.clearTimeout(hintTimer.current);
    hintTimer.current = window.setTimeout(() => setSwitchHint(false), 900);
  };

  // A11Y-5 / UX-25:引擎选择菜单打开后聚焦第一个 menuitem。
  useEffect(() => {
    if (!pickerOpen) return;
    const id = window.setTimeout(() => {
      gridRef.current
        ?.querySelector<HTMLElement>('[role="menuitemradio"]')
        ?.focus();
    }, 0);
    return () => window.clearTimeout(id);
  }, [pickerOpen]);

  // A11Y-5 / UX-25:引擎菜单键盘漫游 —— 方向键移动、Home/End 跳转、Esc 关闭。
  const onGridKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      setPickerOpen(false);
      trigger.current?.focus();
      return;
    }
    const dirMap: Record<string, "up" | "down" | "home" | "end"> = {
      ArrowDown: "down",
      ArrowRight: "down",
      ArrowUp: "up",
      ArrowLeft: "up",
      Home: "home",
      End: "end",
    };
    const dir = dirMap[e.key];
    if (!dir) return;
    e.preventDefault();
    const focusables = Array.from(
      gridRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitemradio"]',
      ) ?? [],
    );
    if (focusables.length === 0) return;
    const cur = focusables.findIndex((el) => el === document.activeElement);
    focusables[rovingIndex(cur, dir, focusables.length)]?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // UX-7: 完成「Tab 切换搜索引擎」。在搜索框内按 Tab(无修饰键)循环到下一个引擎,
    // 阻止默认的焦点跳转;由偏好开关 tabSwitchEngine 控制(默认开启)。
    if (
      e.key === "Tab" &&
      tabSwitchOn &&
      !e.shiftKey &&
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey
    ) {
      e.preventDefault();
      const ids = Object.keys(allEngines);
      const next = nextEngineId(ids, engineKey);
      if (next !== engineKey) {
        updateTweaks({ searchEngine: next });
        flashHint();
      }
      return;
    }
    if (!e.nativeEvent.isComposing && e.key === "Enter" && val.trim()) {
      const targetUrl = cur.url.includes("{q}")
        ? cur.url.replace("{q}", encodeURIComponent(val))
        : cur.url + encodeURIComponent(val);
      // SEC(自 XSS 防御纵深): 仅放行 http/https,拦截 javascript:/data: 等伪协议引擎 URL。
      const safe = safeHttpUrl(targetUrl);
      if (!safe) {
        toast.error("无效的搜索引擎地址");
        return;
      }
      window.open(safe, "_blank", "noopener");
    }
  };

  return (
    <div className="search">
      <button
        type="button"
        ref={trigger}
        className={"search-engine wt" + (switchHint ? " engine-switched" : "")}
        onClick={(e) => {
          e.stopPropagation();
          setPickerOpen((p) => !p);
        }}
        title={tabSwitchOn ? `当前：${cur.name}（按 Tab 切换）` : cur.name}
        aria-haspopup="menu"
        aria-expanded={pickerOpen}
        aria-label={`搜索引擎：${cur.name}`}
      >
        <div className="wt-logo-tile">
          <EngineLogo engine={cur} size={22} />
        </div>
        <Icon name={pickerOpen ? "chevron-up" : "chevron-down"} size={10} />
      </button>

      {switchHint && (
        <div className="engine-switch-toast" role="status">
          {cur.name}
        </div>
      )}

      {pickerOpen && (
        <>
          <button
            type="button"
            aria-label="关闭搜索引擎列表"
            tabIndex={-1}
            className="engine-backdrop"
            onClick={() => setPickerOpen(false)}
          />
          <div className="engine-grid-pop">
            <div
              className="engine-grid"
              ref={gridRef}
              role="menu"
              tabIndex={-1}
              aria-label="选择搜索引擎"
              onKeyDown={onGridKeyDown}
            >
              {Object.values(allEngines).map((v) => (
                <button
                  key={v.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={v.id === engineKey}
                  aria-label={v.name}
                  className={
                    "engine-tile " + (v.id === engineKey ? "active" : "")
                  }
                  onClick={() => {
                    updateTweaks({ searchEngine: v.id });
                    setPickerOpen(false);
                    trigger.current?.focus();
                  }}
                >
                  <div className="wt-logo-tile lg">
                    <EngineLogo engine={v} size={30} />
                  </div>
                  <div className="engine-name">{v.name}</div>
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      <input
        className="search-input"
        enterKeyHint="search"
        value={val}
        onChange={(e) => setVal(e.target.value)}
        onKeyDown={onKeyDown}
        onFocus={() => setFocused(true)}
        onBlur={() => setTimeout(() => setFocused(false), 150)}
        placeholder="输入搜索内容"
        aria-label="搜索"
      />
      <button
        type="button"
        className="search-go"
        aria-label="搜索"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          const q = val.trim();
          if (!q) {
            toast.error("请输入搜索内容");
            return;
          }
          const targetUrl = cur.url.includes("{q}")
            ? cur.url.replace("{q}", encodeURIComponent(q))
            : cur.url + encodeURIComponent(q);
          const safe = safeHttpUrl(targetUrl);
          if (!safe) {
            toast.error("无效的搜索引擎地址");
            return;
          }
          window.open(safe, "_blank", "noopener");
        }}
      >
        <Icon name="search" size={16} />
      </button>
    </div>
  );
};
