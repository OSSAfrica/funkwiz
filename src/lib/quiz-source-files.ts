const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_FILE_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_TEXT = 24_000;
const MAX_PDF_PAGES = 50;
const MAX_ARCHIVE_EXPANDED_BYTES = 30 * 1024 * 1024;

export async function extractSourceFiles(files: File[]): Promise<string> {
  if (!files.length) return "";
  if (files.length > 10)
    throw new Error("Choose up to 10 source files at a time.");
  if (
    files.reduce((total, file) => total + file.size, 0) > MAX_TOTAL_FILE_BYTES
  )
    throw new Error("The selected files exceed the 20 MB total limit.");

  const sections: string[] = [];
  for (const file of files) {
    if (file.size > MAX_FILE_BYTES)
      throw new Error(`${file.name} is larger than the 10 MB per-file limit.`);
    const extension = file.name.split(".").at(-1)?.toLowerCase();
    let text: string;

    if (["txt", "md", "csv", "tsv"].includes(extension ?? "")) {
      text = await file.text();
    } else if (extension === "docx") {
      await checkOfficeArchive(file);
      const mammoth = await import("mammoth");
      const result = await mammoth.default.extractRawText({
        arrayBuffer: await file.arrayBuffer(),
      });
      text = result.value;
    } else if (extension === "pdf") {
      text = await extractPdfText(file);
    } else if (["xlsx", "xls"].includes(extension ?? "")) {
      if (extension === "xlsx") await checkOfficeArchive(file);
      const XLSX = await import("xlsx");
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
      text = workbook.SheetNames.map((sheetName) => {
        const sheet = workbook.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
          header: 1,
          raw: false,
          blankrows: false,
        });
        return `Sheet: ${sheetName}\n${rows
          .map((row) => row.map((cell) => String(cell ?? "")).join("\t"))
          .join("\n")}`;
      }).join("\n\n");
    } else {
      throw new Error(
        `${file.name} is not a supported source. Use PDF, DOCX, XLSX, XLS, CSV, TSV, TXT, or MD.`,
      );
    }

    const cleaned = text.replace(/\u0000/g, "").trim();
    if (!cleaned)
      throw new Error(
        `No selectable text was found in ${file.name}. Scanned PDFs need OCR first.`,
      );
    sections.push(`Source file: ${file.name}\n${cleaned}`);
    if (sections.join("\n\n").length > MAX_TOTAL_TEXT)
      throw new Error(
        "Extracted source text exceeds 24,000 characters. Use fewer or shorter files.",
      );
  }

  return sections.join("\n\n");
}

async function checkOfficeArchive(file: File) {
  const JSZip = (await import("jszip")).default;
  const archive = await JSZip.loadAsync(await file.arrayBuffer(), {
    checkCRC32: false,
  });
  const entries = Object.values(archive.files).filter((entry) => !entry.dir);
  if (entries.length > 500)
    throw new Error(`${file.name} contains too many internal files.`);
  const expandedBytes = entries.reduce(
    (total, entry) =>
      total +
      ((entry as typeof entry & { _data?: { uncompressedSize?: number } })._data
        ?.uncompressedSize ?? 0),
    0,
  );
  if (expandedBytes > MAX_ARCHIVE_EXPANDED_BYTES)
    throw new Error(`${file.name} expands beyond the 30 MB safety limit.`);
}

async function extractPdfText(file: File): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  const workerModule = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;
  const loadingTask = pdfjs.getDocument({
    data: await file.arrayBuffer(),
  });
  const document = await loadingTask.promise;

  if (document.numPages > MAX_PDF_PAGES) {
    await loadingTask.destroy();
    throw new Error(`${file.name} has more than ${MAX_PDF_PAGES} pages.`);
  }

  const pages: string[] = [];
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    pages.push(
      content.items.map((item) => ("str" in item ? item.str : "")).join(" "),
    );
  }
  await loadingTask.destroy();
  return pages.join("\n");
}

export async function prepareImageSource(file: File) {
  if (file.size > MAX_FILE_BYTES)
    throw new Error(`${file.name} is larger than the 10 MB per-file limit.`);
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw new Error(`${file.name} must be a JPEG, PNG, or WebP image.`);

  const bitmap = await createImageBitmap(file);
  const maxDimension = 1600;
  const scale = Math.min(
    1,
    maxDimension / Math.max(bitmap.width, bitmap.height),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error(`Could not read ${file.name}.`);
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (value) =>
        value
          ? resolve(value)
          : reject(new Error(`Could not compress ${file.name}.`)),
      "image/jpeg",
      0.78,
    ),
  );
  if (blob.size > 1_000_000)
    throw new Error(
      `${file.name} is too detailed to send. Try a smaller image.`,
    );

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });

  return {
    name: file.name,
    mimeType: "image/jpeg" as const,
    data: dataUrl.slice(dataUrl.indexOf(",") + 1),
  };
}
