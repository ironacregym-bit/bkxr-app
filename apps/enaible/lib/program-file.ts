export async function readProgramFile(file: File) {
  const isPdf = /\.pdf$/i.test(file.name);
  if (!isPdf && !/\.txt$/i.test(file.name)) throw new Error("Choose a .txt or .pdf file.");
  if (file.size > (isPdf ? 5_000_000 : 80_000)) throw new Error(isPdf ? "PDFs must be no larger than 5 MB." : "Text files must be no larger than 80 KB.");
  if (!isPdf) {
    const text = await file.text();
    if (!text.trim() || text.includes("\0") || text.length > 20000) throw new Error("The file must contain 1–20,000 characters of plain text.");
    return text;
  }

  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const loading = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false,
    maxImageSize: 0,
    stopAtErrors: true,
  });
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      (async () => {
        const document = await loading.promise;
        if (document.numPages > 30) throw new Error("PDFs must contain no more than 30 pages.");
        const pages: string[] = [];
        let length = 0;
        for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
          const page = await document.getPage(pageNumber);
          const content = await page.getTextContent();
          const text = content.items.map((item) => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join("");
          length += text.length + 1;
          page.cleanup();
          if (length > 20000) throw new Error("Extracted text exceeds the 20,000-character limit.");
          pages.push(text);
        }
        const text = pages.join("\n").trim();
        if (!text) throw new Error("No text could be extracted. Scanned or image-only PDFs are not supported.");
        return text;
      })(),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error("PDF extraction timed out.")), 30000);
      }),
    ]);
  } catch (error) {
    if (error instanceof Error && error.name === "PasswordException") throw new Error("Password-protected PDFs are not supported.");
    if (error instanceof Error && (error.message.startsWith("PDFs must") || error.message.startsWith("Extracted text") || error.message.startsWith("No text") || error.message === "PDF extraction timed out.")) throw error;
    throw new Error("Could not read the PDF. It may be invalid or encrypted.");
  } finally {
    if (timeout) clearTimeout(timeout);
    await loading.destroy();
  }
}
