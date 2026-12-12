"""Build a self-contained static site. Only documentation, public illustrations and config.example.toml enter the output."""
import argparse
import html
import json
import os
from pathlib import Path
import re
import shutil
from urllib.parse import urlsplit, unquote
import markdown

parser = argparse.ArgumentParser()
parser.add_argument("output", type=Path)
parser.add_argument("--source", type=Path, default=Path(__file__).resolve().parents[1])
parser.add_argument("--ref", default="main")
args = parser.parse_args()
root = args.source.resolve()
docs = root / "docs"
assets = Path(__file__).resolve().parent / "docsite"
out = args.output.resolve()
out.mkdir(parents=True, exist_ok=True)
if any(out.iterdir()):
    raise SystemExit("Use an empty output directory")
repo = "https://github.com/xjfyt/NavHub"
pages = {docs / "README.md": out / "index.html", root / "README.md": out / "overview.html"}
for p in sorted(docs.glob("0[1-8]-*/**/*.md")):
    pages[p] = out / p.relative_to(docs).with_suffix(".html")
titles = {p: re.search(r"^#\s+(.+)", p.read_text(), re.M).group(1) for p in pages}
for f in assets.iterdir():
    if f.suffix in (".css", ".js"):
        shutil.copyfile(f, out / f.name)
(out / "assets").mkdir()
shutil.copyfile(root / "frontend/public/icon.svg", out / "icon.svg")
for p in (docs / "assets").glob("navhub-*.png"):
    shutil.copyfile(p, out / "assets" / p.name)
(out / "template.js").write_text("const template = " + json.dumps((root / "config.example.toml").read_text()) + ";\n")
def slug(text, sep):
    return re.sub(r"[^\w\- ]", "", text.lower()).strip().replace(" ", "-")

for p, dest in [*pages.items(), (None, out / "config.html")]:
    dest.parent.mkdir(exist_ok=True, parents=True)
    base = os.path.relpath(out, dest.parent) + "/"
    def rewrite(match):
        attr, href = match.groups()
        url = urlsplit(href)
        if url.scheme or url.netloc or not url.path:
            return match.group()
        target = (p.parent / unquote(url.path)).resolve()
        if target in pages:
            to = os.path.relpath(pages[target], dest.parent)
        elif target.parent == docs / "assets" and (out / "assets" / target.name).is_file():
            to = base + "assets/" + target.name
        else:
            to = repo + "/blob/" + args.ref + "/" + str(target.relative_to(root))
        return attr + '="' + html.escape(to) + ('#' + url.fragment if url.fragment else '') + '"'
    title = titles.get(p, "配置生成器")
    if p:
        md = markdown.Markdown(extensions=["fenced_code", "tables", "toc"],
                               extension_configs={"toc": {"slugify": slug}})
        content = re.sub(r'(href|src)="([^"]+)"', rewrite, md.convert(p.read_text()))
    else:
        content = (assets / "form.html").read_text()
    links = "".join(f'<a href="{base}{destpath.relative_to(out)}" {"aria-current=page" if p == path else ""}>{html.escape(titles[path])}</a>' for path, destpath in pages.items())
    dest.write_text(f'''<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'">
<title>{html.escape(title)} · NavHub</title><link rel="icon" type="image/svg+xml" href="{base}icon.svg"><link rel="stylesheet" href="{base}style.css"><script defer src="{base}site.js"></script></head>
<body><header><a href="{base}index.html"><b>NavHub</b> / 文档</a><small>{html.escape(args.ref)}</small>
<a href="{base}config.html">配置生成器</a><a href="{base}../">演示</a><a href="{repo}">GitHub</a></header>
<main><aside><input type="search" placeholder="筛选文档…" aria-label="筛选文档"><nav>{links}</nav></aside>
<article>{content}</article></main></body></html>''')
print(f"{len(pages)} documents + configuration generator")
