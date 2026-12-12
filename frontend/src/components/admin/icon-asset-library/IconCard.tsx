import type { AdminRemoteIconAsset, LibraryIconView } from "../../../types";
import { remoteIconSrc } from "./helpers";

interface CardProps {
  id: string;
  name: string;
  src: string;
  onRename?: (icon: { id: string; name: string }) => void;
  onDelete: (id: string) => void;
}

function Card({ id, name, src, onRename, onDelete }: CardProps) {
  const label = name || "未命名";
  return (
    <article className="al-icon-card">
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        width="48"
        height="48"
      />
      <strong title={label}>{label}</strong>
      <div className="al-buttons">
        {onRename && (
          <button
            type="button"
            className="pill-btn"
            aria-label={"重命名 " + label}
            onClick={() => onRename({ id, name })}
          >
            重命名
          </button>
        )}
        <button
          type="button"
          className="pill-btn danger"
          aria-label={"删除 " + label}
          onClick={() => onDelete(id)}
        >
          删除
        </button>
      </div>
    </article>
  );
}

export function UserUploadCard({
  icon,
  ...actions
}: { icon: LibraryIconView } & Pick<CardProps, "onRename" | "onDelete">) {
  return (
    <Card id={icon.id} name={icon.name ?? ""} src={icon.url} {...actions} />
  );
}
export function RemoteIconCard({
  icon,
  onDelete,
}: { icon: AdminRemoteIconAsset } & Pick<CardProps, "onDelete">) {
  return (
    <Card
      id={icon.id}
      name={icon.title ?? ""}
      src={remoteIconSrc(icon)}
      onDelete={onDelete}
    />
  );
}
