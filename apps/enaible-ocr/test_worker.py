import unittest
from unittest.mock import patch

from worker import InvoiceError, MAX_BYTES, MAX_TEXT_CHARS, extract_invoice


class Bitmap:
    def __init__(self):
        self.closed = False

    def to_pil(self):
        return self

    def convert(self, mode):
        return self

    def close(self):
        self.closed = True


class Page:
    def __init__(self, size=(100, 100)):
        self.size = size
        self.bitmap = Bitmap()
        self.closed = False

    def get_size(self):
        return self.size

    def render(self, scale):
        return self.bitmap

    def close(self):
        self.closed = True


class Document:
    def __init__(self, count=1, size=(100, 100)):
        self.pages = [Page(size) for _ in range(count)]
        self.closed = False

    def __len__(self):
        return len(self.pages)

    def __getitem__(self, index):
        return self.pages[index]

    def close(self):
        self.closed = True


class Result:
    def __init__(self, lines):
        self.json = {"res": {"rec_texts": lines}}


class Engine:
    def __init__(self, lines=None):
        self.lines = lines if lines is not None else ["Invoice", "123"]

    def predict(self, input):
        return [Result(self.lines)]


class WorkerTests(unittest.TestCase):
    def process(self, document, engine=None, content=b"%PDF-example"):
        with patch("worker.image_to_array", return_value="image"):
            return extract_invoice(content, lambda _: document, lambda: engine or Engine())

    def test_extracts_each_page_and_closes_resources(self):
        document = Document(count=2)
        result = self.process(document)
        self.assertEqual(result["pages"], [
            {"page": 1, "lines": ["Invoice", "123"]},
            {"page": 2, "lines": ["Invoice", "123"]},
        ])
        self.assertTrue(document.closed)
        self.assertTrue(all(page.closed and page.bitmap.closed for page in document.pages))

    def test_rejects_invalid_or_oversized_input(self):
        for content in [b"not a pdf", b"%PDF-" + b"x" * MAX_BYTES]:
            with self.subTest(length=len(content)), self.assertRaises(InvoiceError):
                self.process(Document(), content=content)

    def test_rejects_too_many_pages_before_creating_engine(self):
        document = Document(count=6)
        with self.assertRaises(InvoiceError):
            extract_invoice(b"%PDF-x", lambda _: document, lambda: self.fail("engine initialized"))
        self.assertTrue(document.closed)

    def test_rejects_oversized_page_and_closes_document(self):
        for size in [(3000, 3000), (float("nan"), 100)]:
            document = Document(size=size)
            with self.subTest(size=size), self.assertRaises(InvoiceError):
                self.process(document)
            self.assertTrue(document.closed)
            self.assertTrue(document.pages[0].closed)

    def test_rejects_unexpected_or_oversized_output(self):
        for lines in [["x" * (MAX_TEXT_CHARS + 1)], ["ok", 1]]:
            document = Document()
            with self.subTest(lines=len(lines)), self.assertRaises(InvoiceError):
                self.process(document, Engine(lines))
            self.assertTrue(document.closed)
            self.assertTrue(document.pages[0].bitmap.closed)


if __name__ == "__main__":
    unittest.main()
