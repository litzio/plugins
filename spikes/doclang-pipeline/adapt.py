"""Read persisted DocLang and emit the existing PDF scorer's block shape."""
import argparse
from collections import Counter
import json
from pathlib import Path
import re

from defusedxml import ElementTree
from docling_core.transforms.deserializer.doclang import DocLangDocDeserializer
from docling_core.types.doc import ContentLayer, ListGroup, ListItem, PictureItem, TableItem, TextItem

KINDS = {
    "title": "heading", "section_header": "heading", "list_item": "list",
    "caption": "caption", "footnote": "footnote", "formula": "formula",
    "picture": "figure", "table": "table",
}


def box(prov, document, page_sizes):
    page = prov.page_no
    size = document.pages[page].size
    width, height = page_sizes[page - 1]
    rect = prov.bbox.to_top_left_origin(size.height)
    return {
        "page": page - 1, "x0": rect.l * width / size.width, "top": rect.t * height / size.height,
        "x1": rect.r * width / size.width, "bottom": rect.b * height / size.height,
    }


def adapt(xml, page_sizes, excluded_pages, media_root):
    root = ElementTree.fromstring(xml)
    document = DocLangDocDeserializer().deserialize_str(xml, media_root=media_root)
    blocks, excluded, unlocated_furniture = [], [], []
    layers = set(ContentLayer)
    for item, _ in document.iterate_items(with_groups=False, traverse_pictures=True, included_content_layers=layers):
        if not isinstance(item, (TextItem, PictureItem, TableItem)):
            continue
        label = item.label.value
        boxes = [box(p, document, page_sizes) for p in item.prov if p.page_no <= len(page_sizes)]
        if boxes and all(b["page"] + 1 in excluded_pages for b in boxes):
            continue
        if label in ("page_header", "page_footer"):
            excluded.extend({"kind": "margin", "label": label, "box": b, "text": item.text} for b in boxes)
            if not boxes:
                unlocated_furniture.append({"label": label, "text": item.text})
            continue
        text = getattr(item, "text", "")
        block = {
            "id": item.self_ref, "kind": KINDS.get(label, "paragraph"), "label": label,
            "text": text, "boxes": boxes, "page": boxes[0]["page"] if boxes else None,
        }
        if block["kind"] == "heading":
            block["level"] = getattr(item, "level", 1)
        if isinstance(item, ListItem):
            level, parent = 0, item.parent
            while parent is not None:
                node = parent.resolve(document)
                level += isinstance(node, ListGroup)
                parent = node.parent
            block["level"] = max(1, level)
            block["marker"] = item.marker.strip()
            if block["marker"] and not text.startswith(block["marker"]):
                block["text"] = f'{block["marker"]} {text}'
        if label == "footnote":
            marker = re.match(r"^\s*(\d+)\s*[.)]?\s+", text)
            if marker:
                block["text"] = f"[^{marker[1]}]: {text[marker.end():]}"
            else:
                # Keep the source text for review. The PDF writer requires a numeric note ID.
                block["kind"] = "paragraph"
        if isinstance(item, TableItem):
            cells = [
                dict(r0=c.start_row_offset_idx, r1=c.end_row_offset_idx,
                     c0=c.start_col_offset_idx, c1=c.end_col_offset_idx,
                     text=c.text, header=c.column_header, tokens=[dict(text=c.text)])
                for c in item.data.table_cells
            ]
            # Scorer authoring checks absolute column edges for inferred page joins.
            # Distinct negative sentinels disable geometry inference for these grids.
            block["grid"] = dict(rows=item.data.num_rows, cols=item.data.num_cols, cells=cells,
                                 colEdges=[-10 * (len(blocks) + 1)])
            rows = [[[] for _ in range(item.data.num_cols)] for _ in range(item.data.num_rows)]
            for cell in cells:
                rows[cell["r0"]][cell["c0"]].append(cell)
            header_rows = 0
            while header_rows < len(rows) and any(c["header"] for group in rows[header_rows] for c in group):
                header_rows += 1
            block["table"] = {"tokenRows": rows, "notes": [], "headerRows": header_rows}
        if isinstance(item, (TableItem, PictureItem)):
            block["captions"] = [c.cref for c in item.captions]
        if isinstance(item, PictureItem):
            block["image_present"] = item.image is not None
        blocks.append(block)
    return {
        "doclang": {"root": root.tag, "attributes": root.attrib, "tags": dict(Counter(e.tag for e in root.iter())),
                    "thread_ids": dict(Counter(e.get("thread_id") for e in root.iter("thread") if e.get("thread_id"))),
                    "internal_hrefs": sum(1 for e in root.iter("href") if e.get("uri", "").startswith("#")),
                    "embedded_images": sum(1 for e in root.iter("src") if e.get("uri", "").startswith("data:")),
                    "pages_with_provenance": sorted({p.page_no for item in [*document.texts, *document.tables, *document.pictures] for p in item.prov})},
        "pages": [{"width": w, "height": h} for w, h in page_sizes],
        "blocks": blocks, "excluded": excluded, "unlocatedFurniture": unlocated_furniture,
        "excludedPages": excluded_pages, "stats": {},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("doclang", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--baseline", type=Path, help="A result, used only for PDF page sizes and shared exclusion")
    args = parser.parse_args()
    baseline = json.loads(args.baseline.read_text(encoding="utf-8")) if args.baseline else {}
    sizes = [(p["width"], p["height"]) for p in baseline.get("pages", [])]
    result = adapt(args.doclang.read_text(encoding="utf-8"), sizes, baseline.get("excludedPages", []), args.doclang.parent)
    args.output.write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
