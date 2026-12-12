import type { Tweaks } from "../../types";
export const labels = {
  resources: "资源占用",
  events: "最近事件",
  network: "网络质量",
  traffic: "实时流量",
  docker: "容器状态",
  map: "节点分布",
  services: "服务响应时间",
};
export type Block = keyof typeof labels;
export const available = Object.keys(labels) as Block[];
export type Layout = { blocks: Block[]; wide: Block[]; home: boolean };
export function layout(raw: Tweaks["monitorBoard"]): Layout {
  const valid = (v: unknown) =>
    Array.isArray(v)
      ? [
          ...new Set(
            v.filter((item): item is Block => available.includes(item)),
          ),
        ]
      : [];
  const blocks = valid(raw?.blocks);
  return {
    blocks: blocks.length ? blocks : available,
    wide: raw ? valid(raw.wide) : ["docker", "map", "services"],
    home: raw?.home === true,
  };
}
export function move(items: Block[], from: Block, to: Block) {
  if (!items.includes(from) || !items.includes(to) || from === to) return items;
  const next = items.filter((k) => k !== from);
  next.splice(items.indexOf(to), 0, from);
  return next;
}
