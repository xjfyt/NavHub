package cn.xjfyt.navhub;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** Stable visual order, independent most-recent-first focus history. Item zero is pinned. */
final class TabSet<T> {
    private final ArrayList<T> order = new ArrayList<>();
    private final ArrayList<T> recent = new ArrayList<>();
    int size() { return order.size(); }
    T home() { return order.isEmpty() ? null : order.get(0); }
    T selected() { return recent.isEmpty() ? null : recent.get(0); }
    T previous() { return recent.size() > 1 ? recent.get(1) : null; }
    List<T> tabs() { return Collections.unmodifiableList(order); }

    void add(T item) {
        if (item == null || order.contains(item)) throw new IllegalArgumentException();
        order.add(item);
        select(item);
    }

    boolean select(T item) {
        if (!order.contains(item) || item == selected()) return false;
        recent.remove(item);
        recent.add(0, item);
        return true;
    }

    boolean close(T item) {
        if (item == home() || !order.remove(item)) return false;
        recent.remove(item);
        return true;
    }

    /** Snapshot in oldest-first order. Never unload the workspace or the foreground tab. */
    List<T> cold(int keep) {
        var result = new ArrayList<T>();
        int warm = 0;
        for (T item : recent) {
            if (item == home()) continue;
            if (warm++ >= keep && item != selected()) result.add(item);
        }
        Collections.reverse(result);
        return result;
    }

    void clear() {
        order.clear();
        recent.clear();
    }
}
