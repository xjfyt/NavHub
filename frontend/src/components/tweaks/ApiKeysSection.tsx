import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api, ApiError } from "../../api";
import type { ApiKeyInfo, Me } from "../../types";
import "./apiKeys.css";

function keyError(error: unknown, fallback: string) {
  if (!(error instanceof ApiError)) return fallback;
  if (error.status === 401 || error.code === "api_key_owner_changed")
    return "登录账号已变更或会话已过期，请刷新页面。";
  if (error.status === 403) return "当前账号没有操作权限，请刷新页面核对身份。";
  if (error.status === 409)
    return "最多保留 20 个有效密钥，请先撤销不再使用的密钥。";
  if (error.status === 400) return "请检查密钥名称、权限和有效期。";
  return fallback;
}

function formatTime(v: string) {
  return new Date(v).toLocaleString("zh-CN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function IssuedKey({ value, dismiss }: { value: string; dismiss: () => void }) {
  const origin = window.location.origin;
  const supportsCli =
    location.protocol === "https:" ||
    ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  async function copy(env: boolean) {
    try {
      await navigator.clipboard.writeText(
        env ? `NAVHUB_URL=${origin}\nNAVHUB_API_KEY=${value}\n` : value,
      );
      toast.success(env ? "已复制配置" : "已复制密钥");
    } catch {
      toast.error("剪贴板不可用，请选中密钥手动复制。");
    }
  }
  return (
    <section className="api-key-issued">
      <strong role="status">密钥已创建，仅在此处显示一次</strong>
      <code className="api-key-value" translate="no">
        {value}
      </code>
      <p>
        将 <code>NAVHUB_URL</code> 和 <code>NAVHUB_API_KEY</code> 保存到本机{" "}
        <code>~/.navhub.env</code>，文件权限设为 600。不要把密钥发到聊天或提交到
        Git。
        {!supportsCli && " 当前地址使用 HTTP，请为技能配置 HTTPS 站点地址。"}
      </p>
      <div className="api-key-actions">
        <button
          type="button"
          className="tw-action-btn"
          onClick={() => void copy(false)}
        >
          复制密钥
        </button>
        {supportsCli && (
          <button
            type="button"
            className="tw-action-btn primary"
            onClick={() => void copy(true)}
          >
            复制配置
          </button>
        )}
        <button type="button" className="tw-action-btn" onClick={dismiss}>
          我已保存
        </button>
      </div>
    </section>
  );
}

export function ApiKeysSection({ me }: { me: Me }) {
  const [keys, setKeys] = useState<ApiKeyInfo[]>();
  const [issued, setIssued] = useState<{ id: string; key: string }>();
  const [name, setName] = useState("");
  const [scope, setScope] = useState<ApiKeyInfo["scope"]>("read");
  const [days, setDays] = useState("90");
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [confirmId, ask] = useState<string>();
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);

  useEffect(() => {
    if (busy) return;
    let sequence = 0;
    const load = async () => {
      const current = ++sequence;
      try {
        const rows = await api.apiKeys(me.id);
        if (current !== sequence) return;
        if (!Array.isArray(rows)) throw new Error();
        setKeys(rows);
        setIssued((v) => (rows.some((r) => r.id === v?.id) ? v : undefined));
        setNow(Date.now());
        setError("");
      } catch (e) {
        if (current !== sequence) return;
        setKeys(undefined);
        if (e instanceof ApiError && (e.status === 401 || e.status === 403))
          setIssued(undefined);
        setError(keyError(e, "无法读取密钥列表，请检查连接和服务端版本。"));
      }
    };
    const clear = () => setIssued(undefined);
    void load();
    window.addEventListener("focus", load);
    window.addEventListener("pagehide", clear);
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      sequence++;
      window.removeEventListener("focus", load);
      window.removeEventListener("pagehide", clear);
      clearInterval(timer);
    };
  }, [me.id, revision, busy]);

  async function create() {
    if (!keys || busy || !name.trim()) return;
    setBusy(true);
    ask(undefined);
    try {
      const { key, ...metadata } = await api.createApiKey({
        ownerId: me.id,
        name: name.trim(),
        scope,
        expiresInDays: Number(days),
      });
      if (!key) throw new Error();
      // Keep the one-time value outside the list and the cached workspace.
      setIssued({ id: metadata.id, key });
      setKeys([metadata, ...keys]);
      setName("");
      setScope("read");
    } catch (e) {
      toast.error(
        keyError(e, "未能确认创建结果，请核对列表并撤销未保存的密钥。"),
      );
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    if (busy) return;
    setBusy(true);
    try {
      await api.revokeApiKey(me.id, id);
      setKeys((rows) => rows?.filter((r) => r.id !== id));
      setIssued((v) => (v?.id === id ? undefined : v));
      toast.success("密钥已撤销");
    } catch (e) {
      toast.error(keyError(e, "未能确认撤销结果，请重新核对列表。"));
    } finally {
      ask(undefined);
      setBusy(false);
    }
  }

  const active = keys?.filter((k) => Date.parse(k.expiresAt) > now).length ?? 0;
  return (
    <div className="tw-content api-keys">
      <section className="tw-section">
        <h2 className="tw-section-title">个人 API Key</h2>
        {issued ? (
          <IssuedKey value={issued.key} dismiss={() => setIssued(undefined)} />
        ) : (
          <>
            <p>
              让 Codex 等工具以你的身份访问 NavHub。完整密钥仅在创建时显示一次。
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void create();
              }}
            >
              <fieldset disabled={!keys || busy || active >= 20}>
                <label>
                  密钥名称
                  <input
                    type="text"
                    autoComplete="off"
                    maxLength={64}
                    placeholder="例如，工作电脑上的 Codex"
                    value={name}
                    required
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <label>
                  权限范围
                  <select
                    value={scope}
                    disabled={me.role === "guest"}
                    onChange={(e) =>
                      setScope(e.target.value === "write" ? "write" : "read")
                    }
                  >
                    <option value="read">只读</option>
                    {me.role !== "guest" && <option value="write">读写</option>}
                  </select>
                </label>
                <label>
                  有效期（天）
                  <input
                    type="number"
                    min={1}
                    max={365}
                    required
                    value={days}
                    onChange={(e) => setDays(e.target.value)}
                  />
                </label>
              </fieldset>
              <div className="api-key-actions">
                <p>
                  {active >= 20
                    ? "已有 20 个有效密钥，请先撤销不再使用的密钥。"
                    : scope === "read"
                      ? "只能查询当前账号可见的数据。"
                      : "允许修改或删除你有权管理的资源，请仅交给可信工具。"}
                </p>
                <button
                  className="tw-action-btn primary"
                  type="submit"
                  disabled={!keys || busy || !name.trim() || active >= 20}
                >
                  创建 API Key
                </button>
              </div>
            </form>
          </>
        )}
      </section>
      <section className="tw-section">
        <h2 className="tw-section-title">
          我的密钥{keys && `（${active}/20 有效）`}
        </h2>
        {error ? (
          <div className="api-key-actions">
            <p role="alert">{error}</p>
            <button
              type="button"
              className="tw-action-btn"
              onClick={() => refresh(revision + 1)}
            >
              重试
            </button>
          </div>
        ) : !keys ? (
          <p role="status">正在读取密钥…</p>
        ) : !keys.length ? (
          <p>尚未创建密钥。每台设备单独创建，方便按需撤销。</p>
        ) : (
          keys.map((k) => (
            <div className="tw-row api-key-row" key={k.id}>
              <div className="tw-row-label">
                <strong>{k.name}</strong>
                <span className="api-key-scope">
                  {k.scope === "write" ? "读写" : "只读"}
                </span>
                <p>
                  <code>{k.prefix}…</code> ·{" "}
                  {Date.parse(k.expiresAt) <= now ? "已过期" : "到期"}{" "}
                  {formatTime(k.expiresAt)}
                </p>
                <p>
                  创建于 {formatTime(k.createdAt)} ·{" "}
                  {k.lastUsedAt
                    ? `上次使用 ${formatTime(k.lastUsedAt)}`
                    : "尚未使用"}
                </p>
              </div>
              {confirmId === k.id ? (
                <div className="api-key-actions">
                  <p role="alert">
                    撤销后，使用此密钥的工具将立即失去访问权限。
                  </p>
                  <button
                    type="button"
                    className="tw-action-btn"
                    disabled={busy}
                    onClick={() => ask(undefined)}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="tw-action-btn api-key-danger"
                    disabled={busy}
                    onClick={() => void revoke(k.id)}
                  >
                    确认撤销
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="tw-action-btn api-key-danger"
                  disabled={busy}
                  onClick={() => ask(k.id)}
                >
                  撤销
                </button>
              )}
            </div>
          ))
        )}
        <p>
          密钥不能管理 API Key 或修改密码。角色、密码或绑定的 SSO
          身份变更后，原密钥会自动撤销。
        </p>
      </section>
    </div>
  );
}
