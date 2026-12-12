import { useState, type ReactNode } from "react";
import { Icon } from "../../components/Icon";
import { useWorkspace } from "../../hooks/useWorkspace";
import { eventLabels, dateLabel, type Incident } from "../fleet/model";
import { health, type Host } from "./data";
import { Traffic } from "./Traffic";
import { Quality, Topology } from "./Topology";
import {
  available,
  labels,
  layout,
  move,
  type Block,
  type Layout,
} from "./layout";

const hasNetwork = (h: Host) => h.stats?.probes?.length;
function Resources({ hosts }: { hosts: Host[] }) {
  return (
    <div className="board-resources">
      <div>
        <span>主机</span>
        <span>CPU</span>
        <span>内存</span>
        <span>磁盘</span>
      </div>
      {hosts.map((h) => (
        <div key={h.id}>
          <b>{h.name}</b>
          {[h.cpu, h.memory, h.disk].map((value, i) => (
            <div key={i}>
              <span>{value == null ? "—" : value.toFixed(1) + "%"}</span>
              <i>
                <b
                  style={{
                    width: (value ?? 0) + "%",
                    background:
                      value != null && value >= h.threshold
                        ? "var(--mon-bad)"
                        : undefined,
                  }}
                />
              </i>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
function ContainerSummary({
  hosts,
  onPick,
}: {
  hosts: Host[];
  onPick: (id: string) => void;
}) {
  return (
    <div className="board-docker">
      {hosts.map((h) => {
        const items = h.stats?.docker;
        const problems = items?.filter((c) =>
          ["bad", "warn"].includes(health(c).color),
        ).length;
        return (
          <button
            key={h.id}
            type="button"
            disabled={!items}
            onClick={() => onPick(h.id)}
          >
            <b>{h.name}</b>
            <span>
              {items?.map((c) => (
                <i
                  key={c.name}
                  data-tone={health(c).color}
                  title={c.name + " · " + health(c).label}
                />
              ))}
            </span>
            <small>
              {items
                ? problems
                  ? problems + " 项需关注"
                  : items.length + " 个容器"
                : "暂无数据"}
            </small>
          </button>
        );
      })}
    </div>
  );
}
type Props = {
  hosts: Host[];
  events: Incident[];
  checks: ReactNode;
  onDevices: () => void;
  onPick: (id: string) => void;
};
export function Board({ hosts, events, checks, onPick, onDevices }: Props) {
  const { workspace, updateTweaks } = useWorkspace();
  const [draft, set] = useState<Layout | null>(null);
  const [held, grab] = useState<Block>();
  const [target, hover] = useState<Block>();
  const config = draft ?? layout(workspace.preferences.tweaks.monitorBoard);
  function rearrange(from: Block, to: Block) {
    if (draft) set({ ...draft, blocks: move(draft.blocks, from, to) });
  }
  const { blocks, wide } = config;
  const toggle = (list: Block[], key: Block) =>
    list.includes(key) ? list.filter((k) => k !== key) : [...list, key];
  const blank = <p className="board-empty">暂无记录</p>;
  const panels: Record<Block, ReactNode> = {
    resources: <Resources hosts={hosts} />,
    docker: <ContainerSummary hosts={hosts} onPick={onPick} />,
    map: <Topology hosts={hosts} />,
    events: events.length
      ? events.slice(0, 8).map((e) => (
          <button
            type="button"
            key={e.id}
            onClick={onDevices}
            className="board-event"
          >
            <b>{e.name}</b>
            <span>{eventLabels[e.state]}</span>
            <small>{dateLabel(e.startedAt)}</small>
            <span className="mon-pill" data-tone={e.endedAt ? "ok" : "warn"}>
              {e.endedAt ? "已结束" : "处理中"}
            </span>
          </button>
        ))
      : blank,
    network: hosts.some(hasNetwork) ? (
      hosts.filter(hasNetwork).map((h) => (
        <div className="board-traffic" key={h.id}>
          <b>{h.name}</b>
          <Quality host={h} />
        </div>
      ))
    ) : (
      <p className="board-empty">未收到 TCP 或 ICMP 样本</p>
    ),
    traffic: hosts.map((h) => (
      <div className="board-traffic" key={h.id}>
        <b>{h.name}</b>
        <Traffic host={h} />
      </div>
    )),
    services: checks,
  };
  return (
    <>
      <div className="board-controls">
        {draft ? (
          <>
            <label>
              <input
                type="checkbox"
                checked={draft.home}
                onChange={(e) => set({ ...draft, home: e.target.checked })}
              />
              打开监控时显示看板
            </label>
            <button type="button" onClick={() => set(layout(undefined))}>
              恢复预设
            </button>
            <button type="button" onClick={() => set(null)}>
              取消
            </button>
            <button
              type="button"
              onClick={() => {
                updateTweaks({ monitorBoard: draft });
                set(null);
              }}
            >
              保存布局
            </button>
          </>
        ) : (
          <button type="button" onClick={() => set(config)}>
            <Icon name="edit" size={14} /> 自定义看板
          </button>
        )}
      </div>
      {draft && (
        <div className="board-choices">
          {available.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={blocks.includes(key)}
              disabled={blocks.includes(key) && blocks.length === 1}
              onClick={() => set({ ...draft, blocks: toggle(blocks, key) })}
            >
              {labels[key]}
            </button>
          ))}
        </div>
      )}
      <div className="board-grid">
        {blocks.map((key, i) => (
          <section
            key={key}
            aria-label={labels[key]}
            className="mon-card board-panel"
            data-wide={wide.includes(key)}
            data-drop={target === key}
            data-held={held === key}
            onDragOver={(e) => {
              if (held) {
                e.preventDefault();
                hover(key);
              }
            }}
            onDrop={(e) => {
              if (held) {
                e.preventDefault();
                rearrange(held, key);
                grab(undefined);
                hover(undefined);
              }
            }}
          >
            {(draft || !["services", "map"].includes(key)) && (
              <div
                className="mon-row board-head"
                draggable={!!draft}
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/plain", labels[key]);
                  grab(key);
                }}
                onDragEnd={() => {
                  grab(undefined);
                  hover(undefined);
                }}
              >
                {draft && <Icon name="grid" size={16} />}
                <strong>{labels[key]}</strong>
                {draft && (
                  <>
                    <button
                      type="button"
                      title="前移"
                      aria-label={"前移" + labels[key]}
                      disabled={i === 0}
                      onClick={() => rearrange(key, blocks[i - 1])}
                    >
                      <Icon name="arrow-left" size={14} />
                    </button>
                    <button
                      type="button"
                      title="后移"
                      aria-label={"后移" + labels[key]}
                      disabled={i === blocks.length - 1}
                      onClick={() => rearrange(key, blocks[i + 1])}
                    >
                      <Icon name="arrow-right" size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => set({ ...draft, wide: toggle(wide, key) })}
                    >
                      {wide.includes(key) ? "半宽" : "整行"}
                    </button>
                  </>
                )}
              </div>
            )}
            <div className="board-content" inert={!!draft}>
              {panels[key]}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
