import io
import unittest

import pypdfium2
from PIL import Image

from test_worker import Engine
from worker import InvoiceError, extract_invoice


def scanned_pdf(page_count):
    images = [Image.new("RGB", (200, 200), "white") for _ in range(page_count)]
    output = io.BytesIO()
    images[0].save(output, "PDF", save_all=True, append_images=images[1:])
    return output.getvalue()


class PdfTests(unittest.TestCase):
    def test_scanned_pdf_is_rendered_and_processed(self):
        result = extract_invoice(scanned_pdf(2), pypdfium2.PdfDocument, Engine)
        self.assertEqual(len(result["pages"]), 2)
        self.assertEqual(result["pages"][0]["lines"], ["Invoice", "123"])

    def test_six_page_pdf_is_rejected(self):
        with self.assertRaises(InvoiceError):
            extract_invoice(scanned_pdf(6), pypdfium2.PdfDocument, Engine)

    def test_invalid_pdf_is_rejected(self):
        with self.assertRaises(InvoiceError):
            extract_invoice(b"%PDF-corrupt", pypdfium2.PdfDocument, Engine)


if __name__ == "__main__":
    unittest.main()
