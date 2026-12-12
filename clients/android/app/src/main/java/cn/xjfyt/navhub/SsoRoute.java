package cn.xjfyt.navhub;

import java.net.URI;

/** Only the configured NavHub server can complete its own web login. */
final class SsoRoute {
    enum Step { CONTINUE, BLOCK, RETURN }
    private final URI home;
    private final boolean debug;
    private boolean callback;

    SsoRoute(String home, boolean debug) {
        this.home = URI.create(home);
        this.debug = debug;
    }

    static boolean isLogin(String home, URI target) {
        return !Links.demo(home) && Links.origin(URI.create(home)).equals(Links.origin(target))
                && "/auth/login".equals(target.getRawPath());
    }

    Step visit(URI next) {
        if (next == null || !Links.secure(next, debug)) return Step.BLOCK;
        if (!Links.origin(home).equals(Links.origin(next))) return Step.CONTINUE;
        String path = next.getRawPath();
        if ("/auth/callback".equals(path)) callback = true;
        else if (callback && (home.getRawPath().equals(path) || "/".equals(path))) return Step.RETURN;
        return Step.CONTINUE;
    }
}
