"""Validate local Markdown links in current NavHub docs without network access."""
from pathlib import Path
import re
import sys
from urllib.parse import unquote, urlsplit

root = Path(__file__).resolve().parents[1]
docs = root / "docs"
files = [root / "README.en.md", root / "README.md", docs / "README.md", docs / "00-doc-rules.md"]
for section in sorted(docs.glob("[0-9][0-9]-*")):
    if section.is_dir():
        if section.name == "09-archive":
            files.append(section / "00-overview.md")
        else:
            files.extend(sorted(section.rglob("*.md")))
links = errors = 0
for path in files:
    fence = False
    for line_no, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if line.lstrip().startswith(("```", "~~~")):
            fence = not fence
            continue
        if fence:
            continue
        line = re.sub(r"`[^`]*`", "", line)
        for href in re.findall(r"\]\(([^)\s]+)", line):
            url = urlsplit(href)
            if url.scheme or url.netloc or not url.path:
                continue
            links += 1
            dest = (path.parent / unquote(url.path)).resolve()
            if root not in (dest, *dest.parents) or not dest.exists():
                print(f"{path.relative_to(root)}:{line_no} -> {href}")
                errors += 1
print(f"{len(files)} documents, {links} local links, {errors} missing")
sys.exit(int(errors != 0))
