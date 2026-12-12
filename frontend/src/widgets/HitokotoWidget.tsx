import { isPreview } from "./types";
import { useWidgetData } from "../hooks/useWidgetData";
import { useWidgetConfig } from "../hooks/useWidgetConfig";
import type { WidgetProps } from "./types";

export type HitokotoType =
  "a" | "b" | "c" | "d" | "e" | "f" | "g" | "h" | "i" | "j" | "k" | "l";

interface HitokotoConfig {
  type?: HitokotoType | "";
}

const DEFAULTS: HitokotoConfig = { type: "" };

interface HitokotoResp {
  hitokoto: string;
  from?: string;
  from_who?: string;
}

function useHitokoto(type: HitokotoConfig["type"], enabled = true) {
  const { data, loading, error, refresh } = useWidgetData(
    async (signal) => {
      const url = new URL("https://v1.hitokoto.cn/");
      url.searchParams.set("encode", "json");
      if (type) url.searchParams.set("c", type);
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const quote = (await response.json()) as HitokotoResp;
      if (!quote?.hitokoto) throw new Error("一言内容为空");
      return quote;
    },
    [type],
    { enabled },
  );
  return {
    data: !enabled
      ? { hitokoto: "行到水穷处，坐看云起时。", from: "王维" }
      : error
        ? { hitokoto: "生活明朗，万物可爱。", from: "NavHub" }
        : data,
    loading,
    load: refresh,
    error: error ? "一言加载失败，已显示离线文案" : null,
  };
}

export const HitokotoWidget = ({ w }: WidgetProps<HitokotoConfig> = {}) => {
  const { config } = useWidgetConfig<HitokotoConfig>(w, DEFAULTS);
  const { data, loading, error, load } = useHitokoto(
    config.type,
    !isPreview(w),
  );

  return (
    <div className="widget w-hitokoto">
      <div className="widget-header">
        <span className="widget-title">一言</span>
        <button
          onClick={(e) => {
            e.stopPropagation();
            load();
          }}
          onMouseDown={(e) => e.stopPropagation()}
          disabled={loading}
          style={{
            background: "transparent",
            border: "none",
            color: "var(--text-soft)",
            cursor: "pointer",
            padding: 2,
            opacity: loading ? 0.4 : 0.8,
          }}
          title="换一句"
        >
          <span
            style={{
              fontSize: 14,
              display: "inline-block",
              transform: loading ? "rotate(180deg)" : undefined,
              transition: "transform 300ms",
            }}
          >
            ↻
          </span>
        </button>
      </div>
      {data ? (
        <>
          {error && (
            <div
              className="muted"
              style={{
                fontSize: 11,
                color: "var(--warn, #d98a00)",
                marginBottom: 6,
              }}
            >
              {error}
            </div>
          )}
          <div
            style={{
              fontSize: 14,
              lineHeight: 1.55,
              letterSpacing: "0.01em",
            }}
          >
            「{data.hitokoto}」
          </div>
          {(data.from_who || data.from) && (
            <div
              className="muted"
              style={{ marginTop: 10, fontSize: 11, textAlign: "right" }}
            >
              —— {[data.from_who, data.from].filter(Boolean).join(" · ")}
            </div>
          )}
        </>
      ) : (
        <div className="muted" style={{ fontSize: 12 }}>
          {loading ? "加载中…" : ""}
        </div>
      )}
    </div>
  );
};

export const HitokotoDetail = ({ w }: WidgetProps<HitokotoConfig> = {}) => {
  const { config } = useWidgetConfig<HitokotoConfig>(w, DEFAULTS);
  const { data, loading, error, load } = useHitokoto(config.type);
  return (
    <div style={{ display: "grid", gap: 20, padding: "20px 0" }}>
      {data ? (
        <>
          {error && (
            <div
              className="muted"
              style={{
                fontSize: 12,
                color: "var(--warn, #d98a00)",
                textAlign: "center",
              }}
            >
              {error}
            </div>
          )}
          <div
            style={{
              fontSize: 22,
              lineHeight: 1.7,
              textAlign: "center",
              letterSpacing: "0.02em",
            }}
          >
            「{data.hitokoto}」
          </div>
          {(data.from_who || data.from) && (
            <div className="muted" style={{ fontSize: 13, textAlign: "right" }}>
              —— {[data.from_who, data.from].filter(Boolean).join(" · ")}
            </div>
          )}
        </>
      ) : (
        <div className="muted" style={{ fontSize: 13, textAlign: "center" }}>
          {loading ? "加载中…" : ""}
        </div>
      )}
      <div style={{ display: "flex", justifyContent: "center" }}>
        <button
          className="wcc-btn-add"
          style={{ padding: "8px 22px" }}
          onClick={load}
          disabled={loading}
        >
          换一句
        </button>
      </div>
    </div>
  );
};
