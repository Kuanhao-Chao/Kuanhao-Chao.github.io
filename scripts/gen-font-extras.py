#!/usr/bin/env python3
"""Pack the few special characters this site uses (Ž, ℓ, ᵢ, …) into two small font files.

    pip install fonttools brotli
    python3 scripts/gen-font-extras.py

Each of these characters lives in its font's 'latin-ext' file, so one of them downloaded 83 KB.
`src/styles/fontExtras.css` lists the small files after the full ones and wins for the characters
it names; anything new still comes from the full file. `npm run audit:load` says when to run this
again. It reads the sources, so no build is needed.
"""
import re
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'src/assets/fonts'
FAMILIES = {
    'Inter Variable': 'inter',
    'Hanken Grotesk Variable': 'hanken-grotesk',
}


def ranges(css: str, name: str) -> set[int]:
    """The characters one of fontsource's files declares."""
    block = css[css.index(f'/* {name} */') :]
    listed = re.search(r'unicode-range:\s*([^;]+);', block)[1]
    found: set[int] = set()
    for part in listed.replace('U+', '').split(','):
        low, _, high = part.strip().partition('-')
        found.update(range(int(low, 16), int(high or low, 16) + 1))
    return found


used = {
    ord(c)
    for folder in ('content', 'pages', 'components', 'layouts', 'data', 'scripts')
    for path in (ROOT / 'src' / folder).rglob('*')
    if path.suffix in {'.md', '.mdx', '.astro', '.ts', '.js', '.mjs', '.json', '.yaml', '.yml'}
    for c in path.read_text(encoding='utf-8', errors='ignore')
    if ord(c) > 0xFF
}

rules = []
for family, slug in FAMILIES.items():
    package = ROOT / 'node_modules/@fontsource-variable' / slug
    css = (package / 'index.css').read_text()
    source = package / f'files/{slug}-latin-ext-wght-normal.woff2'
    extended = ranges(css, f'{slug}-latin-ext-wght-normal')
    main = set(TTFont(package / f'files/{slug}-latin-wght-normal.woff2').getBestCmap())
    listed = used & extended - main
    wanted = sorted(listed & set(TTFont(source).getBestCmap()))
    # Listed for the full file but missing from it (ᵀ): it was downloaded only to come up empty.
    absent = sorted(listed - set(wanted))
    options = subset.Options()
    options.flavor = 'woff2'
    options.layout_features = ['*']
    font = subset.load_font(str(source), options)
    worker = subset.Subsetter(options)
    worker.populate(unicodes=wanted)
    worker.subset(font)
    target = OUT / f'{slug}-extras.woff2'
    subset.save_font(font, str(target), options)
    print(f'{target.relative_to(ROOT)}: {len(wanted)} characters, {target.stat().st_size / 1024:.1f} KB')
    print('  ', ' '.join(chr(c) for c in wanted))
    rules.append(
        f"@font-face {{\n  font-family: '{family}';\n  font-style: normal;\n  font-display: swap;\n"
        f"  font-weight: 100 900;\n  src: url('../assets/fonts/{slug}-extras.woff2?no-inline') format('woff2-variations');\n"
        f"  unicode-range: {', '.join(f'U+{c:04X}' for c in wanted)};\n}}\n"
    )
    if absent:
        print('   from the system:', ' '.join(chr(c) for c in absent))
        rules.append(
            f"@font-face {{\n  font-family: '{family}';\n  font-weight: 100 900;\n"
            f"  src: local('Segoe UI'), local('Arial'), local('Roboto'), local('Liberation Sans'),\n"
            f"    local('DejaVu Sans');\n"
            f"  unicode-range: {', '.join(f'U+{c:04X}' for c in absent)};\n}}\n"
        )

(ROOT / 'src/styles/fontExtras.css').write_text(
    '/* Written by scripts/gen-font-extras.py. The special characters this site uses, in place of\n'
    "   each font's 83 KB extended file. */\n" + '\n'.join(rules)
)
