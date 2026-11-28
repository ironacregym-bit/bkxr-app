const fs = require("node:fs");
const path = require("node:path");

const source = require.resolve("pdfjs-dist/build/pdf.worker.min.mjs");
const destination = path.join(__dirname, "..", "public", "pdf.worker.min.mjs");
fs.mkdirSync(path.dirname(destination), { recursive: true });
fs.copyFileSync(source, destination);
