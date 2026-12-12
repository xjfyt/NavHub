import { LibraryForm } from "../AssetLibraryUI";
import type { SourceFormState } from "./types";
import { SCRAPER_CONFIGS } from "./constants";

interface SourceFormProps {
  form: SourceFormState;
  setForm: React.Dispatch<React.SetStateAction<SourceFormState>>;
  submitting: boolean;
  editingId: string | null;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
}

export const SourceForm = ({
  form,
  setForm,
  submitting,
  editingId,
  onSubmit,
  onCancel,
}: SourceFormProps) => {
  const cfg = SCRAPER_CONFIGS[form.scraperType];
  return (
    <LibraryForm
      kind="图标"
      form={form}
      editingId={editingId}
      submitting={submitting}
      onCancel={onCancel}
      onSubmit={onSubmit}
      change={(patch) => setForm((f) => ({ ...f, ...patch }))}
    >
      <label>
        图标来源
        <select
          id="icon-asset-scraperType"
          value={form.scraperType}
          onChange={(e) => {
            const type = e.target.value;
            const next = SCRAPER_CONFIGS[type];

            setForm((f) => ({
              ...f,
              scraperType: type,
              siteUrl: next.defaultUrl,
              name: !f.name || f.name === cfg?.label ? next.label : f.name,
              fetchBatchSize: next.defaultBatch,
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
      <label className="al-wide">
        图标集地址
        <textarea
          required
          id="icon-asset-siteUrl"
          value={form.siteUrl}
          onChange={(e) => setForm((f) => ({ ...f, siteUrl: e.target.value }))}
          placeholder={cfg?.defaultUrl}
        />
        <small>
          每行填写一个图标集地址。当前格式为 {form.sourceType.toUpperCase()}。
        </small>
      </label>
    </LibraryForm>
  );
};
