package cn.xjfyt.navhub;

import android.app.AlertDialog;
import android.app.Dialog;
import android.graphics.Typeface;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.widget.*;

import static android.view.ViewGroup.LayoutParams.*;

/** Native controls live below the page, so web content never obscures the URL or the controls. */
final class NavigationBar {
    final LinearLayout root;
    private final MainActivity app;
    private boolean compact;
    private TextView domain;
    private ImageButton back, forward;
    private boolean wide;

    NavigationBar(MainActivity app) {
        this.app = app;
        root = app.row();
        root.setVisibility(View.GONE);
        root.setGravity(Gravity.CENTER);
    }

    void update(boolean redraw) {
        Page selected = app.current();
        if (selected == null || selected.web == null) return;
        if (redraw) draw(selected);
        if (domain != null) {
            String host = selected.domain();
            if (!host.contentEquals(domain.getText())) domain.setText(host);
        }
        if (back != null) enabled(back, selected.web.canGoBack() || !selected.isHome);
        if (forward != null) enabled(forward, selected.web.canGoForward());
    }

    private static void enabled(View button, boolean active) {
        button.setEnabled(active);
        button.setAlpha(active ? 1f : .35f);
    }

    private void draw(Page selected) {
        root.removeAllViews();
        domain = null;
        back = forward = null;
        int width = app.getResources().getConfiguration().screenWidthDp;
        wide = width >= 640;
        boolean home = selected.isHome;
        ImageButton homeButton = app.tool(root, R.drawable.home, "主页", () -> app.select(app.tabs.home()));
        if (home) homeButton.setColorFilter(app.accent);
        if (compact && !home) {
            domain = host(root, selected);
            app.tool(root, R.drawable.expand, "展开工具栏", this::toggle);
            for (int i = 0; i < root.getChildCount(); ++i)
                root.getChildAt(i).getLayoutParams().height = app.dp(36);
            return;
        }

        if (wide || !home) {
            back = app.tool(root, R.drawable.back, "后退", app::navigateBack);
            if (wide) forward = app.tool(root, R.drawable.forward, "前进", () -> selected.web.goForward());
        }
        if (wide || home) app.tool(root, R.drawable.reload, "刷新", selected::reload);
        if (wide) {
            drawStrip(selected);
        } else if (home) {
            TextView name = line(Links.demo(app.home) ? "演示 · 数据不保存" : selected.domain(), 13, app.muted);
            name.setGravity(Gravity.CENTER);
            name.setOnClickListener(v -> app.settings());
            root.addView(name, new LinearLayout.LayoutParams(0, app.dp(48), 1));
        } else {
            domain = host(root, selected);
        }
        count();
        if (!home) {
            app.tool(root, R.drawable.close, "关闭网页", () -> app.closePage(selected));
            if (wide) app.tool(root, R.drawable.collapse, "收起工具栏", this::toggle);
        }
        if (wide || home) app.tool(root, R.drawable.settings, "设置", app::settings);
        else app.tool(root, R.drawable.more, "更多操作", () -> options(selected));
    }

    private TextView host(LinearLayout parent, Page page) {
        TextView label = line(page.domain(), 14, app.ink);
        label.setGravity(Gravity.CENTER);
        label.setTextDirection(View.TEXT_DIRECTION_LTR);
        label.setEllipsize(TextUtils.TruncateAt.MIDDLE);
        label.setOnClickListener(v -> options(page));
        parent.addView(label, new LinearLayout.LayoutParams(0, app.dp(48), 1));
        return label;
    }

    private void drawStrip(Page selected) {
        HorizontalScrollView scroll = new HorizontalScrollView(app);
        scroll.setHorizontalScrollBarEnabled(false);
        LinearLayout strip = app.row();
        scroll.addView(strip);
        root.addView(scroll, new LinearLayout.LayoutParams(0, app.dp(48), 1));
        if (app.tabs.size() == 1) {
            TextView label = line(Links.demo(app.home) ? "演示 · 数据不保存" : selected.domain(), 14, app.muted);
            strip.addView(label, WRAP_CONTENT, app.dp(48));
            label.setGravity(Gravity.CENTER_VERTICAL);
            return;
        }
        for (Page page : app.tabs.tabs()) {
            if (page.isHome) continue;
            LinearLayout tab = app.row();
            tab.setPadding(app.dp(12), 0, 0, 0);
            tab.setBackground(app.rounded(page == selected ? app.chip : app.surface, 14));
            TextView label = host(tab, page);
            label.setGravity(Gravity.CENTER_VERTICAL);
            if (page == selected) {
                domain = label;
                label.setTextColor(app.accent);
                scroll.post(() -> scroll.scrollTo(tab.getLeft(), 0));
            } else label.setOnClickListener(v -> app.select(page));
            app.tool(tab, R.drawable.close, "关闭 " + page.domain(), () -> app.closePage(page));
            strip.addView(tab, app.dp(192), app.dp(40));
        }
    }

    private void count() {
        FrameLayout holder = new FrameLayout(app);
        TextView number = app.text(String.valueOf(app.tabs.size()), 12, app.ink);
        number.setGravity(Gravity.CENTER);
        number.setTypeface(Typeface.DEFAULT_BOLD);
        var square = app.rounded(app.surface, 6);
        square.setStroke(app.dp(2), app.ink);
        number.setBackground(square);
        holder.addView(number, new FrameLayout.LayoutParams(app.dp(23), app.dp(23), Gravity.CENTER));
        holder.setContentDescription("标签页");
        holder.setTooltipText("标签页 · 长按切回上个页面");
        holder.setOnClickListener(v -> overview());
        holder.setOnLongClickListener(v -> {
            if (app.tabs.previous() == null) overview();
            else app.select(app.tabs.previous());
            return true;
        });
        root.addView(holder, app.dp(48), app.dp(48));
    }

    private void toggle() {
        compact = !compact;
        update(true);
    }

    private void options(Page page) {
        PopupMenu menu = new PopupMenu(app, root, Gravity.END);
        menu.getMenu().add("查看完整网址").setOnMenuItemClickListener(item -> {
            new AlertDialog.Builder(app).setTitle("当前网址").setMessage(page.url())
                    .setPositiveButton("关闭", null).show();
            return true;
        });
        add(menu, "复制链接", () -> app.copy(page.url())).setIcon(R.drawable.copy);
        add(menu, "在浏览器打开", () -> app.external(page.url())).setIcon(R.drawable.external);
        if (!wide || compact) {
            add(menu, "刷新", page::reload);
            add(menu, "前进", () -> page.web.goForward()).setEnabled(page.web.canGoForward());
        }
        if (compact) add(menu, "标签页", this::overview);
        add(menu, compact ? "展开工具栏" : "收起工具栏", this::toggle);
        add(menu, "设置", app::settings);
        menu.show();
    }

    private android.view.MenuItem add(PopupMenu menu, String label, Runnable action) {
        return menu.getMenu().add(label).setOnMenuItemClickListener(item -> {
            action.run();
            return true;
        });
    }

    private TextView line(String text, int size, int color) {
        TextView v = app.text(text, size, color);
        v.setSingleLine();
        v.setEllipsize(TextUtils.TruncateAt.END);
        return v;
    }

    private void overview() {
        Dialog dialog = new Dialog(app);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout body = app.column();
        body.setPadding(app.dp(16), app.dp(10), app.dp(16), app.dp(16));
        LinearLayout head = app.row();
        TextView heading = app.text("标签页  " + app.tabs.size(), 19, app.ink);
        heading.setTypeface(Typeface.DEFAULT_BOLD);
        head.addView(heading, new LinearLayout.LayoutParams(0, WRAP_CONTENT, 1));
        app.tool(head, R.drawable.close, "关闭列表", dialog::dismiss);
        body.addView(head);
        ScrollView scroll = new ScrollView(app);
        LinearLayout list = app.column();
        scroll.addView(list);
        body.addView(scroll, new LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, 1));
        for (Page p : app.tabs.tabs()) {
            boolean selected = p == app.current();
            LinearLayout entry = app.row();
            entry.setBackground(app.rounded(selected ? app.chip : app.surface, 16));
            entry.setPadding(app.dp(12), 0, 0, 0);
            LinearLayout labels = app.column();
            labels.setGravity(Gravity.CENTER_VERTICAL);
            String name = p.isHome ? "NavHub · 主页" : p.title.isEmpty() ? p.domain() : p.title;
            labels.addView(line(name, 16, selected ? app.accent : app.ink));
            labels.addView(line(p.domain() + (p.web == null ? "  ·  已休眠" : ""), 13, app.muted));
            labels.setOnClickListener(v -> { dialog.dismiss(); app.select(p); });
            entry.addView(labels, new LinearLayout.LayoutParams(0, app.dp(64), 1));
            if (!p.isHome) app.tool(entry, R.drawable.close, "关闭 " + name, () -> {
                dialog.dismiss();
                app.closePage(p);
                overview();
            });
            list.addView(entry);
            if (selected) scroll.post(() -> scroll.scrollTo(0, entry.getTop() - app.dp(80)));
        }
        if (app.tabs.size() > 1) {
            body.addView(new Space(app), 1, app.dp(12));
            body.addView(app.button("关闭全部网页", false, () ->
                    new AlertDialog.Builder(app).setTitle("关闭所有网页并保留主页？")
                            .setNegativeButton("取消", null).setPositiveButton("关闭全部", (d, i) -> {
                                dialog.dismiss();
                                app.closeOthers();
                            }).show()));
        }
        dialog.setContentView(body);
        Window window = dialog.getWindow();
        window.setBackgroundDrawable(app.rounded(app.surface, 24));
        var metrics = app.getResources().getDisplayMetrics();
        int height = Math.min((int)(metrics.heightPixels * .78f), app.dp(150 + 64 * app.tabs.size()));
        window.setLayout(Math.min(app.dp(520), metrics.widthPixels - app.dp(32)), height);
        dialog.show();
    }
}
