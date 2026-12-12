import { useState } from "react";
import type { IconView } from "../types";
import { brandForHost } from "../utils/brandIcons";
import { safeIconColor } from "../utils/iconColor";
import { siteOrigin } from "../utils/iconSources";

// 旧版图标可能是已经失效的外站直链。只在本地回退，不改用户保存的图片来源。
export function SiteImage({
  item,
  className,
}: {
  item: Pick<IconView, "imageUrl" | "name" | "url" | "color" | "letter">;
  className: string;
}) {
  const [failed, setFailed] = useState(0);
  let src = item.imageUrl;
  if (failed) {
    const origin = siteOrigin(item.url || "");
    const local = origin && brandForHost(new URL(origin).hostname)?.url;
    src = failed === 1 && local && local !== src ? local : null;
  }
  if (!src) {
    return (
      <span
        className={className}
        style={{
          display: "grid",
          placeItems: "center",
          color: "#fff",
          background: safeIconColor(item.color).bg,
        }}
      >
        {(item.letter || item.name?.[0] || "?").slice(0, 3)}
      </span>
    );
  }
  if (src.startsWith("/brands/")) src = import.meta.env.BASE_URL + src.slice(1);
  return (
    <img
      className={className}
      src={src}
      alt={item.name || ""}
      draggable={false}
      referrerPolicy="no-referrer"
      onErrorCapture={() => setFailed(failed + 1)}
    />
  );
}
