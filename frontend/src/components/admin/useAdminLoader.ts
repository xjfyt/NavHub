import { useEffect, useEffectEvent, useReducer, useState } from "react";

// query 使用稳定的 API 方法或 useCallback，参数改变时自动刷新。
// 加载状态由已完成的请求推导。分页/筛选后即使旧响应更晚返回，也不会覆盖当前页或弹出过期错误。
export function useAdminLoader<T>(
  query: () => Promise<T>,
  onData: (data: T) => void,
  onError: (error: unknown) => void,
) {
  const [version, reload] = useReducer((n: number) => n + 1, 0);
  const [settled, setSettled] = useState<{
    query: typeof query;
    version: number;
  } | null>(null);
  const success = useEffectEvent(onData);
  const failure = useEffectEvent(onError);

  useEffect(() => {
    let current = true;
    query().then(
      (data) => {
        if (!current) return;
        success(data);
        setSettled({ query, version });
      },
      (error: unknown) => {
        if (!current) return;
        failure(error);
        setSettled({ query, version });
      },
    );
    return () => {
      current = false;
    };
  }, [query, version]);

  return {
    loading: settled?.query !== query || settled.version !== version,
    reload,
  };
}
