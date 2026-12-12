import SourceSearch from "./SourceSearch";
import { scenes } from "../utils/scenes";
import { canUseServices } from "../services/access";
import { ProjectIcon } from "./ProjectIcon";
import { useState, useEffect, useRef, useId } from "react";
import { Modal, ModalClose } from "../components/Modal";
import { Icon } from "../components/Icon";
import { useWorkspace } from "../hooks/useWorkspace";
import { launchItems } from "../utils/launchpad";
import type { IconView } from "../types";
import { serviceApi, type Directory } from "./api";
import { sections, type View } from "./workbench";
import "./center.css";
import "./commands.css";

export interface Destination {
  initialView?: View;
  initialSpace?: string;
  initialId?: string;
}
interface Action {
  title: string;
  info: string;
  icon: string;
  service?: Directory["items"][number];
  run: () => void;
  keywords?: string;
}

export default function Commands({
  close,
  visit,
  center,
  launch,
  preferences,
  admin,
}: {
  close: () => void;
  visit: (icon: IconView) => void;
  center: (dest: Destination) => void;
  launch: () => void;
  preferences: () => void;
  admin: () => void;
}) {
  const { me, workspace, fullWorkspace, updateTweaks, setActiveGroup } =
    useWorkspace();
  const allowed = canUseServices(me);
  const [loaded, set] = useState<Directory>();
  const dir = allowed ? loaded : undefined;
  const [error, failed] = useState(false);
  const [query, search] = useState("");
  const [index, move] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const rid = useId();
  const privileged = me?.role === "admin" || me?.role === "superadmin";
  useEffect(() => {
    if (!allowed) return;
    const ctrl = new AbortController();
    serviceApi
      .list(ctrl.signal)
      .then((data) => {
        if (!ctrl.signal.aborted) set(data);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) failed(true);
      });
    return () => ctrl.abort();
  }, [allowed, me?.id]);
  const choices = scenes(fullWorkspace.preferences.tweaks);
  const actions: Action[] = [
    ...(choices.length
      ? [
          {
            key: "",
            scene: {
              name: "默认桌面",
              groupIds: fullWorkspace.groups.map((g) => g.id),
            },
          },
          ...choices,
        ].flatMap(({ key, scene }) => {
          const first = scene.groupIds.find((id) =>
            fullWorkspace.groups.some((g) => g.id === id),
          );
          return first
            ? [
                {
                  title: scene.name,
                  icon: "grid",
                  info: "切换场景",
                  run: () => {
                    updateTweaks({ activeScene: key || undefined });
                    setActiveGroup(first);
                  },
                },
              ]
            : [];
        })
      : []),
    ...(allowed ? sections(privileged) : []).map((v) => ({
      icon: v.icon,
      title: v.label,
      info: "服务中心",
      run: () => center({ initialView: v.id }),
    })),
    { icon: "grid-3x3", title: "启动器", info: "打开", run: launch },
    { icon: "settings", title: "偏好设置", info: "打开", run: preferences },
    ...(privileged
      ? [{ icon: "shield", title: "管理后台", info: "打开", run: admin }]
      : []),
    ...(dir?.spaces ?? []).map((s) => ({
      icon: "folder",
      title: s.name,
      info: "空间",
      run: () => center({ initialSpace: s.id }),
    })),
    ...(dir?.items ?? []).map((s) => ({
      icon: "activity",
      service: s,
      title: s.name,
      info: "服务 · " + (s.category || "未分类"),
      keywords: s.description,
      run: () => center({ initialId: s.id, initialSpace: "" }),
    })),
    ...launchItems(workspace.groups, workspace.icons).map(
      ({ icon, path, search }) => ({
        icon: "external",
        title: icon.name,
        info: "网站 · " + path,
        keywords: search,
        run: () => visit(icon),
      }),
    ),
  ];
  const terms = query.toLowerCase().trim().split(/\s+/);
  const visible = actions.filter((a) =>
    terms.every((term) =>
      [a.title, a.info, a.keywords].join(" ").toLowerCase().includes(term),
    ),
  );
  const selected = Math.min(index, visible.length - 1);
  useEffect(() => {
    list.current?.children.item(selected)?.scrollIntoView({ block: "nearest" });
  }, [selected, query]);
  const run = (a?: Action) => {
    if (a) {
      close();
      a.run();
    }
  };
  return (
    <Modal
      overlayClassName="service-overlay"
      className="service-window command-window"
      title="全局搜索"
      onClose={close}
    >
      <div className="command-query">
        <Icon name="search" size={20} />
        <input
          data-initial-focus
          role="combobox"
          aria-label="搜索网站、服务和操作"
          autoComplete="off"
          aria-controls={rid}
          aria-expanded="true"
          aria-activedescendant={selected >= 0 ? rid + selected : undefined}
          value={query}
          onChange={(e) => {
            search(e.target.value);
            move(0);
          }}
          placeholder="搜索网站、服务、空间或操作"
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !visible.length) return;
            if (e.key === "Enter") {
              e.preventDefault();
              run(visible[selected]);
            }
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              move(
                (selected + (e.key === "ArrowDown" ? 1 : -1) + visible.length) %
                  visible.length,
              );
            }
          }}
        />
        <ModalClose aria-label="关闭全局搜索">Esc</ModalClose>
      </div>
      {privileged && allowed && import.meta.env.MODE !== "demo" && (
        <SourceSearch key={me?.id} query={query} />
      )}
      <div
        className="command-results"
        role="listbox"
        aria-label="搜索结果"
        id={rid}
        ref={list}
      >
        {visible.map((a, i) => (
          <button
            role="option"
            type="button"
            tabIndex={-1}
            aria-selected={i === selected}
            id={rid + i}
            key={i}
            onClick={() => run(a)}
          >
            <ProjectIcon
              service={a.service}
              targets={dir?.targets}
              fallback={<Icon name={a.icon} size={17} />}
            />
            <b>{a.title}</b>
            <span>{a.info}</span>
          </button>
        ))}
      </div>
      {!visible.length && <p role="status">没有匹配项</p>}
      {error && <p role="alert">服务目录暂不可用，仍可搜索桌面网站</p>}
    </Modal>
  );
}
