import type { ReactNode } from "react";

/** 一组可选按钮用 legend 命名，避免给单一选项关联错误的 label。 */
export function FieldGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <fieldset
      className="field"
      style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
    >
      <legend
        style={{
          fontSize: 12,
          fontWeight: 500,
          color: "var(--text-soft)",
          padding: 0,
          marginBottom: 6,
        }}
      >
        {title}
      </legend>
      {children}
    </fieldset>
  );
}
