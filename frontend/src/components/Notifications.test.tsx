import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { I18nProvider } from "../i18n";
import { Notifications } from "./Notifications";

it("操作通知保留读屏区域，空闲时不占用键盘焦点或显示占位提示", () => {
  const html = renderToStaticMarkup(
    <I18nProvider>
      <Notifications />
    </I18nProvider>,
  );
  expect(html).toContain('aria-label="操作通知');
  expect(html).toContain('aria-live="polite"');
  expect(html).not.toMatch(/tabindex="0"|<li\b/i);
});
