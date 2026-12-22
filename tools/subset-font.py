"""把站酷快乐体裁剪成只包含两个游戏页面里用到的字，生成 fonts/zcool-kuaile-subset.woff2。

改了 index.html / game.js 里的中文文案后重新跑一次：
    pip install fonttools brotli
    python tools/subset-font.py path/to/ZCOOLKuaiLe-Regular.ttf

原字体下载：https://github.com/google/fonts/tree/main/ofl/zcoolkuaile（SIL OFL 1.1）
"""
import pathlib
import string
import sys

from fontTools import subset

root = pathlib.Path(__file__).resolve().parent.parent
src = sys.argv[1] if len(sys.argv) > 1 else "ZCOOLKuaiLe-Regular.ttf"

chars = set(string.printable) | set("，。、！？：；“”‘’（）·～—…《》「」")
for name in ("index.html", "game.js", "kacha/index.html", "kacha/game.js"):
    chars |= set((root / name).read_text(encoding="utf-8"))
text = "".join(sorted(c for c in chars if c.isprintable()))

out = root / "fonts" / "zcool-kuaile-subset.woff2"
opts = subset.Options()
opts.flavor = "woff2"
opts.layout_features = ["*"]
opts.name_IDs = ["*"]
opts.notdef_outline = True

font = subset.load_font(src, opts)
sub = subset.Subsetter(opts)
sub.populate(text=text)
sub.subset(font)
subset.save_font(font, str(out), opts)
print(f"{len(text)} 个字符 -> {out.relative_to(root)} ({out.stat().st_size / 1024:.1f} KB)")
