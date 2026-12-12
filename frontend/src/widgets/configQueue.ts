type Snapshot = Record<string, unknown>;
type Listener = (error: unknown, saved?: Snapshot) => void;

interface Entry {
  snapshot: Snapshot;
  timer?: ReturnType<typeof setTimeout>;
  busy: boolean;
  listeners: Set<Listener>;
}

/** The tile and its detail share a draft and at most one in-flight write per id. */
export function createConfigQueue(
  write: (id: string, snapshot: Snapshot) => Promise<unknown>,
) {
  const entries = new Map<string, Entry>();
  async function flush(id: string) {
    const entry = entries.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    entry.timer = undefined;
    if (entry.busy) return;
    const snapshot = entry.snapshot;
    entry.busy = true;
    let error: unknown;
    try {
      await write(id, snapshot);
    } catch (e) {
      error = e ?? new Error("Widget save failed");
    }
    entry.busy = false;
    if (entry.snapshot !== snapshot) {
      // The newer edit either still has a timer or was already flushed during the write.
      if (entry.timer === undefined) void flush(id);
      return;
    }
    clearTimeout(entry.timer);
    entries.delete(id);
    for (const notify of entry.listeners) {
      if (error) notify(error);
      else notify(undefined, snapshot);
    }
  }
  function schedule(
    id: string,
    snapshot: Snapshot,
    delay: number,
    listener: Listener,
  ) {
    const entry: Entry = entries.get(id) ?? {
      snapshot,
      busy: false,
      listeners: new Set(),
    };
    clearTimeout(entry.timer);
    entry.snapshot = snapshot;
    entry.listeners.add(listener);
    entry.timer = setTimeout(() => void flush(id), delay);
    entries.set(id, entry);
  }
  // A settings dialog saves the whole JSON object. Finish older tile edits first.
  function drain(id: string): Promise<void> {
    const entry = entries.get(id);
    if (!entry) return Promise.resolve();
    return new Promise<void>((resolve) => {
      entry.listeners.add(() => resolve());
      void flush(id);
    });
  }
  return {
    schedule,
    flush,
    drain,
    draft: (id: string) => entries.get(id)?.snapshot,
  };
}
