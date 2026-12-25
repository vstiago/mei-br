"""Gera ícones PNG da PWA/favicon e cartões Open Graph (1200x630) em `#0f6b6e`."""

from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from ecobr_kit.og_cards import OG_HEIGHT, OG_WIDTH
from PIL import Image, ImageDraw, ImageFont

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))
WEB_DIR = ROOT_DIR / "web"

FontKind = Literal["serif_bold", "sans_bold", "sans_regular"]
GroupKind = Literal["home", "dia_a_dia", "transicao", "estrategia_me"]
FontObject = ImageFont.FreeTypeFont | ImageFont.ImageFont

_FONT_CANDIDATES: dict[FontKind, tuple[str, ...]] = {
    "serif_bold": (
        "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSerifBold.ttf",
    ),
    "sans_bold": (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
    ),
    "sans_regular": (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSans.ttf",
    ),
}

_GROUP_PALETTES: dict[GroupKind, tuple[tuple[int, int, int], tuple[int, int, int]]] = {
    # (accent_bar_rgb, badge_text_rgb)
    "home": ((243, 179, 84), (253, 224, 148)),
    "dia_a_dia": ((74, 222, 128), (187, 247, 208)),
    "transicao": ((251, 191, 36), (254, 240, 138)),
    "estrategia_me": ((45, 212, 191), (153, 246, 228)),
}


@dataclass(frozen=True)
class OgCardSpec:
    """Metadados visuais para gerar um cartão Open Graph 1200x630."""

    slug: str
    headline: str
    description: str
    badge: str
    group: GroupKind
    path_label: str
    highlights: tuple[str, str, str]
    stat_eyebrow: str
    stat_value: str
    stat_caption: str
    stat_subnote: str


HOME_OG_SPEC = OgCardSpec(
    slug="home",
    headline="27 Calculadoras Gratuitas para MEI e ME",
    description=(
        "Hub gratuito e 100% offline: Raio-X 60s, CNAE Anexo XI, teto LC 238/2026, "
        "IRPF, Fator R, PGDAS-D, Importação NCM, XML 2027 e Radar PNCP."
    ),
    badge="27 FERRAMENTAS · 2026-2028",
    group="home",
    path_label="vstiago.github.io/mei-br/",
    highlights=("Privado (Sem CNPJ/CPF)", "100% Offline", "Cálculo em Centavo Exato"),
    stat_eyebrow="HUB COMPLETO",
    stat_value="27",
    stat_caption="Calculadoras MEI & ME",
    stat_subnote="LC 238/2026 + CGSN 198",
)


def _load_font(kind: FontKind, size: int) -> FontObject:
    for candidate in _FONT_CANDIDATES[kind]:
        font_path = Path(candidate)
        if font_path.is_file():
            return ImageFont.truetype(str(font_path), size=size)
    return ImageFont.load_default(size=size)


def _draw_spaced_centered_text(
    draw: ImageDraw.ImageDraw,
    center_x: float,
    center_y: float,
    text: str,
    font: FontObject,
    fill: tuple[int, int, int, int],
    tracking: float = 0.0,
) -> None:
    if tracking <= 0.0 or len(text) <= 1:
        bbox = draw.textbbox((0, 0), text, font=font)
        x = center_x - (bbox[0] + bbox[2]) / 2.0
        y = center_y - (bbox[1] + bbox[3]) / 2.0
        draw.text((x, y), text, font=font, fill=fill)
        return

    widths = [draw.textlength(ch, font=font) for ch in text]
    total_w = sum(widths) + tracking * (len(text) - 1)
    sample_bbox = draw.textbbox((0, 0), text, font=font)
    y = center_y - (sample_bbox[1] + sample_bbox[3]) / 2.0
    cursor_x = center_x - total_w / 2.0
    for ch, ch_w in zip(text, widths, strict=True):
        draw.text((cursor_x, y), ch, font=font, fill=fill)
        cursor_x += ch_w + tracking


def _render_icon_rgba(size: int, *, maskable: bool, full_bleed: bool) -> Image.Image:
    scale = 4 if size <= 64 else 2
    canvas_size = size * scale
    bg_rgba = (15, 107, 110, 255) if full_bleed else (0, 0, 0, 0)
    img = Image.new("RGBA", (canvas_size, canvas_size), bg_rgba)
    draw = ImageDraw.Draw(img)

    if not full_bleed:
        outer_radius = round(canvas_size * (26 / 128))
        draw.rounded_rectangle(
            (0, 0, canvas_size - 1, canvas_size - 1),
            radius=outer_radius,
            fill=(15, 107, 110, 255),
        )

    safe_scale = 0.72 if maskable else 1.0
    inset = round(canvas_size * (0.19 if maskable else (14 / 128)))
    inner_radius = round(canvas_size * (16 / 128 if maskable else (18 / 128)))
    stroke_w = max(2, round(canvas_size * (3 / 128)))
    border_rgba = (240, 211, 157, 145)
    overlay = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    odraw = ImageDraw.Draw(overlay)
    odraw.rounded_rectangle(
        (inset, inset, canvas_size - 1 - inset, canvas_size - 1 - inset),
        radius=inner_radius,
        outline=border_rgba,
        width=stroke_w,
    )
    img = Image.alpha_composite(img, overlay)
    draw = ImageDraw.Draw(img)

    mei_font = _load_font("serif_bold", max(10, round(canvas_size * 0.285 * safe_scale)))
    br_font = _load_font("sans_bold", max(8, round(canvas_size * 0.17 * safe_scale)))

    mid_x = canvas_size / 2.0
    mei_y = canvas_size * (0.425 if maskable else 0.41)
    br_y = canvas_size * (0.64 if maskable else 0.675)

    _draw_spaced_centered_text(
        draw,
        mid_x,
        mei_y,
        "MEI",
        mei_font,
        (255, 255, 255, 255),
    )
    _draw_spaced_centered_text(
        draw,
        mid_x,
        br_y,
        "BR",
        br_font,
        (243, 179, 84, 255),
        tracking=canvas_size * 0.025 * safe_scale,
    )
    return img.resize((size, size), resample=Image.Resampling.LANCZOS)


def generate_app_icons(icons_dir: Path) -> list[Path]:
    """Gera os 5 ícones PNG oficiais (favicon, Apple Touch, PWA 192/512 e maskable)."""
    icons_dir.mkdir(parents=True, exist_ok=True)
    outputs: list[Path] = []

    transparent_specs = (
        ("favicon-48.png", 48),
        ("icon-192.png", 192),
        ("icon-512.png", 512),
    )
    for filename, dim in transparent_specs:
        dest = icons_dir / filename
        _render_icon_rgba(dim, maskable=False, full_bleed=False).save(
            dest, format="PNG", optimize=True
        )
        outputs.append(dest)

    apple_dest = icons_dir / "apple-touch-icon.png"
    _render_icon_rgba(180, maskable=False, full_bleed=True).convert("RGB").save(
        apple_dest, format="PNG", optimize=True
    )
    outputs.append(apple_dest)

    maskable_dest = icons_dir / "icon-maskable-512.png"
    _render_icon_rgba(512, maskable=True, full_bleed=True).convert("RGB").save(
        maskable_dest, format="PNG", optimize=True
    )
    outputs.append(maskable_dest)

    return outputs


def generate_favicon_ico(dest: Path) -> Path:
    """Gera `favicon.ico` multi-resolução (16x16, 32x32 e 48x48)."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    master = _render_icon_rgba(256, maskable=False, full_bleed=False)
    master.save(dest, format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])
    return dest


def _wrap_text(
    draw: ImageDraw.ImageDraw,
    text: str,
    font: FontObject,
    max_width: float,
    max_lines: int,
    *,
    balance_two_lines: bool = False,
) -> list[str]:
    words = text.split()
    if not words:
        return []

    lines: list[str] = []
    current = ""
    for idx, word in enumerate(words):
        candidate = word if not current else f"{current} {word}"
        if draw.textlength(candidate, font=font) <= max_width or not current:
            current = candidate
            continue

        lines.append(current)
        if len(lines) == max_lines:
            remaining = " ".join([word, *words[idx + 1 :]]).strip()
            last = lines[-1]
            if remaining:
                while last and draw.textlength(f"{last}…", font=font) > max_width:
                    parts = last.rsplit(" ", 1)
                    last = last[:-1] if len(parts) == 1 else parts[0]
                lines[-1] = f"{last}…" if last else "…"
            return lines
        current = word

    if current:
        lines.append(current)

    if balance_two_lines and len(lines) == 2:
        l1_words = lines[0].split()
        l2_words = lines[1].split()
        if len(l2_words) == 1 and len(l1_words) >= 4:
            cand_l2 = f"{l1_words[-1]} {lines[1]}"
            if draw.textlength(cand_l2, font=font) <= max_width:
                lines = [" ".join(l1_words[:-1]), cand_l2]
    return lines


def render_og_card(spec: OgCardSpec) -> Image.Image:
    """Renderiza um cartão social Open Graph 1200x630 para o portal ou ferramenta."""
    top_rgb = (9, 69, 72)
    bot_rgb = (15, 107, 110)
    strip = Image.new("RGB", (1, OG_HEIGHT))
    strip_pixels: list[tuple[int, int, int]] = []
    for y in range(OG_HEIGHT):
        t = y / max(1, OG_HEIGHT - 1)
        strip_pixels.append(
            (
                round(top_rgb[0] + (bot_rgb[0] - top_rgb[0]) * t),
                round(top_rgb[1] + (bot_rgb[1] - top_rgb[1]) * t),
                round(top_rgb[2] + (bot_rgb[2] - top_rgb[2]) * t),
            )
        )
    strip.putdata(strip_pixels)
    base = strip.resize((OG_WIDTH, OG_HEIGHT), resample=Image.Resampling.BILINEAR).convert("RGBA")

    overlay = Image.new("RGBA", (OG_WIDTH, OG_HEIGHT), (0, 0, 0, 0))
    odraw = ImageDraw.Draw(overlay)

    # Decorative geometric rings on upper-right corner
    cx, cy = 1135, 78
    for radius, alpha in ((390, 14), (290, 18), (190, 24)):
        odraw.ellipse(
            (cx - radius, cy - radius, cx + radius, cy + radius),
            outline=(243, 179, 84, alpha),
            width=2,
        )

    # Outer editorial gold border
    odraw.rounded_rectangle(
        (26, 26, OG_WIDTH - 27, OG_HEIGHT - 27),
        radius=24,
        outline=(240, 211, 157, 78),
        width=2,
    )

    accent_rgb, badge_text_rgb = _GROUP_PALETTES[spec.group]

    # Top left bar accent & right category pill
    odraw.rounded_rectangle(
        (68, 148, 146, 154),
        radius=3,
        fill=(accent_rgb[0], accent_rgb[1], accent_rgb[2], 255),
    )

    badge_font = _load_font("sans_bold", 18)
    badge_text = spec.badge.upper()
    badge_w = odraw.textlength(badge_text, font=badge_font) + 32
    badge_x2 = 1132
    badge_x1 = badge_x2 - badge_w
    odraw.rounded_rectangle(
        (badge_x1, 64, badge_x2, 104),
        radius=20,
        fill=(accent_rgb[0], accent_rgb[1], accent_rgb[2], 32),
        outline=(accent_rgb[0], accent_rgb[1], accent_rgb[2], 145),
        width=2,
    )

    # Right KPI showcase card background
    panel_x1, panel_y1, panel_x2, panel_y2 = 796, 148, 1132, 502
    odraw.rounded_rectangle(
        (panel_x1, panel_y1, panel_x2, panel_y2),
        radius=22,
        fill=(7, 36, 23, 165),
        outline=(accent_rgb[0], accent_rgb[1], accent_rgb[2], 135),
        width=2,
    )
    odraw.rounded_rectangle(
        (panel_x1 + 24, panel_y1 + 18, panel_x2 - 24, panel_y1 + 24),
        radius=3,
        fill=(accent_rgb[0], accent_rgb[1], accent_rgb[2], 255),
    )
    odraw.line(
        (panel_x1 + 36, 396, panel_x2 - 36, 396),
        fill=(240, 211, 157, 68),
        width=1,
    )

    # Footer divider
    odraw.line((68, 534, 1132, 534), fill=(240, 211, 157, 65), width=1)

    img = Image.alpha_composite(base, overlay)
    mini_icon = _render_icon_rgba(56, maskable=False, full_bleed=False)
    img.paste(mini_icon, (68, 56), mini_icon)

    draw = ImageDraw.Draw(img)

    brand_font = _load_font("serif_bold", 30)
    path_font = _load_font("sans_regular", 18)
    draw.text((138, 54), "mei-br", font=brand_font, fill=(255, 255, 255, 255))
    draw.text((138, 91), spec.path_label, font=path_font, fill=(176, 224, 198, 255))

    _draw_spaced_centered_text(
        draw,
        (badge_x1 + badge_x2) / 2.0,
        84,
        badge_text,
        badge_font,
        (badge_text_rgb[0], badge_text_rgb[1], badge_text_rgb[2], 255),
    )

    # Left column: adaptive headline + description
    max_text_w = 696.0
    head_size = 44
    head_font = _load_font("sans_bold", head_size)
    head_lines = _wrap_text(
        draw,
        spec.headline,
        head_font,
        max_text_w,
        max_lines=3,
        balance_two_lines=True,
    )
    if len(head_lines) > 2:
        head_size = 38
        head_font = _load_font("sans_bold", head_size)
        head_lines = _wrap_text(
            draw,
            spec.headline,
            head_font,
            max_text_w,
            max_lines=3,
            balance_two_lines=True,
        )

    cursor_y = 172.0
    head_line_h = round(head_size * 1.18)
    for line in head_lines:
        draw.text((68, cursor_y), line, font=head_font, fill=(255, 255, 255, 255))
        cursor_y += head_line_h

    desc_font = _load_font("sans_regular", 22)
    desc_lines = _wrap_text(draw, spec.description, desc_font, max_text_w, max_lines=3)
    cursor_y += 18.0
    for line in desc_lines:
        draw.text((68, cursor_y), line, font=desc_font, fill=(217, 237, 226, 255))
        cursor_y += 32.0

    # Left column bottom: highlight pills bounded cleanly inside x <= 772
    chip_layer = Image.new("RGBA", (OG_WIDTH, OG_HEIGHT), (0, 0, 0, 0))
    cdraw = ImageDraw.Draw(chip_layer)
    chip_positions: list[tuple[float, float, str, FontObject]] = []
    chip_y1 = 462.0
    chip_y2 = 500.0
    chosen_font: FontObject = _load_font("sans_bold", 16)
    for font_sz in (16, 15, 14):
        cand_font = _load_font("sans_bold", font_sz)
        pad = 24.0 if font_sz >= 15 else 20.0
        total = 68.0
        for label in spec.highlights:
            total += cdraw.textlength(label, font=cand_font) + pad + 10.0
        if total - 10.0 <= 772.0:
            chosen_font = cand_font
            break
    chip_x = 68.0
    chip_pad = 24.0
    for label in spec.highlights:
        w = cdraw.textlength(label, font=chosen_font) + chip_pad
        if chip_x + w > 772.0:
            break
        cdraw.rounded_rectangle(
            (chip_x, chip_y1, chip_x + w, chip_y2),
            radius=19,
            fill=(255, 255, 255, 20),
            outline=(240, 211, 157, 92),
            width=1,
        )
        chip_positions.append((chip_x, chip_x + w, label, chosen_font))
        chip_x += w + 10.0

    img = Image.alpha_composite(img, chip_layer)
    draw = ImageDraw.Draw(img)
    for x1, x2, label, cfont in chip_positions:
        _draw_spaced_centered_text(
            draw,
            (x1 + x2) / 2.0,
            (chip_y1 + chip_y2) / 2.0,
            label,
            cfont,
            (244, 250, 246, 255),
        )

    # Right showcase KPI content (centered on rx = 964)
    rx = (panel_x1 + panel_x2) / 2.0
    eyebrow_font = _load_font("sans_bold", 15)
    _draw_spaced_centered_text(
        draw,
        rx,
        200.0,
        spec.stat_eyebrow.upper(),
        eyebrow_font,
        (badge_text_rgb[0], badge_text_rgb[1], badge_text_rgb[2], 255),
    )

    val_font = _load_font("sans_bold", 36)
    for val_sz in (64, 56, 48, 42, 36):
        cand = _load_font("sans_bold", val_sz)
        if draw.textlength(spec.stat_value, font=cand) <= 290.0:
            val_font = cand
            break
    _draw_spaced_centered_text(
        draw,
        rx,
        266.0,
        spec.stat_value,
        val_font,
        (accent_rgb[0], accent_rgb[1], accent_rgb[2], 255),
    )

    cap_font = _load_font("sans_bold", 21)
    cap_lines = _wrap_text(draw, spec.stat_caption, cap_font, 290.0, max_lines=2)
    cap_y = 332.0 if len(cap_lines) == 1 else 322.0
    for line in cap_lines:
        _draw_spaced_centered_text(draw, rx, cap_y, line, cap_font, (255, 255, 255, 255))
        cap_y += 28.0

    sub_font = _load_font("sans_regular", 16)
    sub_lines = _wrap_text(draw, spec.stat_subnote, sub_font, 288.0, max_lines=2)
    sub_y = 420.0 if len(sub_lines) == 1 else 414.0
    for line in sub_lines:
        _draw_spaced_centered_text(draw, rx, sub_y, line, sub_font, (196, 235, 235, 255))
        sub_y += 22.0

    micro_font = _load_font("sans_bold", 13)
    _draw_spaced_centered_text(
        draw,
        rx,
        476.0,
        "PRIVADO · 100% OFFLINE",
        micro_font,
        (165, 214, 214, 255),
    )

    # Footer row
    footer_left_font = _load_font("sans_regular", 19)
    footer_right_font = _load_font("sans_bold", 19)
    draw.text(
        (68, 554),
        "Gratuito · Código Aberto (MIT) · Sem Cadastro",
        font=footer_left_font,
        fill=(165, 214, 214, 255),
    )
    right_label = "Cálculo Oficial · Centavo Exato"
    right_w = draw.textlength(right_label, font=footer_right_font)
    draw.text(
        (1132.0 - right_w, 554),
        right_label,
        font=footer_right_font,
        fill=(243, 179, 84, 255),
    )

    return img.convert("RGB")


def generate_og_images(og_dir: Path, specs: Sequence[OgCardSpec]) -> list[Path]:
    """Gera todos os arquivos PNG 1200x630 em `og_dir`."""
    og_dir.mkdir(parents=True, exist_ok=True)
    written: list[Path] = []
    for spec in specs:
        dest = og_dir / f"{spec.slug}.png"
        render_og_card(spec).save(dest, format="PNG", optimize=True)
        written.append(dest)
    return written


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Gera ícones PNG, favicon.ico e todos os 27 cartões OG em web/."
    )
    parser.add_argument(
        "--write-static",
        action="store_true",
        help="Escreve os ícones em web/icons/, web/favicon.ico e os 27 OG cards em web/og/.",
    )
    args = parser.parse_args()

    if args.write_static:
        from scripts.build_web_pages import build_og_specs

        icons = generate_app_icons(WEB_DIR / "icons")
        fav = generate_favicon_ico(WEB_DIR / "favicon.ico")
        og = generate_og_images(WEB_DIR / "og", build_og_specs())
        print(f"OK: gerados {len(icons)} ícones, {fav.name} e {len(og)} cartões OG em web/.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
