export function numbers(source: string) {
  const values = source.trim().split(/[\s,，]+/);
  if (!source.trim()) return "输入整数可同时查看进制转换";
  const data = values.map(Number);
  if (data.some((x) => !Number.isFinite(x))) return "请用逗号或空格分隔数字";
  const total = data.reduce((a, b) => a + b, 0);
  if (!Number.isFinite(total)) return "数值超出范围";
  const summary = "合计 " + total + " · 平均 " + total / data.length;
  if (data.length !== 1 || !Number.isSafeInteger(data[0])) return summary;
  return [2, 8, 10, 16]
    .map((base) => base + " 进制  " + data[0].toString(base))
    .join("\n");
}
export function calculate(expr: string) {
  // Only numbers and the five operators on the keypad; no dynamic JS.
  const pattern = /([+-]?(?:\d+\.?\d*|\.\d+))([+\-×÷%]|$)/y;
  let index = 0,
    sum = 0,
    term = 0,
    op = "+";
  do {
    const part = pattern.exec(expr);
    if (!part || pattern.lastIndex <= index) return "Err";
    const n = Number(part[1]);
    if (op === "+" || op === "-") {
      sum += term;
      term = op === "+" ? n : -n;
    } else if (op === "×") term *= n;
    else if (op === "÷") term /= n;
    else term %= n;
    op = part[2];
    index = pattern.lastIndex;
  } while (index < expr.length);
  return !op && Number.isFinite(sum + term)
    ? String(Number((sum + term).toPrecision(14)))
    : "Err";
}
export const cleanText = {
  去重: (s: string) => [...new Set(s.split("\n"))].join("\n"),
  去空行: (s: string) =>
    s
      .split("\n")
      .filter((i) => i.trim())
      .join("\n"),
  升序: (s: string) =>
    s
      .split("\n")
      .sort((a, b) => a.localeCompare(b, "zh-CN", { numeric: true }))
      .join("\n"),
  大写: (s: string) => s.toUpperCase(),
  小写: (s: string) => s.toLowerCase(),
  提取链接: (s: string) =>
    s.match(/https?:\/\/[^\s<>"，。]+/gi)?.join("\n") || "",
  提取邮箱: (s: string) =>
    s.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi)?.join("\n") || "",
  清理空白: (s: string) => s.trim().replace(/[ \t]+/g, " "),
};
export function asPage(content: string, color: string) {
  const safe = content
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  return (
    '<!doctype html><html lang="zh"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NavHub</title><style>body{font:18px/1.8 system-ui;background:linear-gradient(145deg,' +
    color +
    ",#142440);color:white;white-space:pre-wrap;overflow-wrap:anywhere;padding:12vh 10vw;min-height:76vh}body:first-line{font-size:2em;font-weight:bold}</style><body>" +
    safe +
    "</body></html>"
  );
}
