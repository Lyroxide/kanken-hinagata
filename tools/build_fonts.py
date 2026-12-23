#!/usr/bin/env python3
# /// script
# requires-python = ">=3.11"
# dependencies = ["fonttools>=4.60"]
# ///
"""Builds the font packs of the site: public/fonts/<font>/index.json and public/fonts/<font>/<n>.bin.

    uv run tools/build_fonts.py                               all packs, sources in tools/fonts-src
    uv run tools/build_fonts.py --src DIR --src DIR           sources in other directories
    uv run tools/build_fonts.py --only title --only sans      some packs

Source files, looked up by name in the --src directories (default: tools/fonts-src, then /usr/share/fonts/noto-cjk):
    NotoSerifCJK-Regular.ttc, NotoSerifCJK-Black.ttc          https://github.com/notofonts/noto-cjk/releases (Serif 2.003)
    ZenOldMincho-Regular.ttf, ZenOldMincho-Black.ttf          https://github.com/google/fonts/tree/main/ofl/zenoldmincho
    BIZUDGothic-Bold.ttf                                      https://github.com/google/fonts/tree/main/ofl/bizudgothic
    Roboto[wdth,wght].ttf                                     https://github.com/google/fonts/tree/main/ofl/roboto
    Jigmo.ttf, Jigmo2.ttf, Jigmo3.ttf                         https://kamichikoichi.github.io/jigmo/

A pack is one font cut into chunks that the site downloads when a character of theirs is needed.
Each chunk <n>.bin is a raw deflate stream of
    uint16  number of glyphs
    per glyph, 8 bytes:
        uint32  key: bits 0–20 code point, bits 21–29 variation selector (0 none, 1–16 U+FE00…, 17–256 U+E0100…),
                bit 31 set for the vertical form
        uint16  horizontal advance, 1000 units per em
        uint16  length of the outline in bytes, 0 for an empty glyph
    the outlines, one after another
with big-endian numbers. An outline is a TrueType `glyf` simple glyph without instructions.
The em box of a full-width glyph is x 0…1000, y −120…880 in every pack.

index.json:
    sizes     number of characters in chunk 0, 1, 2, …
    chars     the characters in chunk order: comma-separated runs "gap" or "gap+more", base 36. A run starts `gap` after
              the code point following the previous run (negative: before it) and has `more` further characters.
    variants  base + selector sequences whose glyph differs from the base's, in chunk order after `chars`
    defaults  variation selectors mapped to runs of bases for which the default glyph is the correct variant
    advances  horizontal advances other than 1000: {"537": runs, …}
"""
import argparse
import gc
import json
import subprocess
import sys
import zlib
from collections.abc import Iterable
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import NamedTuple

from fontTools.misc.roundTools import otRound
from fontTools.pens.areaPen import AreaPen
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SRC = [ROOT / 'tools/fonts-src', Path('/usr/share/fonts/noto-cjk')]

CURVE_ERROR = 1.0
POLYGON_ERROR = 0.8  # Jigmo draws its curves as polygons with needlessly many points


def chars(first: int, last: int) -> str:
    return ''.join(map(chr, range(first, last + 1)))


ASCII = chars(0x20, 0x7E)
KANA = chars(0x3041, 0x3096) + chars(0x309B, 0x309F) + chars(0x30A0, 0x30FF)
CIRCLED = chars(0x2460, 0x2473) + chars(0x3251, 0x325F) + chars(0x32B1, 0x32BF)
PARENTHESISED = chars(0x3220, 0x3229)
FULLWIDTH = chars(0xFF01, 0xFF5E)
PUNCTUATION = '　、。・々〆〇〈〉《》「」『』【】〔〕〖〗〜〱〲〳〴〵‐–—―…‥“”‘’※×÷±＝≠∞°′″〒'
SYMBOLS = '←↑→↓↔⇒⇔○●◎◯□■△▲▽▼◇◆☆★─━│┃┌┏┐┓└┗┘┛├┝┠┣┤┥┨┫┬┯┰┳┴┷┸┻┼┿╂╋╌╎┄┆'
EXAM_KANJI = (
    '一二三四五六七八九十次傍線部分読音訓漢字国答記意味的確表語後選熟問適切入解説対類義同故事成諺中文章直波書取'
    '別紙用欄検定日年月氏名級不許複製模試験標準題度第回枚目使送注例当新旧現代仮違設番号認間合計点配満受者案常異遣択採得見本健勝'
)
TITLE_CORE = '　第回模試験問題標準解答漢検一級準年度月日０１２３４５６７８９〔〕（）・見本'
CORE = ASCII + KANA + FULLWIDTH + PUNCTUATION + SYMBOLS + CIRCLED + PARENTHESISED + EXAM_KANJI

KANJI = json.loads((ROOT / 'src/data/kanji.json').read_text(encoding='utf-8'))
MINCHO_CHUNKS_PER_LEVEL = {'jouyou': 13, 'jun1': 7, '1': 20}


class GlyphKey(NamedTuple):
    codepoint: int
    selector: int = 0


@dataclass(frozen=True)
class Placement:
    """Where a glyph goes in the 1000-unit em: p × scale + (dx, dy)."""

    scale: float = 1.0
    dx: float = 0.0
    dy: float = 0.0


class Source:
    """A font file with outlines and advances scaled to 1000 units per em."""

    def __init__(self, path: Path, axes: dict[str, float] | None = None, dy: float = 0.0, polygon_error: float = 0.0):
        self.font = TTFont(path, fontNumber=0 if path.suffix == '.ttc' else -1, lazy=axes is None)
        if axes:
            instantiateVariableFont(self.font, axes, inplace=True)
        self.scale = 1000 / self.font['head'].unitsPerEm
        self.dy = dy
        self.polygon_error = polygon_error
        self.cmap: dict[int, str] = self.font.getBestCmap()
        self.glyphs = self.font.getGlyphSet()
        self.vertical = self._vertical_forms()

    def _vertical_forms(self) -> dict[str, str]:
        forms: dict[str, str] = {}
        if 'GSUB' not in self.font:
            return forms
        table = self.font['GSUB'].table
        for tag in ('vert', 'vrt2'):
            for record in table.FeatureList.FeatureRecord:
                if record.FeatureTag != tag:
                    continue
                for index in record.Feature.LookupListIndex:
                    for subtable in table.LookupList.Lookup[index].SubTable:
                        subtable = getattr(subtable, 'ExtSubTable', subtable)
                        for glyph, form in getattr(subtable, 'mapping', {}).items():
                            forms.setdefault(glyph, form)
        return forms

    def variants(self) -> dict[GlyphKey, str]:
        """(base, selector) → glyph name, only where it is not the glyph of the base."""
        return {
            GlyphKey(base, selector): glyph
            for table in self.font['cmap'].tables
            if table.format == 14
            for selector, pairs in table.uvsDict.items()
            for base, glyph in pairs
            if glyph and glyph != self.cmap.get(base)
        }

    def advance(self, glyph: str) -> float:
        return self.font['hmtx'][glyph][0] * self.scale

    def outline(self, glyph: str, place: Placement) -> bytes:
        recording = DecomposingRecordingPen(self.glyphs)
        self.glyphs[glyph].draw(recording)
        scale = self.scale * place.scale
        transform = (scale, 0, 0, scale, place.dx, place.dy + self.dy * place.scale)
        # TrueType outlines run clockwise (negative area), PostScript ones mostly the other way round
        area = AreaPen()
        recording.replay(area)
        reverse = area.value > 0
        pen = TTGlyphPen(None)
        if self.polygon_error:
            for contour in polygons(recording.value, transform):
                points = simplify(contour, self.polygon_error)
                draw_polygon(pen, points[::-1] if reverse else points)
        else:
            recording.replay(TransformPen(Cu2QuPen(pen, CURVE_ERROR, reverse_direction=reverse), transform))
        shape = pen.glyph(dropImpliedOnCurves=True)
        return shape.compile(None) if shape.numberOfContours else b''


Point = tuple[float, float]


def polygons(commands: list, transform: tuple) -> Iterable[list[Point]]:
    xx, _, _, yy, dx, dy = transform
    contour: list[Point] = []
    for operator, points in commands:
        if operator in ('moveTo', 'lineTo'):
            contour += [(x * xx + dx, y * yy + dy) for x, y in points]
        elif operator == 'closePath':
            yield contour
            contour = []
        else:
            raise ValueError(f'expected a polygon, found {operator}')


def simplify(contour: list[Point], error: float) -> list[Point]:
    """Ramer–Douglas–Peucker on a closed polygon, split at the point farthest from its first one."""
    x0, y0 = contour[0]
    far = max(range(len(contour)), key=lambda i: (contour[i][0] - x0) ** 2 + (contour[i][1] - y0) ** 2)
    ring = [*contour, contour[0]]
    keep = {0, far}
    pending = [(0, far), (far, len(contour))]
    while pending:
        a, b = pending.pop()
        (ax, ay), (bx, by) = ring[a], ring[b]
        length = ((bx - ax) ** 2 + (by - ay) ** 2) ** 0.5 or 1.0
        worst, at = error, 0
        for i in range(a + 1, b):
            distance = abs((bx - ax) * (ring[i][1] - ay) - (by - ay) * (ring[i][0] - ax)) / length
            if distance > worst:
                worst, at = distance, i
        if at:
            keep.add(at)
            pending += [(a, at), (at, b)]
    return [contour[i] for i in sorted(keep)]


def draw_polygon(pen: TTGlyphPen, contour: list[Point]) -> None:
    rounded = [(otRound(x), otRound(y)) for x, y in contour]
    points = [p for i, p in enumerate(rounded) if p != rounded[i - 1]]
    if len(points) < 3:
        return
    pen.moveTo(points[0])
    for point in points[1:]:
        pen.lineTo(point)
    pen.closePath()


source_dirs: list[Path] = []


def find(name: str) -> Path:
    for directory in source_dirs:
        if (directory / name).is_file():
            return directory / name
    sys.exit(f'{name} not found in {", ".join(map(str, source_dirs))}; see the top of {__file__}')


@cache
def source(name: str) -> Source:
    match name:
        case 'roboto':
            return Source(find('Roboto[wdth,wght].ttf'), axes={'wdth': 100, 'wght': 400})
        case 'Jigmo.ttf' | 'Jigmo2.ttf' | 'Jigmo3.ttf':
            # Its ideographs sit 7 units higher than Noto's
            return Source(find(name), dy=-7, polygon_error=POLYGON_ERROR)
        case _:
            return Source(find(name))


@dataclass(frozen=True)
class Glyph:
    source: str
    name: str
    vertical: str | None = None
    place: Placement = Placement()
    advance: float | None = None

    def width(self) -> int:
        return otRound(source(self.source).advance(self.name) if self.advance is None else self.advance)


def glyph(source_name: str, code: int, place: Placement = Placement(), advance: float | None = None) -> Glyph | None:
    font = source(source_name)
    name = font.cmap.get(code)
    return name and Glyph(source_name, name, font.vertical.get(name), place, advance)


def exam_digit(source_name: str, digit: str, advance: int) -> Glyph:
    """The exam's digits (秀英明朝) are 692 units high, stand 44 above the baseline and are 537 wide; these are 738 high on it."""
    scale = 692 / 738
    width = source(source_name).advance(source(source_name).cmap[ord(digit)])
    return glyph(source_name, ord(digit), Placement(scale, (advance - width * scale) / 2, 44), advance)


def mincho_glyph(noto: str, zen: str, code: int) -> Glyph | None:
    char = chr(code)
    if '0' <= char <= '9':
        return exam_digit(zen, char, 537)
    if '０' <= char <= '９':
        return exam_digit(zen, chr(code - 0xFF10 + 0x30), 1000)
    if char in '―—':
        # Noto's dash leaves gaps in ――; its box-drawing lines are the same stroke over the whole em
        horizontal, vertical = source(noto).cmap[0x2500], source(noto).cmap[0x2502]
        return Glyph(noto, horizontal, vertical)
    latin = code < 0x7F or 0xFF21 <= code <= 0xFF5A and char.isalpha()
    kana = 0x3041 <= code <= 0x30FF and char != '・' or 0xFF66 <= code <= 0xFF9F
    if latin or kana or char in '、。，．々':
        return glyph(zen, code) or glyph(noto, code)
    return glyph(noto, code)


def gothic_glyph(code: int) -> Glyph | None:
    return glyph('BIZUDGothic-Bold.ttf', 0x2015 if code == 0x2014 else code)


def sans_glyph(code: int) -> Glyph | None:
    if chr(code).isdigit():
        return glyph('roboto', code, advance=555)
    if chr(code) in '()':
        return glyph('roboto', code, Placement(0.91, 14, 78))
    if chr(code) == '×':
        scale = 1.25
        return glyph('roboto', code, Placement(scale, 330 - 259 * scale, 346 - 307 * scale), 660)
    return glyph('roboto', code)


def fallback_glyph(code: int) -> Glyph | None:
    for name in ('Jigmo.ttf', 'Jigmo2.ttf', 'Jigmo3.ttf'):
        if found := glyph(name, code):
            return found
    return None


def is_ideograph(code: int) -> bool:
    return 0x3400 <= code <= 0x9FFF or 0xF900 <= code <= 0xFAFF or 0x20000 <= code <= 0x3FFFF


def in_jisx0213(code: int) -> bool:
    try:
        return bool(chr(code).encode('euc_jis_2004'))
    except UnicodeEncodeError:
        return False


def jisx0208_level(code: int) -> int | None:
    try:
        encoded = chr(code).encode('euc_jp')
    except UnicodeEncodeError:
        return None
    row = encoded[0] - 0xA0
    if len(encoded) != 2 or row < 16:
        return None
    return 1 if row < 48 else 2


@dataclass(frozen=True)
class Tier:
    """Characters of similar frequency, in code point order."""

    chunk_size: int
    codes: list[int]


def tiers(available: set[int], cores: list[str], rare: int, chunks_per_level: dict[str, int] | None) -> list[Tier]:
    """Group exam characters by level. Keep the sparse, unassigned characters in smaller chunks."""
    left = set(available)
    out: list[Tier] = []

    def add(chunk_size: int, wanted: Iterable[int]) -> None:
        codes = sorted(left.intersection(wanted))
        left.difference_update(codes)
        if codes:
            out.append(Tier(chunk_size or len(codes), codes))

    for core in cores:
        add(0, map(ord, core))
    for level in ('jouyou', 'jun1', '1'):
        codes = left.intersection(map(ord, KANJI['levels'][level]))
        count = chunks_per_level[level] if chunks_per_level else None
        add((len(codes) + count - 1) // count if count else 128, codes)
    add(32, map(ord, KANJI['variants']))
    add(rare, [c for c in left if jisx0208_level(c) == 1])
    add(rare, [c for c in left if jisx0208_level(c) == 2])
    add(2 * rare, [c for c in left if in_jisx0213(c)])
    add(64, list(left))
    return out


@dataclass(frozen=True)
class Pack:
    glyphs: dict[GlyphKey, Glyph]
    chunks: list[list[GlyphKey]]
    defaults: dict[int, list[int]]


def make_pack(pick, codes: Iterable[int], cores: list[str], rare: int = 16, variants_of: str | None = None,
              *, chunks_per_level: dict[str, int] | None = None) -> Pack:
    glyphs = {GlyphKey(code): found for code in codes if (found := pick(code))}
    chunks = [
        [GlyphKey(code) for code in tier.codes[i : i + tier.chunk_size]]
        for tier in tiers({key.codepoint for key in glyphs}, cores, rare, chunks_per_level)
        for i in range(0, len(tier.codes), tier.chunk_size)
    ]
    defaults = {}
    if variants_of:
        variants = {key: Glyph(variants_of, name) for key, name in sorted(source(variants_of).variants().items())}
        for table in source(variants_of).font['cmap'].tables:
            if table.format == 14:
                for selector, pairs in table.uvsDict.items():
                    bases = [base for base, _ in pairs if GlyphKey(base, selector) not in variants and GlyphKey(base) in glyphs]
                    if bases:
                        defaults[selector] = sorted(bases)
        glyphs |= variants
        keys = list(variants)
        chunks += [keys[i : i + 32] for i in range(0, len(keys), 32)]
    return Pack(glyphs, chunks, defaults)


def mincho() -> Pack:
    noto, zen = 'NotoSerifCJK-Regular.ttc', 'ZenOldMincho-Regular.ttf'
    sample = subprocess.check_output([
        'node', '--input-type=module', '-e',
        'import {samplePaper} from "./src/data/sample.ts"; process.stdout.write(JSON.stringify(samplePaper))',
    ], cwd=ROOT, encoding='utf-8')
    return make_pack(lambda code: mincho_glyph(noto, zen, code), source(noto).cmap, [CORE, sample], rare=32,
                     variants_of=noto, chunks_per_level=MINCHO_CHUNKS_PER_LEVEL)


def gothic() -> Pack:
    biz = 'BIZUDGothic-Bold.ttf'
    return make_pack(gothic_glyph, source(biz).cmap, [CORE], variants_of=biz)


def title() -> Pack:
    noto, zen = 'NotoSerifCJK-Black.ttc', 'ZenOldMincho-Black.ttf'
    core = set(map(ord, CORE))
    codes = [code for code in source(noto).cmap if code in core or in_jisx0213(code)]
    return make_pack(lambda code: mincho_glyph(noto, zen, code), codes, [TITLE_CORE, CORE])


def sans() -> Pack:
    return make_pack(sans_glyph, map(ord, ' ()0123456789×'), [CORE])


def fallback() -> Pack:
    known = source('NotoSerifCJK-Regular.ttc').cmap
    codes = {code for n in ('Jigmo.ttf', 'Jigmo2.ttf', 'Jigmo3.ttf') for code in source(n).cmap}
    return make_pack(fallback_glyph, [c for c in codes if is_ideograph(c) and c not in known], [])


PACKS = {'mincho': mincho, 'gothic': gothic, 'title': title, 'sans': sans, 'fallback': fallback}


def key_number(key: GlyphKey, vertical: bool) -> int:
    selector = key.selector
    slot = 0 if not selector else selector - 0xFE00 + 1 if selector < 0xFE10 else selector - 0xE0100 + 17
    return key.codepoint | slot << 21 | vertical << 31


def base36(value: int) -> str:
    digits = ''
    rest = abs(value)
    while rest or not digits:
        rest, digit = divmod(rest, 36)
        digits = '0123456789abcdefghijklmnopqrstuvwxyz'[digit] + digits
    return ('-' if value < 0 else '') + digits


def encode_runs(codes: Iterable[int]) -> str:
    runs: list[list[int]] = []
    for code in codes:
        if runs and code == runs[-1][1] + 1:
            runs[-1][1] = code
        else:
            runs.append([code, code])
    out = []
    following = 0
    for first, last in runs:
        out.append(base36(first - following) + (f'+{base36(last - first)}' if last > first else ''))
        following = last + 1
    return ','.join(out)


def deflate(data: bytes) -> bytes:
    compressor = zlib.compressobj(9, zlib.DEFLATED, -15)
    return compressor.compress(data) + compressor.flush()


def write_chunk(path: Path, glyphs: Iterable[tuple[GlyphKey, Glyph]]) -> int:
    records, outlines = [], []
    for key, g in glyphs:
        font = source(g.source)
        for name, vertical in ((g.name, False), (g.vertical, True)):
            if not name:
                continue
            outline = font.outline(name, g.place)
            records.append(
                key_number(key, vertical).to_bytes(4, 'big') + g.width().to_bytes(2, 'big') + len(outline).to_bytes(2, 'big')
            )
            outlines.append(outline)
    data = deflate(len(records).to_bytes(2, 'big') + b''.join(records) + b''.join(outlines))
    path.write_bytes(data)
    return len(data)


def make_index(pack: Pack) -> dict:
    keys = [key for chunk in pack.chunks for key in chunk]
    by_advance: dict[int, list[int]] = {}
    for (code, selector), g in sorted(pack.glyphs.items()):
        if g.width() != 1000:
            if selector:
                sys.exit(f'U+{code:X} U+{selector:X} is not one em wide')
            by_advance.setdefault(g.width(), []).append(code)
    defaults = {str(selector): encode_runs(bases) for selector, bases in pack.defaults.items()}
    return {
        'sizes': [len(chunk) for chunk in pack.chunks],
        'chars': encode_runs(code for code, selector in keys if not selector),
        'variants': ''.join(chr(code) + chr(selector) for code, selector in keys if selector),
        **({'defaults': defaults} if defaults else {}),
        'advances': {str(width): encode_runs(codes) for width, codes in sorted(by_advance.items())},
    }


def build_pack(name: str, out: Path) -> None:
    if out.is_symlink() or (out.exists() and not out.is_dir()):
        raise FileExistsError(f'Expected a font pack directory: {out}')
    pack = PACKS[name]()
    index = json.dumps(make_index(pack), ensure_ascii=False, separators=(',', ':'))
    with TemporaryDirectory(dir=out.parent, prefix=f'.{name}-') as temp:
        staged = Path(temp) / name
        staged.mkdir()
        (staged / 'index.json').write_text(index, encoding='utf-8')
        sizes = [
            write_chunk(staged / f'{n}.bin', ((key, pack.glyphs[key]) for key in chunk))
            for n, chunk in enumerate(pack.chunks)
        ]
        previous = Path(temp) / 'previous'
        try:
            if out.exists():
                out.rename(previous)
            staged.rename(out)
        finally:
            if not out.exists() and previous.exists():
                previous.rename(out)
    packed_index = len(zlib.compress(index.encode()))
    print(
        f'{name}: {len(pack.glyphs)} characters in {len(sizes)} chunks, {sum(sizes) / 1e6:.2f} MB; '
        f'chunk 0 {sizes[0] / 1000:.0f} KB, index {packed_index / 1000:.0f} KB gzipped',
        flush=True,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description='Builds public/fonts; see the top of this file.')
    parser.add_argument('--src', type=Path, action='append', help='directory with source fonts, repeatable')
    parser.add_argument('--out', type=Path, default=ROOT / 'public/fonts')
    parser.add_argument('--only', choices=PACKS, action='append', help='build this pack only, repeatable')
    args = parser.parse_args()
    source_dirs[:] = args.src or DEFAULT_SRC
    args.out.mkdir(parents=True, exist_ok=True)
    for name in args.only or PACKS:
        build_pack(name, args.out / name)
        source.cache_clear()
        gc.collect()


if __name__ == '__main__':
    main()
