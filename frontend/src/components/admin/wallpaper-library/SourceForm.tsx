import { LibraryForm } from "../AssetLibraryUI";
import type { SourceFormState } from "./types";
import { SCRAPER_CONFIGS, SOURCE_TYPES } from "./constants";

interface SourceFormProps {
  form: SourceFormState;
  setForm: React.Dispatch<React.SetStateAction<SourceFormState>>;
  showApiKey: boolean;
  setShowApiKey: React.Dispatch<React.SetStateAction<boolean>>;
  submitting: boolean;
  editingId: string | null;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
}

export const SourceForm = ({
  form,
  setForm,
  showApiKey,
  setShowApiKey,
  submitting,
  editingId,
  onSubmit,
  onCancel,
}: SourceFormProps) => {
  const cfg = SCRAPER_CONFIGS[form.scraperType];
  return (
    <LibraryForm
      kind="壁纸"
      form={form}
      editingId={editingId}
      submitting={submitting}
      onCancel={onCancel}
      onSubmit={onSubmit}
      change={(patch) => setForm((f) => ({ ...f, ...patch }))}
      maxBatch={cfg?.maxBatch ?? 50}
    >
      <label>
        壁纸来源
        <select
          id="wallpaper-scraperType"
          value={form.scraperType}
          onChange={(e) => {
            const type = e.target.value;
            const next = SCRAPER_CONFIGS[type];
            setShowApiKey(false);
            setForm((f) => ({
              ...f,
              scraperType: type,
              siteUrl: next.defaultUrl,
              name: !f.name || f.name === cfg?.label ? next.label : f.name,
              fetchBatchSize: next.defaultBatch,
              apiKey: "",
              sourceType:
                type === "manual"
                  ? "both"
                  : type === "wikimedia" || type === "desktophut"
                    ? "video"
                    : "image",
            }));
          }}
        >
          {!cfg && <option value={form.scraperType}>{form.scraperType}</option>}
          {Object.entries(SCRAPER_CONFIGS).map(([id, c]) => (
            <option key={id} value={id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>

      {form.scraperType !== "manual" && (
        <label className="al-wide">
          API 地址
          <input
            type="url"
            required
            placeholder="https://…"
            id="wallpaper-siteUrl"
            value={form.siteUrl}
            onChange={(e) =>
              setForm((f) => ({ ...f, siteUrl: e.target.value }))
            }
          />
        </label>
      )}
      {cfg?.keyParam && (
        <div className="al-note">
          <label htmlFor="wallpaper-api-key">
            API Key{cfg.keyRequired ? "（必填）" : "（可选）"}
          </label>
          <div className="al-secret">
            <input
              id="wallpaper-api-key"
              type={showApiKey ? "text" : "password"}
              autoComplete="off"
              required={cfg.keyRequired}
              value={form.apiKey}
              onChange={(e) =>
                setForm((f) => ({ ...f, apiKey: e.target.value }))
              }
            />
            <button
              type="button"
              className="pill-btn"
              onClick={() => setShowApiKey((v) => !v)}
            >
              {showApiKey ? "隐藏" : "显示"}
            </button>
          </div>
          <small>{cfg.keyHint}</small>
        </div>
      )}
      <label>
        媒体类型
        <select
          id="wallpaper-sourceType"
          value={form.sourceType}
          onChange={(e) =>
            setForm((f) => ({ ...f, sourceType: e.target.value }))
          }
        >
          {SOURCE_TYPES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      {cfg?.batchHint && <small className="al-note">{cfg.batchHint}</small>}
    </LibraryForm>
  );
};
