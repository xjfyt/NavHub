import { useState, type ReactNode } from "react";
import { projectMark, type Identity } from "./projectMarks";
import "./projectIcon.css";

type Props = Identity & { size?: number; fallback?: ReactNode };
export function ProjectIcon({
  size = 21,
  fallback = null,
  ...identity
}: Props) {
  const mark = projectMark(identity);
  const [failed, fail] = useState("");
  if (!mark || mark.src === failed) return fallback;
  return (
    <img
      className="project-mark"
      data-project={mark.id}
      width={size}
      height={size}
      alt=""
      loading="lazy"
      decoding="async"
      src={mark.src}
      onError={() => fail(mark.src)}
    />
  );
}
