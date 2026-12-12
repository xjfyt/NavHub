import { useWidgetSetup } from "./widgetSetup";

export function WidgetEmpty({
  title,
  hint,
  cta,
  widgetId,
  action = "edit",
}: {
  title: string;
  hint?: string;
  cta?: string;
  widgetId?: string;
  /** edit: 打开该组件设置；addIcon: 打开添加网站。 */
  action?: "edit" | "addIcon";
}) {
  const setup = useWidgetSetup();
  const canSetup =
    action === "addIcon"
      ? !!(cta && setup?.openAddIcon)
      : !!(cta && widgetId && setup);
  const activate = () => {
    if (!canSetup || !setup) return;
    if (action === "addIcon") setup.openAddIcon?.();
    else if (widgetId) setup.openEdit(widgetId);
  };

  const label = (
    <>
      <span style={{ fontSize: 13, color: "var(--text)" }}>{title}</span>
      {hint && (
        <span className="muted" style={{ fontSize: 11, lineHeight: 1.4 }}>
          {hint}
        </span>
      )}
    </>
  );
  if (!canSetup) return <div className="widget-empty">{label}</div>;
  return (
    <button
      type="button"
      className="widget-empty is-setup"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        activate();
      }}
    >
      {label}
      <span className="widget-empty-cta">{cta}</span>
    </button>
  );
}
