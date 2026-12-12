import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { IconView, Role } from "../types";
import { AddCategoryModal } from "./AddCategoryModal";
import { IconTile } from "./IconTile";
import { UserMenu } from "./UserMenu";

const noop = () => {};

const link: IconView = {
  id: "docs",
  name: "帮助",
  url: "https://example.org",
  groupId: "group",
  sub: null,
  title: null,
  cta: null,
  size: "sq",
  letter: null,
  color: 0,
  imageUrl: null,
  imageStyle: "plain",
  imageRadius: "rounded",
  isFolder: false,
  iframePreview: false,
  sortOrder: 0,
  gridX: null,
  gridY: null,
  fontSize: "md",
  textAlign: "center",
  folderItems: [],
  readOnly: false,
};

it("站点保留原生链接，预览操作可用键盘激活，表单中的预览样品不可跳转", () => {
  const site = renderToStaticMarkup(<IconTile icon={link} onClick={noop} />);
  expect(site).toContain("<a ");
  expect(site).toContain('href="https://example.org');
  const preview = renderToStaticMarkup(
    <IconTile icon={{ ...link, iframePreview: true }} onClick={noop} />,
  );
  expect(preview).toContain('<button type="button"');
  expect(preview).not.toContain("href=");
  expect(renderToStaticMarkup(<IconTile icon={link} />)).not.toMatch(
    /<(a|button) /,
  );
});

it("大文件夹的展开与直达按钮独立，空白格不会进入 Tab 顺序", () => {
  const html = renderToStaticMarkup(
    <IconTile
      icon={{
        ...link,
        id: "folder",
        name: "收藏",
        size: "lg-9",
        isFolder: true,
        folderItems: [link],
      }}
      onClick={noop}
    />,
  );
  expect(html.match(/<button /g)).toHaveLength(2);
  expect(html).toMatch(
    /aria-label="打开文件夹 收藏"[^>]*><\/button>.*aria-label="帮助"/,
  );
});

it("分组编辑弹窗的标题、初始输入和图标选中状态均可辨认", () => {
  const html = renderToStaticMarkup(
    <AddCategoryModal onSave={noop} onClose={noop} />,
  );
  expect(html).toContain('aria-labelledby="add-category-title"');
  expect(html).toMatch(/<input [^>]*data-initial-focus/);
  expect(html).toMatch(/<legend[^>]*>图标<\/legend>/);
  expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
});

it.each([
  ["guest", false, false],
  ["user", false, false],
  ["admin", true, false],
  ["superadmin", true, true],
] as const)(
  "用户菜单按 %s 角色提供后台与 SSO 入口",
  (role: Role, admin, sso) => {
    const html = renderToStaticMarkup(
      <UserMenu
        user={{
          id: "test",
          username: "test",
          avatarUrl: null,
          email: "",
          displayName: null,
          hasPassword: false,
          role,
        }}
        onClose={noop}
        onOrganize={noop}
        onOpenAdmin={noop}
        onOpenSSO={noop}
        onOpenSettings={noop}
        onLogout={noop}
      />,
    );
    expect(html.includes("管理后台")).toBe(admin);
    expect(html.includes("SSO 接入")).toBe(sso);
    expect(html.includes("桌面整理")).toBe(role !== "guest");
    expect(html).toContain("偏好设置");
    expect(html).toContain("退出登录");
    expect(html).not.toContain("未登录");
  },
);
