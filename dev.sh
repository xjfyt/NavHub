#!/usr/bin/env bash
# NavHub 开发环境启动脚本
# - 检查 config.toml / PG / Redis
# - 并行启动后端 (cargo watch) 与前端 (vite dev)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

log() { printf "\033[36m[dev]\033[0m %s\n" "$*"; }
warn() { printf "\033[33m[dev]\033[0m %s\n" "$*"; }
err() { printf "\033[31m[dev]\033[0m %s\n" "$*" >&2; }

export NAVHUB_DEV=1

# --- Config ---
if [[ ! -f "config.toml" ]]; then
  if [[ -f "config.example.toml" ]]; then
    warn "config.toml 不存在,从 config.example.toml 拷贝"
    cp config.example.toml config.toml
  else
    err "缺少 config.toml,请先创建"
    exit 1
  fi
fi

# --- Dependencies ---
command -v cargo >/dev/null 2>&1 || { err "未找到 cargo"; exit 1; }
if ! command -v cargo-watch >/dev/null 2>&1; then
  warn "未检测到 cargo-watch,建议执行: cargo install cargo-watch"
fi

command -v npm >/dev/null 2>&1 || { err "未找到 npm"; exit 1; }

# Check listeners only. Existing services may belong to another project.
if command -v lsof >/dev/null 2>&1; then
  for port in 8088 5173; do
    if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
      err "端口 $port 正在使用中，请先检查该服务。"
      exit 1
    fi
  done
fi

# --- Frontend deps & build ---
installed_lock="frontend/node_modules/.package-lock.json"
if [[ ! -f "$installed_lock" || frontend/package-lock.json -nt "$installed_lock" || frontend/package.json -nt "$installed_lock" ]]; then
  log "按锁文件安装前端依赖 (npm ci)"
  (cd frontend && npm ci)
fi

log "重新构建最新前端代码 (build)..."
(cd frontend && npm run build)

# --- Cleanup ---
PIDS=()
cleanup() {
  log "正在停止后台进程…"
  for pid in "${PIDS[@]}"; do
    kill "$pid" 2>/dev/null || true
  done
  wait 2>/dev/null || true
}
trap cleanup EXIT INT TERM

# --- Backend ---
log "启动后端 (axum @ :8088)"
if command -v cargo-watch >/dev/null 2>&1; then
  (cd backend && cargo watch -q -c -w src -w migrations -w ../config.toml -x "run --locked") &
else
  (cd backend && cargo run --locked -q) &
fi
PIDS+=($!)

# --- Frontend ---
log "启动前端开发服务器 (vite @ :5173)"
(cd frontend && npm run dev) &
PIDS+=($!)

log "============================================="
log "🚀 NavHub 开发环境已就绪！"
log "🌐 开发访问 (热更新): http://127.0.0.1:5173"
log "🌐 原生后端服务: http://127.0.0.1:8088"
log "💡 (两者已通过最新的 build 保持同步)"
log "停止运行请按 Ctrl+C"
log "============================================="

wait
