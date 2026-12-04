# Invoice OCR prototype

This is a local, synthetic-data-only PaddleOCR prototype. It is not connected
to the EnAIble portal, Cloud Storage, Firestore, a queue or email. It has no
authentication, tenant isolation, malware scanning, retention or production
deployment configuration. Do not use it with customer documents.
The installed PaddleOCR models have not yet been verified end to end: the
model download failed during local validation.

The command reads one PDF (maximum 10,000,000 bytes and five pages), rasterizes
each page and returns recognized text. OCR output is untrusted and may be
wrong; it does not identify invoice fields or approve invoices. PaddleOCR may
download its models on first use and writes its model cache outside this
directory. Review package and model licences and supply-chain security before
deployment.

## Local test

Use Python 3.11 in a virtual environment:

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -r apps\enaible-ocr\requirements.txt
.\.venv\Scripts\python -m unittest discover -s apps\enaible-ocr -p "test_*.py"
.\.venv\Scripts\python apps\enaible-ocr\worker.py path\to\synthetic-invoice.pdf
```

The result contains page numbers and recognized lines. Output is sensitive
if the document is sensitive: do not put it in logs or send it to external
services. OCR does not extract structured invoice fields by itself.

## Planned Google Cloud setup

Do not deploy the prototype directly as a web endpoint. The remaining pipeline
must be implemented and security-reviewed before processing real documents.

1. Select the GCP project, enable billing, and verify the locations of the
   existing Firestore database and every service. London (`europe-west2`) is
   preferred; Firestore's existing location may require a separate migration.
2. Create a private regional Cloud Storage bucket with public access prevented
   and least-privilege service identities. Google encrypts storage at rest by
   default; review key management, backup, access and data-processing terms.
3. Implement authenticated tenant-scoped batch uploads and quarantine/scan
   before processing, enforce the five-page and 10 MB limits, and reserve the
   free monthly 1,000-invoice allowance atomically per organisation.
4. Build a private, authenticated Cloud Run worker and reliable queue with
   bounded retries, idempotency, job status and restricted network access.
   Pre-provision verified model files; avoid runtime downloads in production.
5. Add deterministic field mapping, evidence and manual review. Save only
   approved records to tenant-scoped Firestore and provide safe CSV downloads.
6. Configure a verified SMTP sender for notifications containing only a
   sign-in link, not invoice contents. Implement failure handling and retries.
7. Implement and verify retention/deletion, tenant-isolation tests and
   operational monitoring before processing customer data. Paid master lists
   and Google Sheets are deferred until billing is specified.
