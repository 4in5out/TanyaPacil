"""
Lightweight pure-Python PDF 1.4 generator (zero external dependencies).
Generates clean, multi-page A4 PDF documents with Helvetica (prose/headings)
and Courier (code blocks) for indexed TanyaPacil resources.
"""

import re
import textwrap

PAGE_WIDTH = 595.28   # A4 width in pt
PAGE_HEIGHT = 841.89  # A4 height in pt
MARGIN_X = 48.0
MARGIN_TOP = 54.0
MARGIN_BOTTOM = 54.0

UNICODE_REPLACEMENTS = {
    '\u2014': '-',   # em dash
    '\u2013': '-',   # en dash
    '\u2012': '-',
    '\u2018': "'",   # left single quote
    '\u2019': "'",   # right single quote
    '\u201c': '"',   # left double quote
    '\u201d': '"',   # right double quote
    '\u2022': '-',   # bullet
    '\u2026': '...', # ellipsis
    '\u2192': '->',  # right arrow
    '\u2190': '<-',  # left arrow
    '\u21d2': '=>',  # double right arrow
    '\u00d7': 'x',   # multiplication
    '\u2264': '<=',  # <=
    '\u2265': '>=',  # >=
    '\u2260': '!=',  # !=
    '\u00b2': '^2',  # superscript 2
    '\u00b9': '^1',  # superscript 1
    '\u2070': '^0',  # superscript 0
    '\u207b': '-',   # superscript minus
    '\u2081': '1',
    '\u2080': '0',
    '\u2088': '8',
    '\u2297': '(x)', # circled times
    '\u200b': '',    # zero-width space
    '\u00a0': ' ',   # non-breaking space
    '\uf00c': '[OK]',
    '\uf00d': '[X]',
}


def _to_latin1(text: str) -> str:
    s = text or ''
    for src, dst in UNICODE_REPLACEMENTS.items():
        s = s.replace(src, dst)
    # Strip markdown bold/inline-code wrappers for clean PDF text
    return s.encode('latin-1', errors='replace').decode('latin-1')


def _pdf_escape(text: str) -> str:
    safe = _to_latin1(text)
    return safe.replace('\\', '\\\\').replace('(', '\\(').replace(')', '\\)')


def _strip_inline_md(text: str) -> str:
    text = re.sub(r'\*\*([^*]+)\*\*', r'\1', text)
    text = re.sub(r'`([^`]+)`', r'\1', text)
    return text


def _build_layout_lines(title: str, category: str, summary: str, content: str) -> list[tuple[str, float, float, str]]:
    """
    Convert markdown-like text into a flat list of render instructions:
    (font_key, font_size, line_height, text)
    font_key: 'F1' (Helvetica), 'F2' (Helvetica-Bold), 'F3' (Courier)
    """
    items: list[tuple[str, float, float, str]] = []

    # Document header
    for w in textwrap.wrap(_strip_inline_md(title), width=58) or [title]:
        items.append(('F2', 15.0, 20.0, w))
    if category:
        items.append(('F1', 9.5, 14.0, f'Category: {category}  |  TanyaPacil (Fasilkom UI)'))
    if summary:
        items.append(('F1', 5.0, 6.0, ''))
        for w in textwrap.wrap(_strip_inline_md(summary), width=88):
            items.append(('F1', 9.5, 13.5, w))
    items.append(('F1', 9.0, 12.0, '-' * 92))
    items.append(('F1', 6.0, 8.0, ''))

    normalized = (content or '').replace('\r\n', '\n').replace('\r', '\n')
    in_code = False

    for raw_line in normalized.split('\n'):
        stripped = raw_line.strip()

        if stripped.startswith('```'):
            in_code = not in_code
            items.append(('F1', 4.0, 5.0, ''))
            continue

        if in_code:
            # Preserve indentation inside code blocks; wrap only very long code lines
            expanded = raw_line.replace('\t', '    ')
            if not expanded:
                items.append(('F3', 8.5, 11.5, ''))
            else:
                while len(expanded) > 84:
                    items.append(('F3', 8.5, 11.5, expanded[:84]))
                    expanded = '    ' + expanded[84:]
                items.append(('F3', 8.5, 11.5, expanded))
            continue

        if not stripped:
            items.append(('F1', 5.0, 7.0, ''))
            continue

        if re.match(r'^---+$', stripped):
            items.append(('F1', 8.5, 12.0, '-' * 92))
            continue

        h_match = re.match(r'^(#{1,3})\s+(.+)$', stripped)
        if h_match:
            level = len(h_match.group(1))
            heading_text = _strip_inline_md(h_match.group(2))
            size = 13.0 if level == 1 else 11.5 if level == 2 else 10.5
            lh = size + 5.0
            items.append(('F1', 4.0, 6.0, ''))
            for w in textwrap.wrap(heading_text, width=72) or [heading_text]:
                items.append(('F2', size, lh, w))
            continue

        # Bullet or numbered line
        bullet_match = re.match(r'^([-*]|\d+\.)\s+(.+)$', stripped)
        if bullet_match:
            prefix = '-' if bullet_match.group(1) in ('-', '*') else bullet_match.group(1)
            body = _strip_inline_md(bullet_match.group(2))
            wrapped = textwrap.wrap(body, width=84) or [body]
            for idx, w in enumerate(wrapped):
                lead = f'  {prefix} ' if idx == 0 else '    '
                items.append(('F1', 9.8, 14.0, lead + w))
            continue

        # Bold label line (e.g. **Pertanyaan:** or **Kunci Jawaban & Pembahasan:**)
        if stripped.startswith('**') and stripped.endswith('**') and len(stripped) > 4:
            label = _strip_inline_md(stripped)
            for w in textwrap.wrap(label, width=84) or [label]:
                items.append(('F2', 9.8, 14.5, w))
            continue

        clean_para = _strip_inline_md(stripped)
        for w in textwrap.wrap(clean_para, width=88) or [clean_para]:
            items.append(('F1', 9.8, 14.0, w))

    return items


def generate_resource_pdf(
    title: str,
    content: str,
    category: str = '',
    summary: str = '',
) -> bytes:
    """Generate a valid, multi-page A4 PDF byte string for a resource."""
    layout_lines = _build_layout_lines(title, category, summary, content)

    # Paginate lines into A4 pages
    pages: list[list[tuple[str, float, float, str]]] = []
    current_page: list[tuple[str, float, float, str]] = []
    y = PAGE_HEIGHT - MARGIN_TOP

    for item in layout_lines:
        _, _, line_height, _ = item
        if y - line_height < MARGIN_BOTTOM and current_page:
            pages.append(current_page)
            current_page = []
            y = PAGE_HEIGHT - MARGIN_TOP
        current_page.append(item)
        y -= line_height

    if current_page or not pages:
        pages.append(current_page)

    total_pages = len(pages)

    # Build PDF objects:
    # 1: Catalog, 2: Pages, 3: Helvetica, 4: Helvetica-Bold, 5: Courier
    # Then for each page i: content stream obj & page obj
    objects: list[bytes] = []

    def add_obj(body: bytes) -> int:
        objects.append(body)
        return len(objects)

    catalog_id = add_obj(b'')  # placeholder 1
    pages_id = add_obj(b'')    # placeholder 2
    f1_id = add_obj(b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
    f2_id = add_obj(b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')
    f3_id = add_obj(b'<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>')

    page_obj_ids: list[int] = []

    for page_num, page_lines in enumerate(pages, start=1):
        stream_cmds: list[str] = []
        y_pos = PAGE_HEIGHT - MARGIN_TOP
        for font_key, font_size, line_height, line_text in page_lines:
            if line_text:
                escaped = _pdf_escape(line_text)
                stream_cmds.append(
                    f'BT /{font_key} {font_size:.1f} Tf 1 0 0 1 {MARGIN_X:.2f} {y_pos:.2f} Tm ({escaped}) Tj ET'
                )
            y_pos -= line_height

        # Footer page number
        footer_text = _pdf_escape(f'TanyaPacil  -  Page {page_num} of {total_pages}')
        stream_cmds.append(
            f'BT /F1 8.0 Tf 1 0 0 1 {MARGIN_X:.2f} 28.00 Tm ({footer_text}) Tj ET'
        )

        stream_bytes = ('\n'.join(stream_cmds) + '\n').encode('latin-1')
        content_obj = (
            f'<< /Length {len(stream_bytes)} >>\nstream\n'.encode('latin-1')
            + stream_bytes
            + b'endstream'
        )
        content_id = add_obj(content_obj)

        page_dict = (
            f'<< /Type /Page /Parent {pages_id} 0 R '
            f'/MediaBox [0 0 {PAGE_WIDTH:.2f} {PAGE_HEIGHT:.2f}] '
            f'/Resources << /Font << /F1 {f1_id} 0 R /F2 {f2_id} 0 R /F3 {f3_id} 0 R >> >> '
            f'/Contents {content_id} 0 R >>'
        ).encode('latin-1')
        page_id = add_obj(page_dict)
        page_obj_ids.append(page_id)

    kids_ref = ' '.join(f'{pid} 0 R' for pid in page_obj_ids)
    objects[catalog_id - 1] = f'<< /Type /Catalog /Pages {pages_id} 0 R >>'.encode('latin-1')
    objects[pages_id - 1] = f'<< /Type /Pages /Kids [{kids_ref}] /Count {len(page_obj_ids)} >>'.encode('latin-1')

    # Assemble PDF with accurate xref byte offsets
    out = bytearray(b'%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')
    offsets: list[int] = [0]

    for obj_num, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out.extend(f'{obj_num} 0 obj\n'.encode('latin-1'))
        out.extend(body)
        out.extend(b'\nendobj\n')

    xref_pos = len(out)
    out.extend(f'xref\n0 {len(objects) + 1}\n'.encode('latin-1'))
    out.extend(b'0000000000 65535 f \n')
    for off in offsets[1:]:
        out.extend(f'{off:010d} 00000 n \n'.encode('latin-1'))

    out.extend(
        f'trailer\n<< /Size {len(objects) + 1} /Root {catalog_id} 0 R >>\n'
        f'startxref\n{xref_pos}\n%%EOF\n'.encode('latin-1')
    )
    return bytes(out)
