import { filterCatalog, sections } from "../widgets/catalog";
import { tools } from "../widgets/tools";
import { WidgetDetailModal } from "./WidgetDetailModal";
import { useEffect, useRef, useState } from "react";
import {
  DEMO_CONFIG,
  WIDGET_KINDS,
  WIDGET_SIZE_DIMENSIONS,
  WIDGET_SIZE_LABEL,
  WIDGET_SIZE_ORDER,
  type WidgetSizeId,
  type WidgetTypeInfo,
} from "../widgets";
import { PREVIEW_WIDGET_ID } from "../widgets/types";
import { Icon } from "./Icon";
import { Modal, ModalClose } from "./Modal";
import type { GroupView, WidgetView } from "../types";
import "./widget-catalog.css";

const PREVIEW_PX: Record<WidgetSizeId, { w: number; h: number }> = {
  small: { w: 336, h: 88 },
  medium: { w: 218, h: 258 },
  large: { w: 454, h: 258 },
};

function preview(id: string, size: WidgetSizeId): WidgetView {
  return {
    id: PREVIEW_WIDGET_ID,
    groupId: "",
    widget: id,
    ...WIDGET_SIZE_DIMENSIONS[size],
    config: DEMO_CONFIG[id] ?? {},
    sortOrder: 0,
    gridX: null,
    gridY: null,
    readOnly: true,
  };
}
function Card({
  kind,
  add,
  tryTool,
  first,
}: {
  kind: WidgetTypeInfo;
  add?: (size: WidgetSizeId) => void;
  tryTool: (widget: WidgetView) => void;
  first: boolean;
}) {
  const [size, resize] = useState(kind.defaultSize ?? "medium");
  const [show, setShow] = useState(first);
  const slot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = slot.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      ([entry]) => setShow(entry.isIntersecting),
      { root: node.closest(".wcc-main"), rootMargin: "180px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const demo = preview(kind.id, size);
  return (
    <article
      className="wcc-preview-card"
      aria-label={kind.name}
      data-kind={kind.id}
    >
      <div className="wcc-preview-info">
        <h2>{kind.name}</h2>
        <p>{kind.description}</p>
        <div className="wcc-actions">
          {!kind.floatingBar && (
            <div
              className="wcc-size-toggles"
              role="group"
              aria-label="卡片大小"
            >
              {WIDGET_SIZE_ORDER.map((id) => (
                <button
                  key={id}
                  type="button"
                  className={size === id ? "active" : ""}
                  aria-pressed={size === id}
                  onClick={() => resize(id)}
                >
                  {WIDGET_SIZE_LABEL[id]}
                </button>
              ))}
            </div>
          )}
          {add && (
            <button
              className="wcc-btn-add"
              aria-label={"添加" + kind.name}
              onClick={() => add(size)}
            >
              <Icon name="plus" size={15} />
              添加
            </button>
          )}
          {kind.trial && (
            <button className="try-tool" onClick={() => tryTool(demo)}>
              试用
            </button>
          )}
        </div>
      </div>
      <div ref={slot} className="wcc-preview-canvas" inert>
        {show && (
          <div
            className={"wcc-pseudo-widget tier-" + size}
            key={size}
            style={{ width: PREVIEW_PX[size].w, height: PREVIEW_PX[size].h }}
          >
            <div className="widget-scale-wrap">{kind.render(demo)}</div>
          </div>
        )}
      </div>
    </article>
  );
}
const colors = [
  "#3078db",
  "#2f9bbb",
  "#ea7153",
  "#5387e4",
  "#d59c31",
  "#dc5059",
  "#6e66d7",
  "#159884",
];
export const WidgetCatalogModal = ({
  groups,
  defaultGroupId,
  onClose,
  onAdd,
}: {
  groups: GroupView[];
  defaultGroupId: string;
  onClose: () => void;
  onAdd: (groupId: string, widgetId: string, size: WidgetSizeId) => void;
}) => {
  const [active, choose] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLDivElement>(null);
  const [trial, tryTool] = useState<WidgetView>();
  const [targetGroup, setTargetGroup] = useState(defaultGroupId);
  const [section, setSection] = useState("全部");
  const [search, setSearch] = useState("");
  const writable = groups.filter((group) => !group.readOnly);
  const destination = writable.find((g) => g.id === targetGroup) ?? writable[0];
  const query = search.trim().toLowerCase();
  const filtered = filterCatalog(WIDGET_KINDS, section, query);
  useEffect(() => {
    const button = side.current?.children[active];
    if (!button) return;
    button.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);
  function sync() {
    const el = list.current;
    if (!el?.firstElementChild) return;
    const step = (el.children[1] as HTMLElement | undefined)?.offsetTop ?? 0;
    const atEnd =
      el.scrollTop > 0 && el.scrollHeight - el.scrollTop - el.clientHeight < 2;
    choose(
      atEnd
        ? filtered.length - 1
        : Math.min(
            filtered.length - 1,
            Math.round(
              el.scrollTop /
                Math.max(
                  1,
                  step - (el.firstElementChild as HTMLElement).offsetTop,
                ),
            ),
          ),
    );
  }
  return (
    <>
      <Modal
        onClose={onClose}
        title="小组件库"
        closeOnBackdrop={false}
        overlayClassName="wcc-backdrop library-overlay"
        className="wcc-modal widget-catalog"
      >
        <div className="wcc-head">
          <div className="wcc-tabs" role="group" aria-label="小组件类型">
            {Object.keys(sections).map((name) => (
              <button
                type="button"
                key={name}
                aria-pressed={section === name}
                onClick={() => {
                  if (section === name) list.current?.scrollTo({ top: 0 });
                  setSection(name);
                  choose(0);
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <div className="wcc-search glass">
            <Icon name="search" size={14} />
            <input
              data-initial-focus
              type="search"
              placeholder="搜索小组件"
              aria-label="搜索小组件"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                choose(0);
              }}
            />
          </div>
        </div>
        <div className="wcc-body">
          <div className="wcc-side" ref={side} key={"side" + section + query}>
            {filtered.map((w, i) => (
              <button
                type="button"
                key={w.id}
                className={"wcc-side-item " + (active === i ? "active" : "")}
                aria-pressed={active === i}
                onClick={() => {
                  const el = list.current?.children[i] as
                    HTMLElement | undefined;
                  if (el)
                    list.current?.scrollTo({
                      top: el.offsetTop - 12,
                      behavior: matchMedia("(prefers-reduced-motion: reduce)")
                        .matches
                        ? "instant"
                        : "smooth",
                    });
                  choose(i);
                }}
              >
                <span
                  className="catalog-symbol"
                  style={{
                    backgroundColor:
                      tools.find((t) => t[0] === w.id)?.[4] ??
                      colors[WIDGET_KINDS.indexOf(w) % colors.length],
                  }}
                >
                  <Icon name={w.icon ?? "hash"} size={19} />
                </span>
                {w.name}
              </button>
            ))}
          </div>
          <div
            className="wcc-main"
            ref={list}
            key={section + query}
            onScroll={sync}
          >
            {filtered.map((w, i) => (
              <Card
                key={w.id}
                kind={w}
                first={i < 2}
                add={
                  destination
                    ? (size) => onAdd(destination.id, w.id, size)
                    : undefined
                }
                tryTool={tryTool}
              />
            ))}
            {!filtered.length && (
              <div className="wcc-empty" role="status">
                当前分类中没有匹配的小组件
              </div>
            )}
          </div>
        </div>
        <div className="wcc-foot">
          {destination ? (
            <div className="wcc-dest">
              <span>添加到</span>
              <div className="wcc-dest-select glass">
                <Icon name="folder" size={14} />
                <select
                  aria-label="添加到分类"
                  value={destination?.id ?? ""}
                  onChange={(e) => setTargetGroup(e.target.value)}
                >
                  {writable.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <Icon name="chevron-down" size={12} />
              </div>
            </div>
          ) : (
            <span className="library-count" style={{ marginLeft: 0 }}>
              {import.meta.env.MODE === "demo"
                ? "在线演示"
                : "没有可编辑的分类"}
            </span>
          )}
          <span className="library-count">{filtered.length} 项</span>
          <ModalClose className="wcc-btn-cancel">返回</ModalClose>
        </div>
      </Modal>
      {trial && (
        <WidgetDetailModal widget={trial} onClose={() => tryTool(undefined)} />
      )}
    </>
  );
};
