import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Icon } from "../components/Icon";
import { services, type Tool } from "./tools";
import { asPage, cleanText, numbers } from "./toolMath";

function save(name: string, content: Blob | string, type = "text/plain") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    typeof content === "string" ? new Blob([content], { type }) : content,
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
function saveCanvas(c: HTMLCanvasElement, type = "png") {
  c.toBlob(
    (b) =>
      b
        ? save("navhub." + b.type.split("/")[1], b)
        : toast.error("生成图片失败"),
    "image/" + type,
    0.93,
  );
}
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("已复制");
  } catch {
    toast.error("无法访问剪贴板，请手动复制");
  }
}
function useLocalFile() {
  const [url, set] = useState("");
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  return {
    url,
    load: (file?: File) => set(file ? URL.createObjectURL(file) : ""),
  };
}
function Media({ video }: { video: boolean }) {
  const { url, load } = useLocalFile();
  const ref = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const props = {
    src: url,
    controls: true,
    loop: true,
    onLoadedData: () => setReady(true),
    onError: () => toast.error("浏览器无法播放此文件"),
  };
  return (
    <>
      <input
        type="file"
        aria-label="选择媒体文件"
        accept={video ? "video/*" : "audio/*"}
        onChange={(e) => {
          setReady(false);
          load(e.target.files?.[0]);
        }}
      />
      {url &&
        (video ? (
          <video ref={ref} {...props} muted>
            <track kind="captions" />
          </video>
        ) : (
          <audio {...props} ref={ref}>
            <track kind="captions" />
          </audio>
        ))}
      {ready && (
        <div className="tool-row">
          {[0.5, 1, 1.25, 1.5, 2].map((rate) => (
            <button
              key={rate}
              onClick={() => {
                if (ref.current) ref.current.playbackRate = rate;
              }}
            >
              {rate}×
            </button>
          ))}
          {video && (
            <button
              className="tool-primary"
              onClick={() => {
                const v = ref.current;
                if (!v?.videoWidth) return;
                const canvas = document.createElement("canvas");
                canvas.width = v.videoWidth;
                canvas.height = v.videoHeight;
                canvas.getContext("2d")?.drawImage(v, 0, 0);
                saveCanvas(canvas);
              }}
            >
              导出当前帧
            </button>
          )}
        </div>
      )}
    </>
  );
}
function Picture({ portrait }: { portrait: boolean }) {
  const { url, load } = useLocalFile();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<HTMLImageElement>();
  const [width, setWidth] = useState(1024),
    [shape, setShape] = useState(portrait ? "一寸" : "原图"),
    [light, setLight] = useState(100),
    [sat, setSat] = useState(100),
    [format, setFormat] = useState(portrait ? "jpeg" : "png");
  const [y, setY] = useState(50);
  useEffect(() => {
    if (!url) return;
    const img = new Image();
    img.onload = () => {
      setImage(img);
      setWidth(Math.min(4096, img.width));
    };
    img.onerror = () => toast.error("图片无法解码");
    img.src = url;
    return () => {
      img.onload = null;
      img.onerror = null;
    };
  }, [url]);
  useEffect(() => {
    const c = canvas.current;
    if (!c || !image) return;
    const { width: w, height: h } = image;
    const ratio =
      shape === "方形"
        ? 1
        : shape === "一寸"
          ? 295 / 413
          : shape === "二寸"
            ? 413 / 579
            : w / h;
    c.width = portrait
      ? shape === "一寸"
        ? 295
        : 413
      : Math.min(width, Math.max(1, Math.round(4096 * ratio)));
    c.height = Math.max(1, Math.min(4096, Math.round(c.width / ratio)));
    const ctx = c.getContext("2d");
    if (!ctx) return;
    if (format === "jpeg") {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, c.width, c.height);
    }
    ctx.filter = "brightness(" + light + "%) saturate(" + sat + "%)";
    const sw = Math.min(w, h * ratio),
      sh = sw / ratio;
    ctx.drawImage(
      image,
      (w - sw) / 2,
      ((h - sh) * y) / 100,
      sw,
      sh,
      0,
      0,
      c.width,
      c.height,
    );
  }, [image, width, light, sat, shape, portrait, y, format]);
  return (
    <>
      <input
        aria-label="选择本地图片"
        type="file"
        accept="image/png,image/jpeg,image/webp,image/avif"
        onChange={(e) => {
          setImage(undefined);
          load(e.target.files?.[0]);
        }}
      />
      {image && (
        <>
          <canvas ref={canvas} />
          <div className="tool-row">
            <select
              aria-label="裁切比例"
              value={shape}
              onChange={(e) => setShape(e.target.value)}
            >
              {(portrait ? ["一寸", "二寸"] : ["原图", "方形"]).map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            {!portrait && (
              <label>
                宽度上限 (px)
                <input
                  type="number"
                  min="1"
                  max="4096"
                  value={width || ""}
                  onChange={(e) =>
                    setWidth(
                      Math.max(
                        0,
                        Math.min(4096, Math.floor(Number(e.target.value))),
                      ),
                    )
                  }
                />
              </label>
            )}
            {shape !== "原图" && (
              <label>
                纵向位置
                <input
                  type="range"
                  value={y}
                  onChange={(e) => setY(+e.target.value)}
                />
              </label>
            )}
            <label>
              亮度 {light}%
              <input
                type="range"
                max="200"
                value={light}
                onChange={(e) => setLight(+e.target.value)}
              />
            </label>
            <label>
              饱和度 {sat}%
              <input
                type="range"
                max="200"
                value={sat}
                onChange={(e) => setSat(+e.target.value)}
              />
            </label>
            <select
              aria-label="导出格式"
              value={format}
              onChange={(e) => setFormat(e.target.value)}
            >
              {["png", "jpeg", "webp"].map((f) => (
                <option key={f} value={f}>
                  {f.toUpperCase()}
                </option>
              ))}
            </select>
            <button
              disabled={!portrait && !width}
              className="tool-primary"
              onClick={() =>
                canvas.current && saveCanvas(canvas.current, format)
              }
            >
              下载图片
            </button>
          </div>
        </>
      )}
    </>
  );
}
const palettes = ["#2267c5", "#ac3856", "#267568", "#744fc5", "#344361"];
function Colors({
  color,
  change,
}: {
  color: string;
  change: (c: string) => void;
}) {
  return (
    <div className="tool-row">
      {palettes.map((c) => (
        <button
          style={{ background: c, color: "white", width: 36, height: 36 }}
          aria-label={"配色 " + c}
          aria-pressed={color === c}
          key={c}
          onClick={() => change(c)}
        >
          {c === color ? "✓" : ""}
        </button>
      ))}
    </div>
  );
}
function Artwork({ id }: { id: string }) {
  const chart = id === "charts",
    tree = id === "mind-map",
    web = id === "h5-template";
  const [content, set] = useState(
    chart
      ? "研发 85\n设计 60\n产品 45"
      : tree
        ? "春日旅行\n交通\n住宿\n路线"
        : web
          ? "春日音乐会\n周六 19:00 · 露天剧场"
          : "灵感手记\n记录日常的美好瞬间",
  );
  const [color, change] = useState(palettes[0]);
  const ref = useRef<SVGSVGElement>(null);
  const lines = content
    .split("\n")
    .filter((s) => s.trim())
    .slice(0, 10);
  const data = lines.map((s) =>
    s.trim().match(/^(.+?)[\s,，]+(\d+(?:\.\d+)?)$/),
  );
  const max = Math.max(...data.map((m) => Number(m?.[2]) || 0), 1);
  const h =
    tree || chart
      ? Math.max(220, lines.length * 56 + 42)
      : id === "red-template"
        ? 960
        : id === "slides-template"
          ? 405
          : web
            ? 1000
            : 720;
  const valid =
    lines.length > 0 &&
    (!chart || data.every((m) => m && Number.isFinite(Number(m[2]))));
  return (
    <>
      <textarea
        rows={3}
        aria-label="画布内容"
        value={content}
        maxLength={1200}
        onChange={(e) => set(e.target.value)}
      />
      <p>
        {chart
          ? "每行填写名称和非负数值，以空格分隔，最多展示 10 项。"
          : tree
            ? "首行为主题，下面每行一个分支，最多展示 9 项。"
            : "首行为标题，第二行为副标题。"}
      </p>
      {valid && (
        <svg
          ref={ref}
          xmlns="http://www.w3.org/2000/svg"
          width="720"
          height={h}
          viewBox={"0 0 720 " + h}
          style={{ height: "auto" }}
          fontFamily="system-ui,sans-serif"
        >
          <rect
            width="720"
            height={h}
            fill={tree || chart ? "#f3f7ff" : color}
          />
          {chart ? (
            data.map(
              (m, i) =>
                m && (
                  <g key={i} transform={"translate(20 " + (i * 56 + 28) + ")"}>
                    <text y="22" fill="#1e3558">
                      {m[1].slice(0, 9)}
                    </text>
                    <rect
                      x="165"
                      width={400 * (+m[2] / max)}
                      height="32"
                      rx="8"
                      fill={color}
                    />
                    <text x="680" y="22" textAnchor="end" fill="#1e3558">
                      {m[2].slice(0, 12)}
                    </text>
                  </g>
                ),
            )
          ) : tree ? (
            <>
              <rect
                x="24"
                y={h / 2 - 28}
                width="260"
                height="56"
                fill={color}
                rx="14"
              />
              <text
                x="154"
                y={h / 2 + 7}
                fontSize="21"
                textAnchor="middle"
                fill="white"
              >
                {lines[0].slice(0, 11)}
              </text>
              {lines.slice(1).map((item, i) => {
                const y = (h / lines.length) * (i + 1);
                return (
                  <g key={i}>
                    <path
                      d={
                        "M284 " +
                        h / 2 +
                        " C360 " +
                        h / 2 +
                        " 338 " +
                        y +
                        " 410 " +
                        y
                      }
                      strokeWidth="3"
                      stroke={color}
                      fill="none"
                    />
                    <rect
                      x="410"
                      y={y - 21}
                      width="284"
                      height="42"
                      rx="10"
                      fill="#dce8ff"
                    />
                    <text
                      x="552"
                      y={y + 6}
                      textAnchor="middle"
                      fill="#193769"
                      fontSize="18"
                    >
                      {item.slice(0, 14)}
                    </text>
                  </g>
                );
              })}
            </>
          ) : (
            <g fill="white">
              <circle cx="670" cy={h * 0.82} r="275" opacity=".10" />
              <circle cx="660" cy={h * 0.91} r="190" opacity=".16" />
              <path d="M55 55h76" stroke="white" strokeWidth="6" />
              <text
                x="55"
                y={h * 0.48}
                fontWeight="bold"
                fontSize={Math.min(72, 595 / lines[0].length)}
              >
                {lines[0]}
              </text>
              <text x="57" y={h * 0.48 + 67} fontSize="28">
                {lines[1]?.slice(0, 21)}
              </text>
            </g>
          )}
        </svg>
      )}
      <Colors color={color} change={change} />
      <button
        className="tool-primary"
        disabled={!valid}
        onClick={() =>
          web
            ? save("index.html", asPage(content, color), "text/html")
            : ref.current &&
              save(
                id + ".svg",
                new XMLSerializer().serializeToString(ref.current),
                "image/svg+xml",
              )
        }
      >
        {web ? "下载网页" : "导出 SVG"}
      </button>
    </>
  );
}
function Office() {
  const [first, setFirst] = useState(""),
    [last, setLast] = useState("");
  return (
    <div className="tool-row">
      <label>
        开始日期
        <input type="date" onChange={(e) => setFirst(e.target.value)} />
      </label>
      <label>
        结束日期
        <input type="date" onChange={(e) => setLast(e.target.value)} />
      </label>
      {first && last && (
        <output>
          相隔 {Math.abs(Date.parse(last) - Date.parse(first)) / 86400000} 天
        </output>
      )}
    </div>
  );
}
const prompts: Record<string, string> = {
  ai: "",
  "ai-writing":
    "请先列出提纲，再起草一篇条理清晰的文章。\n主题：\n读者：\n篇幅：",
  "ai-slides":
    "请逐页列出演示标题、关键论据和配图建议。\n主题：\n受众：\n演讲时长：",
  "ai-draw": "画面主体：\n环境与光线：\n风格与配色：\n画面比例：",
  "chat-file":
    "请根据所附文档，逐条给出结论，并注明对应页码和原文依据。\n我的问题：",
  office: "会议主题：\n日期：\n参与人：\n决议：\n负责人和截止时间：",
};
function Editor({ id }: { id: string }) {
  const [text, set] = useState(prompts[id] ?? "");
  const [lang, change] = useState("zh-CN");
  const [before, undo] = useState("");
  const doc = ["documents", "convert-doc", "office"].includes(id);
  const cleanup =
    id === "smart-text"
      ? ["提取链接", "提取邮箱", "清理空白", "去重"]
      : id === "text-tools" || id === "documents"
        ? Object.keys(cleanText)
        : [];
  const transform = (next: string) => {
    undo(text);
    set(next);
  };
  const [digest, hashed] = useState({ text: "", value: "" });
  const extended = id === "translate" || id === "paper";
  return (
    <>
      {id === "office" && <Office />}
      {doc && id !== "office" && (
        <input
          type="file"
          aria-label="导入纯文本"
          accept=".md,.txt,.csv"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            if (f.size > 1024 * 1024) return toast.error("最大支持 1 MB");
            try {
              transform(await f.text());
            } catch {
              toast.error("读取失败");
            }
          }}
        />
      )}
      <textarea
        aria-label="输入内容"
        rows={5}
        spellCheck={false}
        autoComplete="off"
        placeholder={
          id === "number-tools"
            ? "如 42、0xff 或 0b1010"
            : id === "paper"
              ? "输入检索关键词"
              : "在此输入内容…"
        }
        maxLength={extended ? 1500 : 1048576}
        value={text}
        onChange={(e) => set(e.target.value)}
      />
      {cleanup.length > 0 && (
        <div className="tool-row">
          {cleanup.map((name) => (
            <button
              key={name}
              onClick={() =>
                transform(cleanText[name as keyof typeof cleanText](text))
              }
            >
              {name}
            </button>
          ))}
          {before && (
            <button
              onClick={() => {
                set(before);
                undo("");
              }}
            >
              撤销
            </button>
          )}
        </div>
      )}
      {id === "number-tools" && (
        <output style={{ whiteSpace: "pre-wrap" }}>{numbers(text)}</output>
      )}
      {id === "crypto" && (
        <>
          <div className="tool-row">
            <button
              onClick={() => {
                const alphabet =
                  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
                set(
                  Array.from(
                    crypto.getRandomValues(new Uint8Array(24)),
                    (n) => alphabet[n % 64],
                  ).join(""),
                );
              }}
            >
              生成 24 位密码
            </button>
            <button
              onClick={async () => {
                if (!crypto.subtle)
                  return toast.error("计算摘要需要 HTTPS 或本机环境");
                const bytes = await crypto.subtle.digest(
                  "SHA-256",
                  new TextEncoder().encode(text),
                );
                hashed({
                  text,
                  value: Array.from(new Uint8Array(bytes), (n) =>
                    n.toString(16).padStart(2, "0"),
                  ).join(""),
                });
              }}
            >
              计算 SHA-256
            </button>
          </div>
          {digest.value && text === digest.text && (
            <output>{digest.value}</output>
          )}
        </>
      )}
      <div className="tool-row">
        {id === "translate" && (
          <label>
            翻译为
            <select value={lang} onChange={(e) => change(e.target.value)}>
              {Object.entries({
                "zh-CN": "简体中文",
                en: "英语",
                ja: "日语",
                ko: "韩语",
                de: "德语",
                es: "西班牙语",
                fr: "法语",
                ru: "俄语",
              }).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        {extended && (
          <button
            disabled={!text.trim()}
            className="tool-primary"
            onClick={() =>
              window.open(
                id === "translate"
                  ? "https://translate.google.com/?" +
                      new URLSearchParams({
                        sl: "auto",
                        tl: lang,
                        text,
                        op: "translate",
                      })
                  : "https://scholar.google.com/scholar?" +
                      new URLSearchParams({ q: text }),
                "_blank",
                "noopener,noreferrer",
              )
            }
          >
            {id === "translate" ? "发送到 Google 翻译" : "前往 Google 学术搜索"}{" "}
            <Icon name="external" size={14} />
          </button>
        )}
        <button disabled={!text} onClick={() => copy(text)}>
          复制{text && id in prompts && id !== "office" ? "提示词" : "内容"}
        </button>
        {doc &&
          ["txt", "md", "html"].map((ext) => (
            <button
              key={ext}
              disabled={!text}
              onClick={() =>
                save(
                  "document." + ext,
                  ext === "html" ? asPage(text, palettes[0]) : text,
                  ext === "html" ? "text/html" : "text/plain",
                )
              }
            >
              下载 .{ext}
            </button>
          ))}
        {cleanup.length > 0 && <small>{Array.from(text).length} 字符</small>}
      </div>
    </>
  );
}
export default function ToolPanel({ tool }: { tool: Tool }) {
  const [id, name, , , , , description, links] = tool;
  const content = () => {
    if (id === "pdf") return null;
    if (id === "audio-tools" || id === "video-tools")
      return <Media video={id === "video-tools"} />;
    if (["ai-image", "photo-editor", "id-photo", "image-tools"].includes(id))
      return <Picture portrait={id === "id-photo"} />;
    if (id.endsWith("-template") || id === "charts" || id === "mind-map")
      return <Artwork id={id} />;
    return <Editor id={id} />;
  };
  return (
    <div className="tool-panel" aria-label={name}>
      <p>{description}</p>
      {content()}
      {links.length > 0 && (
        <div className="tool-services">
          <h4>在线服务 · 新窗口打开，文件与内容需自行提供</h4>
          <div className="tool-row">
            {links.map((label) => (
              <a
                href={services[label]}
                target="_blank"
                rel="noopener noreferrer"
                key={label}
              >
                {label}
                <Icon name="external" size={13} />
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
