import { useEffect, useRef, useState } from "react";
import { request } from "../api";
import { safeHttpUrl } from "../utils/iconSources";
type Result = { url: string; title: string };
export default function SourceSearch({ query }: { query: string }) {
  const [sources, set] = useState<string[]>([]);
  const [response, show] = useState<{
    term: string;
    items: Result[];
    status: string;
  }>();
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    request<string[]>("/api/services/search-sources", { signal: ctrl.signal })
      .then((d) => {
        if (Array.isArray(d) && !ctrl.signal.aborted) set(d);
      })
      .catch(() => {});
    return () => {
      ctrl.abort();
      active.current?.abort();
    };
  }, []);
  const term = query.trim();
  async function submit(source: string) {
    active.current?.abort();
    const ctrl = new AbortController();
    active.current = ctrl;
    show({ term, items: [], status: "正在搜索 " + source + "…" });
    try {
      const items = await request<Result[]>("/api/services/search", {
        method: "POST",
        signal: ctrl.signal,
        body: JSON.stringify({ source, query: term }),
      });
      if (!ctrl.signal.aborted)
        show({
          term,
          items,
          status: items.length ? source : source + " 无匹配项",
        });
    } catch {
      if (!ctrl.signal.aborted)
        show({ term, items: [], status: source + " 暂不可用" });
    }
  }
  if (!sources.length || !term) return null;
  return (
    <section className="command-sources" aria-label="扩展搜索">
      <div>
        发送到{" "}
        {sources.map((s) => (
          <button key={s} onClick={() => void submit(s)}>
            {s}
          </button>
        ))}
      </div>
      {response?.term === term && (
        <>
          <small role="status">{response.status}</small>
          {response.items.map(({ url, title }, i) =>
            safeHttpUrl(url) ? (
              <a href={url} target="_blank" rel="noreferrer" key={i}>
                {title} ↗
              </a>
            ) : null,
          )}
        </>
      )}
    </section>
  );
}
