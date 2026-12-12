import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  GroupView,
  IconFontSize,
  IconImageRadius,
  IconImageStyle,
  IconSize,
  IconTextAlign,
  IconView,
} from "../types";
import { Icon } from "./Icon";
import { Modal, ModalClose } from "./Modal";
import { api } from "../api";
import { toast } from "sonner";
import { friendlyUiError } from "../widgets/widgetErrors";
import {
  buildBuiltinIconUrl,
  inferNameFromUrl,
  normalizeSiteUrl,
  parseBuiltinIconUrl,
} from "../utils/iconSources";
import { useSiteIcons } from "../hooks/useSiteIcons";
import { stripExt, toBuiltinIconName } from "./add-icon-modal/helpers";
import { PreviewPanel } from "./add-icon-modal/PreviewPanel";
import { SourceSelector } from "./add-icon-modal/SourceSelector";
import { UrlSourcePanel } from "./add-icon-modal/UrlSourcePanel";
import { UploadSourcePanel } from "./add-icon-modal/UploadSourcePanel";
import { BuiltinSourcePanel } from "./add-icon-modal/BuiltinSourcePanel";
import { LibrarySourcePanel } from "./add-icon-modal/LibrarySourcePanel";
import { AppearancePicker } from "./add-icon-modal/AppearancePicker";
import type {
  AddIconPayload,
  BuiltinIconName,
  IconSourceMode,
} from "./add-icon-modal/types";

export type { AddIconPayload } from "./add-icon-modal/types";

export function AddIconModal({
  groups,
  defaultGroupId,
  onClose,
  onSave,
  initialIcon,
  draftUrl,
  folderItem = false,
}: {
  groups: GroupView[];
  defaultGroupId: string;
  onClose: () => void;
  onSave: (body: AddIconPayload) => void | Promise<void>;
  initialIcon?: IconView;
  draftUrl?: string;
  folderItem?: boolean;
}) {
  const editableGroups = useMemo(
    () => groups.filter((g) => !g.readOnly),
    [groups],
  );
  const initialGroup =
    initialIcon?.groupId ||
    editableGroups.find((g) => g.id === defaultGroupId)?.id ||
    editableGroups[0]?.id ||
    defaultGroupId;

  const initSourceMode = (): IconSourceMode => {
    if (draftUrl) return "builtin";
    if (!initialIcon) return "url";
    if (initialIcon.letter) return "letter";
    if (parseBuiltinIconUrl(initialIcon.imageUrl)) return "builtin";
    if (
      normalizeSiteUrl(initialIcon.url || "") &&
      (initialIcon.imageUrl?.startsWith("/brands/") ||
        initialIcon.imageUrl?.startsWith("/api/favicon?"))
    )
      return "url";
    if (initialIcon.imageUrl) return "upload";
    return "url";
  };

  const [name, setName] = useState(initialIcon?.name || "");
  const [nameTouched, setNameTouched] = useState(!!initialIcon?.name);
  const [url, setUrl] = useState(initialIcon?.url || draftUrl || "");
  const [sub, setSub] = useState(initialIcon?.sub || "");
  const [groupId, setGroupId] = useState(initialGroup);
  const [size, setSize] = useState<IconSize>(initialIcon?.size || "sq");
  const [letter, setLetter] = useState(initialIcon?.letter || "");
  const [color, setColor] = useState(initialIcon?.color ?? 0);
  const [iframePreview, setIframePreview] = useState(
    initialIcon?.iframePreview ?? false,
  );
  const [sourceMode, setSourceMode] =
    useState<IconSourceMode>(initSourceMode());
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [uploadedImageUrl, setUploadedImageUrl] = useState<string | null>(
    sourceMode === "upload" ? initialIcon?.imageUrl || null : null,
  );
  const [builtinIcon, setBuiltinIcon] = useState<BuiltinIconName>(
    toBuiltinIconName(parseBuiltinIconUrl(initialIcon?.imageUrl)),
  );
  const [librarySelectedUrl, setLibrarySelectedUrl] = useState<string | null>(
    sourceMode === "library" ? initialIcon?.imageUrl || null : null,
  );
  const [imageStyle, setImageStyle] = useState<IconImageStyle>(
    initialIcon?.imageStyle || "plain",
  );
  const [imageRadius, setImageRadius] = useState<IconImageRadius>(
    initialIcon?.imageRadius || "rounded",
  );
  const [fontSize, setFontSize] = useState<IconFontSize>(
    initialIcon?.fontSize || "md",
  );
  const [textAlign, setTextAlign] = useState<IconTextAlign>(
    initialIcon?.textAlign || "center",
  );
  const firstInput = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    firstInput.current?.focus();
  }, []);

  const normalizedUrl = normalizeSiteUrl(url);
  const siteIcons = useSiteIcons(
    url,
    sourceMode === "url",
    initialIcon?.url,
    initialIcon?.imageUrl,
  );
  const inferredName = siteIcons.brandName || inferNameFromUrl(url);
  const effectiveName = nameTouched
    ? name.trim() || inferredName
    : inferredName;
  const effectiveImageUrl =
    sourceMode === "upload"
      ? uploadedImageUrl
      : sourceMode === "builtin"
        ? buildBuiltinIconUrl(builtinIcon)
        : sourceMode === "library"
          ? librarySelectedUrl
          : sourceMode === "url"
            ? siteIcons.selected
            : null;

  const preview: IconView = {
    id: "__preview__",
    groupId,
    name: effectiveName || "名称",
    url: normalizedUrl || url || null,
    sub: sub || null,
    title: null,
    cta: null,
    size,
    letter: effectiveImageUrl ? null : letter || null,
    color,
    imageUrl: effectiveImageUrl,
    imageStyle,
    imageRadius,
    isFolder: false,
    iframePreview,
    sortOrder: 0,
    gridX: null,
    gridY: null,
    fontSize,
    textAlign,
    folderItems: [],
    readOnly: false,
  };

  const invalidUrl = url.trim() && !normalizedUrl && url !== initialIcon?.url;
  const canSave =
    !invalidUrl &&
    effectiveName.trim().length > 0 &&
    !!groupId &&
    !uploading &&
    (sourceMode !== "upload" || !!uploadedImageUrl) &&
    (sourceMode !== "library" || !!librarySelectedUrl);

  const [saving, setSaving] = useState(false);
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!canSave) {
      if (invalidUrl) toast.error("请输入有效的 HTTP 或 HTTPS 链接");
      else if (!effectiveName.trim()) toast.error("请填写名称");
      else if (!groupId) toast.error("请选择分类");
      else if (uploading) toast.error("图标还在上传，请稍候");
      else if (sourceMode === "upload" && !uploadedImageUrl)
        toast.error("请先上传图片");
      else if (sourceMode === "library" && !librarySelectedUrl)
        toast.error("请从图标库选择一张图");
      else toast.error("还不能保存，请检查必填项");
      return;
    }
    setSaving(true);
    try {
      const imageUrl =
        effectiveImageUrl ||
        (!letter.trim() && sourceMode === "url" ? siteIcons.pendingUrl : null);
      await onSave({
        groupId,
        name: effectiveName.trim(),
        url: normalizedUrl || url.trim() || null,
        sub: sub.trim() || null,
        size,
        letter: imageUrl ? null : letter.trim() || null,
        color,
        iframePreview,
        imageUrl,
        imageStyle,
        imageRadius,
        fontSize,
        textAlign,
      });
    } catch (err) {
      toast.error(friendlyUiError(err, "保存失败"));
    } finally {
      setSaving(false);
    }
  };

  const uploadFile = async (file?: File | null) => {
    if (!file) return;
    setSourceMode("upload");
    setUploading(true);
    try {
      const uploaded = await api.upload(file);
      setUploadedImageUrl(uploaded.url);
      if (!nameTouched && !effectiveName) {
        setNameTouched(true);
        setName(stripExt(file.name));
      }
    } catch (err) {
      toast.error(friendlyUiError(err, "上传失败"));
    } finally {
      setUploading(false);
      setDragOver(false);
    }
  };

  return (
    <Modal
      onClose={onClose}
      title={initialIcon ? "编辑图标" : "添加图标"}
      overlayClassName="wcc-backdrop"
      className="wcc-modal glass-strong"
      contentStyle={{ width: 840, height: "auto", maxHeight: "90vh" }}
    >
      <div className="wcc-head">
        <div className="wcc-tabs">
          <span className="active">
            {initialIcon ? "编辑图标" : "添加图标"}
          </span>
        </div>
        <ModalClose
          type="button"
          className="modal-close"

          aria-label="关闭"
          style={{
            background: "transparent",
            border: "none",
            cursor: "pointer",
            color: "var(--text-soft)",
          }}
        >
          <Icon name="close" size={20} />
        </ModalClose>
      </div>

      <form onSubmit={submit} style={{ display: "contents" }}>
        <div
          className="wcc-body"
          style={{
            padding: "32px",
            display: "grid",
            gridTemplateColumns: "minmax(240px, 1.1fr) 2fr",
            gap: "32px",
            alignItems: "start",
            overflowY: "auto",
          }}
        >
          {/* LEFT: Preview & Visuals */}
          <PreviewPanel
            preview={preview}
            size={size}
            onSizeChange={folderItem ? undefined : setSize}
            color={color}
            onColorChange={setColor}
            letter={letter}
            onLetterChange={setLetter}
          />

          {/* RIGHT: Form Data */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "20px",
              minWidth: 0,
            }}
          >
            <div className="field-row" style={{ marginBottom: 0 }}>
              <div className="field" style={{ width: "100%" }}>
                <label htmlFor="ai-name">名称</label>
                <input
                  id="ai-name"
                  aria-label="名称"
                  ref={initialIcon ? firstInput : undefined}
                  value={nameTouched ? name : inferredName}
                  onChange={(e) => {
                    setNameTouched(true);
                    setName(e.target.value);
                  }}
                  placeholder="如 GitHub"
                />
              </div>
            </div>

            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="ai-url">链接</label>
              <input
                id="ai-url"
                ref={initialIcon ? undefined : firstInput}
                autoCapitalize="none"
                spellCheck={false}
                inputMode="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="github.com"
              />
            </div>

            {!folderItem && (
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="ai-sub">副标题</label>
                <input
                  id="ai-sub"
                  value={sub}
                  onChange={(e) => setSub(e.target.value)}
                  placeholder="显示在大图模式下方 (选填)"
                />
              </div>
            )}

            <div
              className="field"
              style={{
                marginTop: "6px",
                marginBottom: 0,
              }}
            >
              <SourceSelector
                sourceMode={sourceMode}
                onSourceModeChange={setSourceMode}
              />

              {sourceMode === "url" && <UrlSourcePanel {...siteIcons.panel} />}

              {sourceMode === "upload" && (
                <UploadSourcePanel
                  fileRef={fileRef}
                  uploading={uploading}
                  dragOver={dragOver}
                  uploadedImageUrl={uploadedImageUrl}
                  onSetDragOver={setDragOver}
                  onUploadFile={uploadFile}
                  onClearUploadedImage={() => setUploadedImageUrl(null)}
                />
              )}

              {sourceMode === "builtin" && (
                <BuiltinSourcePanel
                  builtinIcon={builtinIcon}
                  onSelectBuiltinIcon={setBuiltinIcon}
                />
              )}

              {sourceMode === "library" && (
                <LibrarySourcePanel
                  librarySelectedUrl={librarySelectedUrl}
                  onSelectLibraryIcon={setLibrarySelectedUrl}
                />
              )}

              <AppearancePicker
                folderItem={folderItem}
                showImageOptions={sourceMode !== "letter"}
                imageStyle={imageStyle}
                onImageStyleChange={setImageStyle}
                imageRadius={imageRadius}
                onImageRadiusChange={setImageRadius}
                fontSize={fontSize}
                onFontSizeChange={setFontSize}
                textAlign={textAlign}
                onTextAlignChange={setTextAlign}
              />
            </div>

            {!folderItem && (
              <button
                type="button"
                role="switch"
                aria-checked={iframePreview}
                style={{
                  display: "flex",
                  background: "none",
                  border: 0,
                  alignItems: "center",
                  gap: 8,
                  cursor: "pointer",
                  marginTop: "auto",
                  fontSize: 13,
                  color: "var(--text-soft)",
                  paddingBottom: 4,
                }}
                onClick={() => setIframePreview((v) => !v)}
              >
                <span className={"switch " + (iframePreview ? "on" : "")} />
                内嵌弹窗打开
              </button>
            )}
          </div>
        </div>

        <div className="wcc-foot" style={{ marginTop: "auto" }}>
          {!folderItem && (
            <div className="wcc-dest">
              <span>添加至</span>
              <div
                className="wcc-dest-select glass"
                style={{
                  padding: "6px 12px",
                  borderRadius: "8px",
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  cursor: "pointer",
                  border: "1px solid var(--glass-border-soft)",
                }}
              >
                <Icon name="folder" size={14} color="var(--text-soft)" />
                <select
                  value={groupId}
                  onChange={(e) => setGroupId(e.target.value)}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "var(--text)",
                    outline: "none",
                    appearance: "none",
                    paddingRight: "8px",
                    fontWeight: 500,
                    fontSize: "13px",
                  }}
                >
                  {editableGroups.map((g) => (
                    <option key={g.id} value={g.id} style={{ color: "black" }}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <Icon name="chevron-down" size={12} color="var(--text-soft)" />
              </div>
            </div>
          )}
          <ModalClose type="button" className="wcc-btn-cancel">
            取消
          </ModalClose>
          <button
            type="submit"
            disabled={saving}
            className={"wcc-btn-add" + (canSave && !saving ? "" : " disabled")}
            style={{ minWidth: 96, minHeight: 36 }}
          >
            {saving ? "保存中…" : "保存图标"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
