"""Local, review-only OCR for bounded PDF invoices."""

import argparse
import json
import math
import sys
from pathlib import Path

MAX_BYTES = 10_000_000
MAX_PAGES = 5
MAX_PAGE_PIXELS = 20_000_000
MAX_TEXT_CHARS = 100_000


class InvoiceError(Exception):
    pass


def read_invoice(path):
    with path.open("rb") as source:
        content = source.read(MAX_BYTES + 1)
    if len(content) > MAX_BYTES:
        raise InvoiceError("Invoice exceeds the 10 MB limit.")
    if not content.startswith(b"%PDF-"):
        raise InvoiceError("Invoice must be a PDF.")
    return content


def extract_invoice(content, make_document, make_engine):
    if len(content) > MAX_BYTES:
        raise InvoiceError("Invoice exceeds the 10 MB limit.")
    if not content.startswith(b"%PDF-"):
        raise InvoiceError("Invoice must be a PDF.")

    try:
        document = make_document(content)
    except Exception as error:
        raise InvoiceError("Invoice PDF is invalid or encrypted.") from error

    try:
        page_count = len(document)
        if not 1 <= page_count <= MAX_PAGES:
            raise InvoiceError("Invoice must contain between 1 and 5 pages.")
        engine = make_engine()
        pages = []
        total_chars = 0
        for index in range(page_count):
            page = document[index]
            try:
                width, height = page.get_size()
                if (not math.isfinite(width) or not math.isfinite(height) or
                        width <= 0 or height <= 0 or width * height * 4 > MAX_PAGE_PIXELS):
                    raise InvoiceError("Invoice page dimensions exceed the processing limit.")
                bitmap = page.render(scale=2)
                try:
                    image = bitmap.to_pil().convert("RGB")
                    results = engine.predict(input=image_to_array(image))
                finally:
                    bitmap.close()
                if len(results) != 1:
                    raise InvoiceError("OCR did not return exactly one page result.")
                result = results[0].json
                recognized = result.get("res", {}).get("rec_texts")
                if not isinstance(recognized, list) or not all(isinstance(line, str) for line in recognized):
                    raise InvoiceError("OCR returned an invalid result.")
                total_chars += sum(len(line) for line in recognized)
                if total_chars > MAX_TEXT_CHARS:
                    raise InvoiceError("OCR output exceeds the processing limit.")
                pages.append({"page": index + 1, "lines": recognized})
            finally:
                page.close()
        return {"pages": pages}
    finally:
        document.close()


def image_to_array(image):
    import numpy

    return numpy.asarray(image)


def main():
    parser = argparse.ArgumentParser(description="Extract untrusted text from a PDF invoice.")
    parser.add_argument("invoice", type=Path)
    args = parser.parse_args()
    try:
        content = read_invoice(args.invoice)
        import pypdfium2
        from paddleocr import PaddleOCR

        result = extract_invoice(
            content,
            pypdfium2.PdfDocument,
            lambda: PaddleOCR(
                text_detection_model_name="PP-OCRv5_mobile_det",
                text_recognition_model_name="PP-OCRv5_mobile_rec",
                use_doc_orientation_classify=False,
                use_doc_unwarping=False,
                use_textline_orientation=False,
                device="cpu",
            ),
        )
        print(json.dumps(result, ensure_ascii=False))
    except (InvoiceError, OSError) as error:
        print(str(error), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
