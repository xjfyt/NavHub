import { useState } from "react";
import { Icon } from "../components/Icon";
import type { WidgetProps } from "./types";
import { useWidgetConfig } from "../hooks/useWidgetConfig";

interface TodoItem {
  id: string;
  t: string;
  done: boolean;
}

interface TodoConfig {
  items: TodoItem[];
}

const DEFAULTS: TodoConfig = { items: [] };

export const TodoWidget = ({
  w,
  expanded = false,
}: WidgetProps<TodoConfig> & { expanded?: boolean } = {}) => {
  const { config, update } = useWidgetConfig<TodoConfig>(w, DEFAULTS);
  const [txt, setTxt] = useState("");
  const [onlyOpen, setOnlyOpen] = useState(false);
  const items = config.items ?? [];
  const done = items.filter((item) => item.done).length;
  const visible = onlyOpen ? items.filter((item) => !item.done) : items;
  const add = () => {
    const text = txt.trim();
    if (!text) return;
    const id = globalThis.crypto?.randomUUID?.() ?? String(Date.now());
    update({ items: [{ id, t: text, done: false }, ...items] });
    setTxt("");
  };
  return (
    <div className={"desk-card desk-todo" + (expanded ? " is-expanded" : "")}>
      <div className="task-layout">
        <div
          className="task-header"
          data-complete={items.length > 0 && done === items.length}
        >
          <strong>
            {items.length > 0 && done === items.length ? "完成" : "待办"}
          </strong>
          <progress
            value={done}
            max={items.length || 1}
            aria-label="完成进度"
          />
          <span>
            {done}/{items.length}
          </span>
        </div>
        <div className="task-list">
          {visible.map((item) => (
            <div className="task-row" key={item.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={item.done}
                aria-label={item.t}
                onClick={() =>
                  update({
                    items: items.map((i) =>
                      i.id === item.id ? { ...i, done: !i.done } : i,
                    ),
                  })
                }
              >
                {item.done && <Icon name="check" size={13} />}
              </button>
              <span title={item.t}>{item.t}</span>
              <button
                className="task-del"
                aria-label={"删除 " + item.t}
                onClick={() =>
                  update({ items: items.filter((i) => i.id !== item.id) })
                }
              >
                <Icon name="trash" size={13} />
              </button>
            </div>
          ))}
          {!visible.length && (
            <div className="task-empty">
              <Icon name="check-square" size={24} />
              {items.length ? "全部完成" : "暂无待办"}
            </div>
          )}
        </div>
        <div className="task-input">
          <input
            aria-label="添加待办"
            placeholder="添加一项…"
            value={txt}
            onChange={(e) => setTxt(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.nativeEvent.isComposing &&
                e.keyCode !== 229
              ) {
                e.preventDefault();
                add();
              }
            }}
          />
          <button
            type="button"
            disabled={!txt.trim()}
            onClick={add}
            aria-label="添加"
          >
            <Icon name="plus" size={15} />
          </button>
        </div>
        {expanded && (
          <div className="task-toolbar">
            <button
              aria-pressed={onlyOpen}
              onClick={() => setOnlyOpen(!onlyOpen)}
            >
              {onlyOpen ? "查看全部" : "只看未完成"}
            </button>
            <button
              disabled={!done}
              onClick={() => update({ items: items.filter((i) => !i.done) })}
            >
              清除已完成
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
export const TodoDetail = ({ w }: WidgetProps<TodoConfig> = {}) => (
  <TodoWidget w={w} expanded />
);
