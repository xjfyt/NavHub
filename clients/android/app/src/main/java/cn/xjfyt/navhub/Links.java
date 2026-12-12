package cn.xjfyt.navhub;

import java.net.URI;
import java.util.Locale;

final class Links {
    static final String DEMO = "https://xjfyt.github.io/NavHub/";
    private Links() {}

    static URI web(String raw) {
        if (raw == null || raw.contains("\\")) return null;
        try {
            URI u = URI.create(raw);
            if (!("https".equalsIgnoreCase(u.getScheme()) || "http".equalsIgnoreCase(u.getScheme()))
                    || u.getHost() == null || u.getRawUserInfo() != null || u.getPort() > 65535
                    || u.getPort() == 0 || u.getRawAuthority().endsWith(":")) return null;
            return u;
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    static boolean secure(URI u, boolean debug) {
        String host = u.getHost();
        return "https".equalsIgnoreCase(u.getScheme()) || (debug && (
                "localhost".equalsIgnoreCase(host) || "127.0.0.1".equals(host) || "[::1]".equals(host)));
    }

    static String origin(URI u) {
        String scheme = u.getScheme().toLowerCase(Locale.ROOT);
        int port = u.getPort();
        String suffix = port < 0 || port == (scheme.equals("https") ? 443 : 80) ? "" : ":" + port;
        return scheme + "://" + u.getHost().toLowerCase(Locale.ROOT) + suffix;
    }

    static String home(String raw, boolean debug) {
        URI u = web(raw == null ? "" : raw.trim());
        if (u == null || !secure(u, debug) || u.getRawQuery() != null || u.getRawFragment() != null)
            return null;
        String path = u.normalize().getRawPath();
        String url = origin(u) + (path.isEmpty() ? "/" : path);
        return url.length() > 2048 ? null : url;
    }

    static boolean demo(String home) {
        return DEMO.equals(home) || DEMO.equals(home + "/");
    }

    static boolean belongs(String home, URI target) {
        URI base = URI.create(home);
        if (!origin(base).equals(origin(target))) return false;
        String path = target.normalize().getRawPath();
        if (!demo(home) && path.startsWith("/auth/")) return true;
        String basePath = base.getRawPath();
        String prefix = basePath.endsWith("/") ? basePath : basePath + "/";
        return path.equals(basePath) || path.startsWith(prefix);
    }
}
