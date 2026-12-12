import { afterEach, expect, it, vi } from "vitest";
import { createConfigQueue } from "./configQueue";

afterEach(() => {
  vi.useRealTimers();
});

it("合并磁贴与详情的编辑，关闭详情立即保存且不会重复写入", async () => {
  vi.useFakeTimers();
  const write = vi.fn().mockResolvedValue(undefined);
  const queue = createConfigQueue(write);
  const tile = vi.fn(),
    detail = vi.fn();
  queue.schedule("todo", { items: [1] }, 600, tile);
  queue.schedule("todo", { items: [1, 2] }, 600, detail);
  expect(queue.draft("todo")).toEqual({ items: [1, 2] });
  await queue.flush("todo");
  await vi.advanceTimersByTimeAsync(600);
  expect(write).toHaveBeenCalledExactlyOnceWith("todo", { items: [1, 2] });
  expect(tile).toHaveBeenCalledTimes(1);
  expect(detail).toHaveBeenCalledTimes(1);
  expect(queue.draft("todo")).toBeUndefined();
});

it("慢请求完成前的新编辑顺序写入，旧响应不会覆盖草稿", async () => {
  vi.useFakeTimers();
  let finish!: () => void;
  const write = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValue(undefined);
  const queue = createConfigQueue(write);
  const result = vi.fn();
  queue.schedule("note", { text: "a" }, 600, result);
  await vi.advanceTimersByTimeAsync(600);
  queue.schedule("note", { text: "ab" }, 600, result);
  await vi.advanceTimersByTimeAsync(600);
  expect(write).toHaveBeenCalledTimes(1);
  expect(result).not.toHaveBeenCalled();
  finish();
  await vi.advanceTimersByTimeAsync(0);
  expect(write).toHaveBeenLastCalledWith("note", { text: "ab" });
  expect(result).toHaveBeenCalledTimes(1);
});

it("写入失败后释放草稿，其他组件可以独立保存", async () => {
  vi.useFakeTimers();
  const failure = new Error("断网");
  const queue = createConfigQueue(async (id) => {
    if (id === "A") throw failure;
  });
  const a = vi.fn(),
    b = vi.fn();
  queue.schedule("A", {}, 30, a);
  queue.schedule("B", {}, 60, b);
  await vi.advanceTimersByTimeAsync(30);
  expect(a).toHaveBeenCalledWith(failure);
  expect(queue.draft("A")).toBeUndefined();
  expect(b).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(30);
  expect(b).toHaveBeenCalledWith(undefined, {});
});

it("设置面板保存前等待磁贴已发出的请求完成", async () => {
  let finish!: () => void;
  const queue = createConfigQueue(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  queue.schedule("weather", { unit: "f" }, 600, vi.fn());
  void queue.flush("weather");
  const done = vi.fn();
  const pending = queue.drain("weather").then(done);
  await Promise.resolve();
  expect(done).not.toHaveBeenCalled();
  finish();
  await pending;
  expect(done).toHaveBeenCalledTimes(1);
});
