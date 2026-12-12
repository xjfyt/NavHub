package cn.xjfyt.navhub;

/** The current web app consumes this before rendering. Older builds expose the guest button. */
final class LoginHint {
    static final String FRAGMENT = "#navhub-login";
    private LoginHint() {}

    static boolean eligible(String home, String current) {
        return !Links.demo(home) && (home + FRAGMENT).equals(current);
    }

    // A guest can dismiss the modal. Remove the hint before the one possible click.
    static final String FALLBACK = """
        (() => {
          if (location.hash !== '#navhub-login') return;
          const here = location.href;
          const observer = new MutationObserver(check);
          function check() {
            if (location.href !== here) { observer.disconnect(); return; }
            const button = document.querySelector('.avatar-btn');
            const login = document.querySelector('.nh-login-card');
            if (!button && !login) return;
            observer.disconnect();
            // Older versions briefly show a cached guest workspace, then reset
            // its dialog state when the session check finishes.
            setTimeout(() => {
              if (location.href !== here) return;
              history.replaceState(history.state, '', location.pathname + location.search);
              if (!login && !document.querySelector('.nh-login-card'))
                document.querySelector('.avatar-btn[title="点击登录"]')?.click();
            }, 650);
          }
          observer.observe(document.documentElement, { childList: true, subtree: true });
          setTimeout(() => observer.disconnect(), 10000);
          check();
        })();
        """;
}
