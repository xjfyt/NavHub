import { Modal } from "../Modal";
import {
  setWallpaperPlayback,
  useAllowsMotion,
  useWallpaperPlayback,
} from "../../hooks/useWallpaperPlayback";
import { Icon } from "../Icon";
import {
  Row,
  Toggle,
  Dropdown,
  Chevron,
  WallpaperPreview,
} from "../TweaksPanelParts";
import {
  BUILTIN_MOTION_PRESETS,
  BUNDLED_SOURCE,
  buildWallpaperTweaks,
  composeShuffleInterval,
  decomposeShuffleInterval,
  formatShuffleInterval,
  normalizeShuffleInterval,
  type ShuffleIntervalUnit,
} from "../../constants/wallpapers";
import type {
  RemoteWallpaperItem,
  PublicWallpaperSource,
  Tweaks,
} from "../../types";
import { modeOpts } from "./constants";
import type { TweaksValues, SetTweak } from "./shared";
import {
  WallpaperGridPreview,
  WallpaperDetailPreview,
} from "./WallpaperPreviews";

const demo = import.meta.env.MODE === "demo";
const bundledWallpapers: RemoteWallpaperItem[] = BUILTIN_MOTION_PRESETS.map(
  (item) => ({
    id: item.id,
    url: item.assetUrl,
    sourceId: BUNDLED_SOURCE,
    title: item.name,
    thumbnailUrl: item.thumbUrl,
    mediaType: item.mediaType,
    author: item.author ?? null,
    sourceName: item.provider,
    pageUrl: item.sourceUrl,
  }),
);

export const WallpaperSection = ({
  sub,
  setSub,
  s,
  set,
  updateTweaks,
  remoteWallpapers,
  remoteWallpaperTotal,
  remoteWallpapersLoading,
  wallpaperSearch,
  setWallpaperSearch,
  wallpaperMediaFilter,
  setWallpaperMediaFilter,
  wallpaperSourceFilter,
  setWallpaperSourceFilter,
  wallpaperSources,
  wallpaperPage,
  setWallpaperPage,
  detailWallpaper,
  setDetailWallpaper,
  onOpenWallpaperLibrary,
  isAdmin,
}: {
  sub: string | null;
  setSub: (v: string | null) => void;
  s: TweaksValues;
  set: SetTweak;
  updateTweaks: (t: Partial<Tweaks>) => void;
  remoteWallpapers: RemoteWallpaperItem[];
  remoteWallpaperTotal: number;
  remoteWallpapersLoading: boolean;
  wallpaperSearch: string;
  setWallpaperSearch: React.Dispatch<React.SetStateAction<string>>;
  wallpaperMediaFilter: "" | "image" | "video";
  setWallpaperMediaFilter: React.Dispatch<
    React.SetStateAction<"" | "image" | "video">
  >;
  wallpaperSourceFilter: string;
  setWallpaperSourceFilter: React.Dispatch<React.SetStateAction<string>>;
  wallpaperSources: PublicWallpaperSource[];
  wallpaperPage: number;
  setWallpaperPage: React.Dispatch<React.SetStateAction<number>>;
  detailWallpaper: RemoteWallpaperItem | null;
  setDetailWallpaper: React.Dispatch<
    React.SetStateAction<RemoteWallpaperItem | null>
  >;
  onOpenWallpaperLibrary?: () => void;
  isAdmin?: boolean;
}) => {
  const playback = useWallpaperPlayback();
  const allowMotion = useAllowsMotion();
  const applyWallpaper = (w: RemoteWallpaperItem) => {
    const preset = BUILTIN_MOTION_PRESETS.find((p) => p.id === w.id);
    if (preset) {
      updateTweaks({
        ...buildWallpaperTweaks(preset),
        wallpaperShuffle: false,
      });
      return;
    }
    updateTweaks({
      backgroundMode: "wallpaper",
      wallpaperShuffle: false,
      wallpaperId: `remote-${w.id}`,
      wallpaperName: w.title ?? "在线壁纸",
      wallpaperUrl: w.url,
      wallpaperThumb: w.thumbnailUrl ?? w.url,
      wallpaperProvider: "远程壁纸库",
      wallpaperProviderUrl: w.pageUrl ?? "",
      wallpaperSourceUrl: w.pageUrl ?? w.url,
      wallpaperLicense: "",
      wallpaperAuthor: w.author ?? undefined,
      wallpaperMediaType: w.mediaType,
      wallpaperPosterUrl: w.thumbnailUrl ?? undefined,
    });
  };

  const enableShuffle = () => {
    updateTweaks({
      wallpaperShuffle: true,
      backgroundMode: undefined,
      wallpaperShuffleInterval: normalizeShuffleInterval(
        s.wallpaperShuffleInterval,
      ),
    });
  };

  const restoreGradient = () => {
    updateTweaks({ backgroundMode: "theme", wallpaperShuffle: false });
  };

  if (sub === "shuffleInterval") {
    const currentSec = normalizeShuffleInterval(s.wallpaperShuffleInterval);
    const { value: curValue, unit: curUnit } =
      decomposeShuffleInterval(currentSec);
    const unitOptions: {
      id: ShuffleIntervalUnit;
      name: string;
      max: number;
    }[] = [
      { id: "s", name: "秒", max: 3600 },
      { id: "m", name: "分钟", max: 1440 },
      { id: "h", name: "小时", max: 720 },
      { id: "d", name: "天", max: 30 },
    ];
    return (
      <div className="tw-content">
        <div className="tw-section">
          <div className="tw-section-title">随机轮换间隔</div>
          <div className="tw-section-card">
            <div className="tw-row">
              <div className="tw-row-label">切换间隔</div>
              <div
                className="tw-row-ctrl"
                style={{ display: "flex", gap: 8, alignItems: "center" }}
              >
                <input
                  type="number"
                  aria-label="切换间隔数值"
                  title="切换间隔数值"
                  placeholder="1"
                  min={1}
                  max={unitOptions.find((u) => u.id === curUnit)?.max ?? 999}
                  value={curValue}
                  onChange={(e) => {
                    const v = Math.max(1, Number(e.target.value) || 1);
                    set(
                      "wallpaperShuffleInterval",
                      composeShuffleInterval(v, curUnit),
                    );
                  }}
                  style={{
                    width: 80,
                    padding: "4px 8px",
                    textAlign: "right",
                    background: "var(--admin-bg, transparent)",
                    border:
                      "1px solid var(--admin-border-str, rgba(255,255,255,0.1))",
                    borderRadius: 6,
                    color: "var(--text)",
                    fontSize: 13,
                  }}
                />
                <Dropdown
                  value={curUnit}
                  options={unitOptions.map((u) => ({
                    id: u.id,
                    name: u.name,
                  }))}
                  onChange={(v) =>
                    set(
                      "wallpaperShuffleInterval",
                      composeShuffleInterval(
                        curValue,
                        v as ShuffleIntervalUnit,
                      ),
                    )
                  }
                />
              </div>
            </div>
          </div>
          <div className="tw-custom-hint">
            当前：每 {formatShuffleInterval(currentSec)}
            从壁纸库中随机切换；最短 2 秒，最长 30 天。
          </div>
          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              marginTop: 12,
            }}
          >
            <button
              className="tw-action-btn primary"
              onClick={() => setSub(null)}
            >
              完成
            </button>
          </div>
        </div>
      </div>
    );
  }
  const wallpaperUrl = s.wallpaperUrl as string | undefined;
  const wallpaperMediaType =
    (s.wallpaperMediaType as "image" | "video" | undefined) ?? "image";
  const wallpaperPosterUrl = s.wallpaperPosterUrl as string | undefined;
  const shuffleOn =
    s.wallpaperShuffle !== false && s.backgroundMode !== "theme";
  const shuffleInterval = normalizeShuffleInterval(s.wallpaperShuffleInterval);
  const poolEmpty =
    shuffleOn &&
    !demo &&
    s.wallpaperShuffleSource !== BUNDLED_SOURCE &&
    !wallpaperSearch &&
    !wallpaperSourceFilter &&
    !wallpaperMediaFilter &&
    !remoteWallpapersLoading &&
    remoteWallpaperTotal === 0;
  const wallpaperActive =
    s.backgroundMode === "wallpaper" && !!wallpaperUrl && !shuffleOn;
  const activePreviewUrl = wallpaperActive
    ? wallpaperMediaType === "video"
      ? wallpaperPosterUrl === wallpaperUrl
        ? undefined
        : wallpaperPosterUrl
      : wallpaperUrl
    : undefined;

  return (
    <div className="tw-content">
      <div className="tw-section">
        <div className="tw-section-title">界面风格</div>
        <div className="tw-section-card">
          <Row label="明暗模式">
            <Dropdown
              value={(s.mode as string) || "auto"}
              options={modeOpts}
              onChange={(v) => set("mode", v)}
            />
          </Row>
          <Row label="本机动态壁纸播放">
            <Dropdown
              value={playback}
              onChange={setWallpaperPlayback}
              options={[
                { id: "auto", name: "跟随系统" },
                { id: "play", name: "自动播放" },
                { id: "pause", name: "暂停播放" },
              ]}
            />
          </Row>
          <Row label="毛玻璃强度">
            <input
              type="range"
              aria-label="毛玻璃强度"
              className="tw-inline-range"
              min={0}
              max={40}
              step={2}
              value={s.glass ?? 2}
              onChange={(e) => set("glass", +e.target.value)}
            />
          </Row>
        </div>
      </div>

      <div className="tw-section">
        <div className="tw-section-title">当前背景</div>
        <div className="tw-wallpaper-hero">
          <WallpaperPreview
            mediaType="image"
            url={activePreviewUrl}
            className="tw-wallpaper-preview active"
            emptyText={
              shuffleOn
                ? `随机壁纸 · 每 ${formatShuffleInterval(shuffleInterval)}切换`
                : wallpaperActive
                  ? "动态壁纸"
                  : "当前未设置壁纸"
            }
          />
          <div className="tw-wallpaper-summary">
            <div className="tw-wallpaper-head">
              <div>
                <div className="tw-wallpaper-name">
                  {poolEmpty
                    ? "壁纸库为空"
                    : shuffleOn
                      ? "随机壁纸轮换中"
                      : wallpaperActive
                        ? (s.wallpaperName as string) || "壁纸"
                        : `默认背景`}
                </div>
                <div className="tw-wallpaper-meta">
                  {poolEmpty
                    ? "库里还没有壁纸，开启轮换也不会切换。"
                    : shuffleOn
                      ? `每 ${formatShuffleInterval(shuffleInterval)}从壁纸库随机切换，选中具体壁纸后自动关闭。`
                      : wallpaperActive
                        ? [
                            wallpaperMediaType === "video"
                              ? "动态壁纸"
                              : "静态壁纸",
                            s.wallpaperProvider as string,
                            s.wallpaperAuthor as string,
                          ]
                            .filter(Boolean)
                            .join(" · ")
                        : "当前为默认背景，可在下方壁纸库中挑选喜欢的壁纸。"}
                </div>
              </div>
              <span className="tw-wallpaper-state on">
                {poolEmpty
                  ? "未轮换"
                  : shuffleOn
                    ? "轮换中"
                    : wallpaperActive
                      ? wallpaperMediaType === "video" && !allowMotion
                        ? "已暂停"
                        : "已应用"
                      : "默认"}
              </span>
            </div>
            <div className="tw-wallpaper-actions">
              {poolEmpty && isAdmin && onOpenWallpaperLibrary ? (
                <button
                  className="tw-action-btn primary"
                  onClick={onOpenWallpaperLibrary}
                >
                  打开壁纸库
                </button>
              ) : null}
              <button className="tw-action-btn primary" onClick={enableShuffle}>
                {shuffleOn ? "已开启随机" : "随机壁纸"}
              </button>
              <button className="tw-action-btn" onClick={restoreGradient}>
                清除壁纸
              </button>
              {wallpaperActive && (s.wallpaperSourceUrl as string) ? (
                <a
                  className="tw-action-btn link"
                  href={s.wallpaperSourceUrl as string}
                  target="_blank"
                  rel="noreferrer"
                >
                  查看来源
                </a>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      <div className="tw-section">
        <div className="tw-section-title">内置动态壁纸</div>
        <div className="tw-wallpaper-grid">
          {bundledWallpapers.map((item) => {
            const current = wallpaperActive && item.id === s.wallpaperId;
            return (
              <button
                key={item.id}
                type="button"
                className={"tw-wallpaper-card" + (current ? " active" : "")}
                onClick={() => setDetailWallpaper(item)}
              >
                <WallpaperGridPreview wallpaper={item} />
                <div className="tw-wallpaper-card-body">
                  <div className="tw-wallpaper-card-top">
                    <span className="tw-wallpaper-card-name">{item.title}</span>
                    <span className="tw-wallpaper-kind">
                      {current ? "当前" : item.sourceName}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="tw-section">
        <div className="tw-section-title">随机壁纸</div>
        <div className="tw-section-card">
          <Row label="自动轮换">
            <Toggle
              on={shuffleOn}
              onChange={(v) => {
                if (v) {
                  updateTweaks({
                    wallpaperShuffle: true,
                    backgroundMode: undefined,
                    wallpaperShuffleInterval: shuffleInterval,
                  });
                } else {
                  set("wallpaperShuffle", false);
                }
              }}
            />
          </Row>
          <Row label="切换间隔" onClick={() => setSub("shuffleInterval")}>
            <Chevron value={formatShuffleInterval(shuffleInterval)} />
          </Row>
          <Row label="壁纸类型">
            <Dropdown
              value={(s.wallpaperShuffleMediaType as string) || ""}
              options={[
                { id: "", name: "混合随机" },
                { id: "image", name: "仅静态壁纸" },
                { id: "video", name: "仅动态壁纸" },
              ]}
              onChange={(v) => set("wallpaperShuffleMediaType", v)}
            />
          </Row>
          {!demo && (
            <Row label="壁纸来源">
              <Dropdown
                value={(s.wallpaperShuffleSource as string) || ""}
                options={[
                  { id: "", name: "全部在线来源" },
                  { id: BUNDLED_SOURCE, name: "内置动态壁纸" },
                  ...wallpaperSources.map((src) => ({
                    id: src.id,
                    name: src.name,
                  })),
                ]}
                onChange={(v) => set("wallpaperShuffleSource", v)}
              />
            </Row>
          )}
        </div>
      </div>

      {!demo && (
        <div className="tw-section">
          <div className="tw-section-title">壁纸库</div>

          {/* Search + filter bar */}
          <div className="tw-wallpaper-toolbar">
            <div className="tw-wallpaper-search">
              <Icon name="search" size={13} />
              <input
                type="search"
                aria-label="搜索壁纸"
                placeholder="搜索壁纸..."
                value={wallpaperSearch}
                onChange={(e) => {
                  setWallpaperSearch(e.target.value);
                  setWallpaperPage(0);
                }}
              />
            </div>
            <div className="tw-wallpaper-filter">
              {(["", "image", "video"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={
                    "tw-filter-btn" +
                    (wallpaperMediaFilter === f ? " active" : "")
                  }
                  onClick={() => {
                    setWallpaperMediaFilter(f);
                    setWallpaperPage(0);
                  }}
                >
                  {f === "" ? "全部" : f === "image" ? "静态" : "动态"}
                </button>
              ))}
            </div>
          </div>

          {wallpaperSources.length > 0 && (
            <div className="tw-wallpaper-sources">
              <button
                type="button"
                className={
                  "tw-filter-btn" +
                  (wallpaperSourceFilter === "" ? " active" : "")
                }
                onClick={() => {
                  setWallpaperSourceFilter("");
                  setWallpaperPage(0);
                }}
              >
                全部来源
              </button>
              {wallpaperSources.map((src) => (
                <button
                  key={src.id}
                  type="button"
                  className={
                    "tw-filter-btn" +
                    (wallpaperSourceFilter === src.id ? " active" : "")
                  }
                  onClick={() => {
                    setWallpaperSourceFilter(src.id);
                    setWallpaperPage(0);
                  }}
                  title={`${src.name} · ${src.totalCount} 张`}
                >
                  {src.name}
                  <span className="tw-filter-badge">{src.totalCount}</span>
                </button>
              ))}
            </div>
          )}

          {/* Grid */}
          {remoteWallpapersLoading ? (
            <div className="tw-wallpaper-loading">加载中...</div>
          ) : remoteWallpapers.length === 0 ? (
            <div className="tw-wallpaper-loading">
              {wallpaperSearch
                ? `未找到「${wallpaperSearch}」相关壁纸`
                : wallpaperSourceFilter
                  ? "该来源暂无符合条件的壁纸"
                  : "暂无壁纸，管理员可在后台壁纸库中添加来源"}
            </div>
          ) : (
            <div className="tw-wallpaper-grid">
              {remoteWallpapers.map((w) => {
                const isActive =
                  wallpaperActive &&
                  (s.wallpaperId as string | undefined) === `remote-${w.id}`;
                return (
                  <button
                    key={w.id}
                    type="button"
                    className={
                      "tw-wallpaper-card" + (isActive ? " active" : "")
                    }
                    onClick={() => setDetailWallpaper(w)}
                    title={w.title ?? "壁纸"}
                  >
                    <WallpaperGridPreview wallpaper={w} />
                    <div className="tw-wallpaper-card-body">
                      <div className="tw-wallpaper-card-top">
                        <div className="tw-wallpaper-card-name tw-wallpaper-name-truncate">
                          {w.title ?? "壁纸"}
                        </div>
                        <div className="tw-wallpaper-badges">
                          {w.mediaType === "video" && (
                            <span className="tw-wallpaper-kind">动态</span>
                          )}
                          {isActive && (
                            <span className="tw-wallpaper-tag">当前</span>
                          )}
                        </div>
                      </div>
                      {w.author && (
                        <div className="tw-wallpaper-card-meta tw-wallpaper-name-truncate">
                          {w.author}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Pagination */}
          {remoteWallpaperTotal > 0 &&
            (() => {
              const totalPages = Math.max(
                1,
                Math.ceil(remoteWallpaperTotal / 24),
              );
              return (
                <div className="tw-wallpaper-pager">
                  <button
                    type="button"
                    className="tw-action-btn"
                    disabled={wallpaperPage === 0}
                    onClick={() => setWallpaperPage((p) => Math.max(0, p - 1))}
                  >
                    上一页
                  </button>
                  <span className="tw-pager-label">
                    第 {wallpaperPage + 1} / {totalPages} 页 · 共{" "}
                    {remoteWallpaperTotal} 张
                  </span>
                  <button
                    type="button"
                    className="tw-action-btn"
                    disabled={wallpaperPage + 1 >= totalPages}
                    onClick={() => setWallpaperPage((p) => p + 1)}
                  >
                    下一页
                  </button>
                </div>
              );
            })()}
        </div>
      )}

      {detailWallpaper && (
        <Modal
          overlayClassName="tw-wallpaper-detail-mask"
          className="tw-wallpaper-detail"
          title={detailWallpaper.title ?? "壁纸详情"}
          onClose={() => setDetailWallpaper(null)}
        >
          <WallpaperDetailPreview wallpaper={detailWallpaper} />
          <div className="tw-wallpaper-detail-body">
            <div className="tw-wallpaper-detail-name">
              {detailWallpaper.title ?? "未命名壁纸"}
            </div>
            <div className="tw-wallpaper-detail-meta">
              {[
                detailWallpaper.mediaType === "video" ? "动态壁纸" : "静态壁纸",
                detailWallpaper.sourceName,
                detailWallpaper.author,
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>
            {detailWallpaper.fetchedAt && (
              <div className="tw-wallpaper-detail-meta">
                抓取时间：
                {new Date(detailWallpaper.fetchedAt).toLocaleString("zh-CN")}
              </div>
            )}
            {detailWallpaper.pageUrl && (
              <div className="tw-wallpaper-detail-meta">
                <a
                  href={detailWallpaper.pageUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  查看来源页面
                </a>
              </div>
            )}
            <div className="tw-wallpaper-detail-actions">
              <button
                type="button"
                className="tw-action-btn"
                onClick={() => setDetailWallpaper(null)}
              >
                关闭
              </button>
              <button
                type="button"
                className="tw-action-btn primary"
                onClick={() => {
                  applyWallpaper(detailWallpaper);
                  setDetailWallpaper(null);
                }}
              >
                应用此壁纸
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
