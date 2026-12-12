import { FieldGroup } from "../FieldGroup";
import type {
  IconFontSize,
  IconImageRadius,
  IconImageStyle,
  IconTextAlign,
} from "../../types";
import {
  FONT_SIZE_OPTIONS,
  IMAGE_RADIUS_OPTIONS,
  IMAGE_STYLE_OPTIONS,
  TEXT_ALIGN_OPTIONS,
} from "./constants";

interface AppearancePickerProps {
  folderItem?: boolean;
  showImageOptions: boolean;
  imageStyle: IconImageStyle;
  onImageStyleChange: (value: IconImageStyle) => void;
  imageRadius: IconImageRadius;
  onImageRadiusChange: (value: IconImageRadius) => void;
  fontSize: IconFontSize;
  onFontSizeChange: (value: IconFontSize) => void;
  textAlign: IconTextAlign;
  onTextAlignChange: (value: IconTextAlign) => void;
}

export function AppearancePicker({
  folderItem,
  showImageOptions,
  imageStyle,
  onImageStyleChange,
  imageRadius,
  onImageRadiusChange,
  fontSize,
  onFontSizeChange,
  textAlign,
  onTextAlignChange,
}: AppearancePickerProps) {
  return (
    <>
      {showImageOptions && (
        <div
          className="field-row"
          style={{
            marginTop: "20px",
            paddingTop: "16px",
            borderTop: "1px solid var(--border-color)",
            marginBottom: 0,
          }}
        >
          <FieldGroup title="外观">
            <div className="tabs" style={{ background: "var(--panel-bg)" }}>
              {IMAGE_STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={imageStyle === opt.id}
                  className={"tab " + (imageStyle === opt.id ? "active" : "")}
                  onClick={() => onImageStyleChange(opt.id)}
                >
                  {opt.name}
                </button>
              ))}
            </div>
          </FieldGroup>
          <FieldGroup title="边角">
            <div className="tabs" style={{ background: "var(--panel-bg)" }}>
              {IMAGE_RADIUS_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={imageRadius === opt.id}
                  className={"tab " + (imageRadius === opt.id ? "active" : "")}
                  onClick={() => onImageRadiusChange(opt.id)}
                >
                  {opt.name}
                </button>
              ))}
            </div>
          </FieldGroup>
        </div>
      )}

      {!folderItem && (
        <div
          className="field-row"
          style={{ marginTop: "16px", marginBottom: 0 }}
        >
          <FieldGroup title="文字大小">
            <div className="tabs" style={{ background: "var(--panel-bg)" }}>
              {FONT_SIZE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={fontSize === opt.id}
                  className={"tab " + (fontSize === opt.id ? "active" : "")}
                  onClick={() => onFontSizeChange(opt.id)}
                >
                  {opt.name}
                </button>
              ))}
            </div>
          </FieldGroup>
          <FieldGroup title="文字对齐">
            <div className="tabs" style={{ background: "var(--panel-bg)" }}>
              {TEXT_ALIGN_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={textAlign === opt.id}
                  className={"tab " + (textAlign === opt.id ? "active" : "")}
                  onClick={() => onTextAlignChange(opt.id)}
                >
                  {opt.name}
                </button>
              ))}
            </div>
          </FieldGroup>
        </div>
      )}
    </>
  );
}
