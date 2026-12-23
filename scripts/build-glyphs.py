"""Builds assets/glyphs.json: letter outlines for tutorial.svg.

SVG images cannot load fonts, so text is drawn as outlines. Run again only to
add characters. Needs fonttools and the variable fonts from Google Fonts
(both SIL Open Font License):

    python3 scripts/build-glyphs.py JetBrainsMono.ttf SourceSans3.ttf
"""
import json
import string
import sys
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

NAME = string.ascii_lowercase + string.digits + "-._~@/… "
TEXT = string.ascii_letters + string.digits + "-._~@/…*, "


def outlines(path, weight, characters):
    font = instantiateVariableFont(TTFont(path), {"wght": weight})
    scale = 1000 / font["head"].unitsPerEm
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    result = {}
    for character in characters:
        glyph = glyphs[cmap[ord(character)]]
        pen = SVGPathPen(glyphs, ntos=lambda value: str(round(value)))
        glyph.draw(TransformPen(pen, (scale, 0, 0, -scale, 0, 0)))
        result[character] = [round(glyph.width * scale), pen.getCommands()]
    return result


mono, sans = sys.argv[1:]
data = {
    "mono": outlines(mono, 700, NAME + "$"),
    "sans": outlines(sans, 400, TEXT),
    "bold": outlines(sans, 600, TEXT),
}
target = Path(__file__).parent.parent / "assets" / "glyphs.json"
target.write_text(json.dumps(data, ensure_ascii=False, indent=0) + "\n")
