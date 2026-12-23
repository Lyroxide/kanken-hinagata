# Fonts

The directories `mincho`, `gothic`, `title`, `sans` and `fallback` hold glyph outlines taken from the fonts below by
`tools/build_fonts.py`. They are modified versions in a format of this site, not installable fonts, and go by these generic names.
None of the source fonts declares a Reserved Font Name.

The packs `mincho`, `gothic`, `title` and `sans` are licensed under the SIL Open Font License 1.1, see [OFL.txt](OFL.txt).
The pack `fallback` is in the public domain (CC0 1.0). Text set in these fonts, such as the PDFs the site makes, is not
covered by the font licences.

| Pack | Source font | Version | Copyright | Licence |
| --- | --- | --- | --- | --- |
| `mincho` | [Noto Serif CJK JP](https://github.com/notofonts/noto-cjk) Regular | 2.003 | © 2017-2024 Adobe (http://www.adobe.com/). | OFL 1.1 |
| `mincho` (kana, 、。々, Latin letters, digits) | [Zen Old Mincho](https://github.com/googlefonts/zen-oldmincho) Regular | 1.500 | Copyright 2021 The Zen Old Mincho Project Authors | OFL 1.1 |
| `title` | [Noto Serif CJK JP](https://github.com/notofonts/noto-cjk) Black | 2.003 | © 2017-2024 Adobe (http://www.adobe.com/). | OFL 1.1 |
| `title` (kana, 、。々, Latin letters, digits) | [Zen Old Mincho](https://github.com/googlefonts/zen-oldmincho) Black | 1.500 | Copyright 2021 The Zen Old Mincho Project Authors | OFL 1.1 |
| `gothic` | [BIZ UDGothic](https://github.com/googlefonts/morisawa-biz-ud-gothic) Bold | 1.05 | Copyright 2022 The BIZ UDGothic Project Authors | OFL 1.1 |
| `sans` | [Roboto](https://github.com/googlefonts/roboto-classic) (variable, weight 400) | 3.015 | Copyright 2011 The Roboto Project Authors | OFL 1.1 |
| `fallback` | [Jigmo](https://kamichikoichi.github.io/jigmo/) (字雲), Jigmo2, Jigmo3 | 2025-09-12 | Koichi Kamichi; glyphs from [GlyphWiki](https://glyphwiki.org/) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |

Noto is a trademark of Google Inc., Roboto is a trademark of Google, BIZ UDGothic is a trademark of Morisawa Inc.

## Changes

- All: outlines scaled to 1000 units per em and rounded, cubic curves converted to quadratic ones, composite glyphs taken apart,
  hinting, kerning and all layout features dropped except the vertical forms, which are stored beside the horizontal ones.
- `mincho`, `title`: the digits are reduced to 94 %, raised and given equal widths; ― and — are drawn with the box-drawing line so that they
  join. `title` is limited to JIS X 0213 and the symbols of the exam.
- `sans`: only tabular digits, parentheses, × and the space. Parentheses are reduced by 9 % and × is enlarged by 25 %.
- `gothic`: — is drawn as ―.
- `fallback`: only ideographs that Noto Serif CJK JP lacks, their polygons simplified by at most 0.8 units, moved down by 7 units.
