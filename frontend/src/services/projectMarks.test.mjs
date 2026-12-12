import { readFileSync, readdirSync } from "node:fs";
import { it, expect } from "vitest";
import { projectMark } from "./projectMarks";
it("项目目录外和其他格式的标识均存在", () => {
  for (const kind of ["navhub", "docker", "casdoor", "rustfs", "openresty"]) {
    const { src } = projectMark({ kind });
    expect(readFileSync("public" + src).byteLength).toBeGreaterThan(100);
  }
});
it("静态 SVG 只含图形与本地样式，不允许事件、脚本或外部引用", () => {
  for (const file of readdirSync("public/projects")) {
    if (!file.endsWith(".svg")) continue;
    const body = readFileSync("public/projects/" + file, "utf8");
    expect(body).toMatch(/<svg /);
    expect(body).not.toMatch(
      /<(!|script|image|use|a\b|foreignObject|animate|set\b)|\s(on\w+|href|xlink:href)\s*=|url\((?!#)|@import|javascript:/i,
    );
    expect(projectMark({ kind: file.slice(0, -4) })?.src).toEqual(
      "/projects/" + file,
    );
  }
});
