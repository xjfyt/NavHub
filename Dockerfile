# syntax=docker/dockerfile:1.7

# ── Stage 1: Frontend builder ───────────────────────────────────────────────
FROM --platform=$BUILDPLATFORM node:26.15.0-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY frontend .
RUN npm run build

# ── Stage 2: Backend builder ────────────────────────────────────────────────
FROM --platform=$BUILDPLATFORM rust:1.100.1-bookworm AS backend-builder
ARG BUILDARCH
ARG TARGETARCH

# Cross-compile in either direction for the two release platforms. Native
# builds (including Apple Silicon Docker Desktop) need no cross toolchain.
RUN set -eu; \
    if [ "$BUILDARCH" != "$TARGETARCH" ]; then \
        case "$TARGETARCH" in \
            arm64) arch=aarch64 ;; \
            amd64) arch=x86_64 ;; \
            *) echo "Unsupported cross target: $TARGETARCH" >&2; exit 1 ;; \
        esac; \
        apt-get -o Acquire::Retries=5 update; \
        apt-get -o Acquire::Retries=5 install -y --no-install-recommends \
            gcc-${arch}-linux-gnu g++-${arch}-linux-gnu libc6-dev-${TARGETARCH}-cross; \
        rustup target add ${arch}-unknown-linux-gnu; \
        echo "$arch" > /tmp/cross-arch; \
    fi

WORKDIR /app/backend
COPY backend ./
COPY frontend/src/constants/starterGroups.json /app/frontend/src/constants/starterGroups.json
# Use the pinned Rust image as-is. The local toolchain file also installs CI-only lints.
# A cached target can be newer than source files copied from a checkout, or
# than edits made during a previous build. Invalidate only the application.
RUN --mount=type=cache,id=cargo-registry-${TARGETARCH},target=/usr/local/cargo/registry \
    --mount=type=cache,id=cargo-target-${TARGETARCH},target=/app/backend/target \
    set -eu; \
    rm rust-toolchain.toml; \
    touch src/main.rs; \
    if [ "$BUILDARCH" != "$TARGETARCH" ]; then \
        arch=$(cat /tmp/cross-arch); \
        target=${arch}-unknown-linux-gnu; \
        export "CARGO_TARGET_$(echo "$arch" | tr a-z A-Z)_UNKNOWN_LINUX_GNU_LINKER=${arch}-linux-gnu-gcc"; \
        export "CC_${arch}_unknown_linux_gnu=${arch}-linux-gnu-gcc"; \
        export "CXX_${arch}_unknown_linux_gnu=${arch}-linux-gnu-g++"; \
        cargo build --locked --release --target "$target"; \
        cp "target/$target/release/navhub" /tmp/navhub; \
    else \
        cargo build --locked --release; \
        cp target/release/navhub /tmp/navhub; \
    fi

# ── Final image ─────────────────────────────────────────────────────────────
# Stay on debian slim rather than distroless so `wget` is available for
# HEALTHCHECK without bundling a static curl. Bookworm (not bullseye):
# deb.debian.org/security.debian.org for bullseye frequently 502 in CI/dev
# builders. Run as a non-root UID so a container escape doesn't immediately
# get root on the host.
# OPS-6:如需摘要固定 `debian:bookworm-slim@sha256:<digest>`(运行期镜像最值得固定)。
FROM debian:bookworm-slim
# Avoid a hard dependency on deb.debian.org (this builder often 502s the
# bookworm/bullseye InRelease). Rewrite only the main debian URI, keep
# security.debian.org, and retry apt-get update.
RUN set -eux; \
    printf 'Acquire::Retries "5";\nAcquire::http::Timeout "30";\n' > /etc/apt/apt.conf.d/80-retries; \
    if [ -f /etc/apt/sources.list.d/debian.sources ]; then \
      sed -i 's|^URIs: https\?://deb.debian.org/debian$|URIs: http://ftp.debian.org/debian|' /etc/apt/sources.list.d/debian.sources; \
    fi; \
    ok=0; i=1; \
    while [ "$i" -le 6 ]; do \
      if apt-get update; then ok=1; break; fi; \
      i=$((i+1)); sleep $((i)); \
    done; \
    test "$ok" = 1; \
    apt-get install -y --no-install-recommends ca-certificates wget; \
    rm -rf /var/lib/apt/lists/*; \
    useradd --system --uid 10001 --shell /usr/sbin/nologin navhub
WORKDIR /app
COPY --from=backend-builder /tmp/navhub ./navhub
COPY --from=frontend-builder /app/frontend/dist ./frontend/dist
COPY config.example.toml ./config.toml
RUN chown -R navhub:navhub /app
USER navhub
EXPOSE 8088
ENV NAVHUB_CONFIG="/app/config.toml"
# Probe the actual process, bypassing HTTP proxies and host-gateway aliases.
# For a custom container port set NAVHUB__SERVER__PORT at runtime.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD wget -q --no-proxy --tries=1 --timeout=4 --spider "http://127.0.0.1:${NAVHUB__SERVER__PORT:-8088}/api/readyz" || exit 1
CMD ["./navhub"]
