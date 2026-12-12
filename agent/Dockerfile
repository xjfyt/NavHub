# syntax=docker/dockerfile:1.7
FROM rust:1.100.1-bookworm AS build
WORKDIR /app/agent
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN --mount=type=cache,id=cargo-registry-agent,target=/usr/local/cargo/registry \
    --mount=type=cache,id=cargo-target-agent,target=/app/agent/target \
    touch src/*.rs && cargo build --release --locked && cp target/release/navhub-agent /tmp/navhub-agent

# Run Linux-specific checks with docker build --target test ./agent.
FROM build AS test
RUN --mount=type=cache,id=cargo-registry-agent,target=/usr/local/cargo/registry \
    --mount=type=cache,id=cargo-target-agent,target=/app/agent/target \
    cargo test --release --locked

FROM debian:bookworm-slim
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=build /tmp/navhub-agent /usr/local/bin/navhub-agent
USER 10001:10001
ENTRYPOINT ["navhub-agent"]
CMD ["run"]
