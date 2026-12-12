package cn.xjfyt.navhub;

import android.app.AlertDialog;
import android.app.Dialog;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.InsetDrawable;
import android.graphics.drawable.RippleDrawable;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.widget.*;
import java.util.HashMap;

import static android.view.ViewGroup.LayoutParams.*;

/** Native controls live below the page, so web content never obscures the URL or the controls. */
final class NavigationBar {
    final LinearLayout root;
    private final MainActivity app;
    private static final int GLYPH = 0xfff2f6ff;
    private static final int SOFT = 0xffc8d3e3;
    private final SharedPreferences prefs;
    private boolean compactHome, compactBrowser;
    private final HashMap<Page, TextView> stripLabels = new HashMap<>();
    private TextView domain;
    private ImageButton back, forward;
    private boolean wide;

    NavigationBar(MainActivity app, SharedPreferences prefs) {
        this.prefs = prefs;
        compactHome = prefs.getBoolean("compactHome", false);
        compactBrowser = prefs.getBoolean("compactBrowser", false);
        this.app = app;
        root = app.row();
        root.setVisibility(View.GONE);
        root.setGravity(Gravity.CENTER);
        root.setPadding(app.dp(4), 0, app.dp(4), 0);
        var glass = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{0xd32a354b, 0xe1131d30});
        glass.setCornerRadius(app.dp(28));
        glass.setStroke(1, 0x55e2eeff);
        root.setBackground(glass);
        root.setElevation(app.dp(6));
    }

    private boolean compact() {
        return app.current() != null && app.current().isHome ? compactHome : compactBrowser;
    }

    int height() { return app.dp(compact() ? 36 : 44); }

    int width(int available) {
        Page p = app.current();
        int max = Math.max(1, available - app.dp(24));
        if (p == null) return max;
        if (compact()) return Math.min(max, app.dp(p.isHome ? 96 : 290));
        if (!p.isHome) return Math.min(max, app.dp(820));
        int strip = wide ? Math.min(540, (app.tabs.size() - 1) * 176) : 0;
        return Math.min(max, app.dp(232 + strip));
    }

    private ImageButton icon(LinearLayout parent, int image, String label, Runnable click) {
        ImageButton b = app.tool(parent, image, label, click);
        b.setColorFilter(GLYPH);
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x44ffffff), null, app.rounded(GLYPH, 24)));
        b.getLayoutParams().width = b.getLayoutParams().height = app.dp(44);
        b.setPadding(0, 0, 0, 0);
        return b;
    }

    void update(boolean redraw) {
        Page selected = app.current();
        if (selected == null || selected.web == null) return;
        if (redraw) {
            draw(selected);
            app.layoutChrome();
        }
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

    // Background tabs can finish their initial navigation after the user has
    // already returned home. Keep labels current without moving the scroll view.
    void addressChanged(Page page) {
        TextView label = stripLabels.get(page);
        if (label == null) return;
        String host = page.domain();
        if (!host.contentEquals(label.getText())) {
            label.setText(host);
            ImageButton close = (ImageButton) label.getTag();
            close.setContentDescription("关闭 " + host);
            close.setTooltipText("关闭 " + host);
        }
    }

    private void draw(Page selected) {
        stripLabels.clear();
        root.removeAllViews();
        domain = null;
        back = forward = null;
        int width = app.getResources().getConfiguration().screenWidthDp;
        wide = width >= 640;
        boolean home = selected.isHome;
        if (home && compactHome) {
            count();
            icon(root, R.drawable.expand, "展开工具栏", this::toggle);
            return;
        }
        ImageButton homeButton = icon(root, R.drawable.home, "主页", () -> app.select(app.tabs.home()));
        if (home) {
            homeButton.setColorFilter(0xffd0e8ff);
            homeButton.setBackground(new InsetDrawable(app.rounded(0x624f96f8, 18), app.dp(5)));
        }
        if (compact()) {
            domain = host(root, selected);
            icon(root, R.drawable.expand, "展开工具栏", this::toggle);
            return;
        }

        if (!home) {
            back = icon(root, R.drawable.back, "后退", app::navigateBack);
            if (wide) forward = icon(root, R.drawable.forward, "前进", () -> selected.web.goForward());
        }
        if (wide || home) icon(root, R.drawable.reload, "刷新", selected::reload);
        if (wide && app.tabs.size() > 1) drawStrip(selected);
        else if (!home) domain = host(root, selected);
        else {
            View separator = new View(app);
            separator.setBackgroundColor(0x3effffff);
            root.addView(separator, app.dp(1), app.dp(16));
        }
        count();
        if (!home) icon(root, R.drawable.close, "关闭网页", () -> app.closePage(selected));
        if (wide || home) {
            icon(root, R.drawable.settings, "设置", app::settings);
            icon(root, R.drawable.collapse, "收起工具栏", this::toggle);
        } else if (width >= 360) {
            icon(root, R.drawable.more, "更多操作", () -> options(selected));
        }
    }

    private TextView host(LinearLayout parent, Page page) {
        TextView label = line(page.domain(), 14, GLYPH);
        label.setGravity(Gravity.CENTER);
        label.setTextDirection(View.TEXT_DIRECTION_LTR);
        label.setEllipsize(TextUtils.TruncateAt.MIDDLE);
        label.setOnClickListener(v -> options(page));
        parent.addView(label, new LinearLayout.LayoutParams(0, app.dp(44), 1));
        return label;
    }

    private void drawStrip(Page selected) {
        HorizontalScrollView scroll = new HorizontalScrollView(app);
        scroll.setHorizontalScrollBarEnabled(false);
        LinearLayout strip = app.row();
        scroll.addView(strip);
        root.addView(scroll, new LinearLayout.LayoutParams(0, app.dp(44), 1));
        strip.setGravity(Gravity.CENTER_VERTICAL);
        scroll.setFillViewport(true);
        for (Page page : app.tabs.tabs()) {
            if (page.isHome) continue;
            LinearLayout tab = app.row();
            tab.setPadding(app.dp(12), 0, 0, 0);
            tab.setBackground(app.rounded(page == selected ? 0x426daaff : 0x00000000, 18));
            TextView label = host(tab, page);
            label.setGravity(Gravity.CENTER_VERTICAL);
            if (page == selected) {
                domain = label;
                label.setTextColor(0xffd5e9ff);
                scroll.post(() -> scroll.scrollTo(tab.getLeft(), 0));
            } else {
                label.setTextColor(SOFT);
                label.setOnClickListener(v -> app.select(page));
            }
            ImageButton close = icon(tab, R.drawable.close, "关闭 " + page.domain(), () -> app.closePage(page));
            label.setTag(close);
            stripLabels.put(page, label);
            close.setScaleType(ImageView.ScaleType.FIT_CENTER);
            close.setPadding(app.dp(10), app.dp(10), app.dp(10), app.dp(10));
            close.getLayoutParams().width = app.dp(36);
            close.setColorFilter(SOFT);
            strip.addView(tab, new LinearLayout.LayoutParams(app.dp(176), app.dp(36), 1));
        }
    }

    private void count() {
        FrameLayout holder = new FrameLayout(app);
        TextView number = app.text(String.valueOf(app.tabs.size()), 12, GLYPH);
        number.setGravity(Gravity.CENTER);
        number.setTypeface(Typeface.DEFAULT_BOLD);
        var square = app.rounded(0x00000000, 6);
        square.setStroke(Math.round(app.dp(18) / 10f), GLYPH);
        number.setBackground(square);
        holder.addView(number, new FrameLayout.LayoutParams(app.dp(21), app.dp(21), Gravity.CENTER));
        holder.setContentDescription("标签页");
        holder.setTooltipText("标签页 · 长按切回上个页面");
        holder.setOnClickListener(v -> overview());
        holder.setOnLongClickListener(v -> {
            if (app.tabs.previous() == null) overview();
            else app.select(app.tabs.previous());
            return true;
        });
        root.addView(holder, app.dp(44), app.dp(44));
    }

    private void toggle() {
        if (app.current().isHome) compactHome = !compactHome;
        else compactBrowser = !compactBrowser;
        prefs.edit().putBoolean("compactHome", compactHome)
                .putBoolean("compactBrowser", compactBrowser).apply();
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
        if (!wide || compact()) {
            add(menu, "刷新", page::reload);
            add(menu, "前进", () -> page.web.goForward()).setEnabled(page.web.canGoForward());
        }
        if (compact()) add(menu, "标签页", this::overview);
        add(menu, compact() ? "展开工具栏" : "收起工具栏", this::toggle);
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
