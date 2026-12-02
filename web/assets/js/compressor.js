import * as pdfjsLib from "../vendor/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "../vendor/pdf.worker.min.mjs",
  import.meta.url
).href;

export const TARGET_BYTES = 1 * 1024 * 1024;
export const SAFE_TARGET = 980 * 1024;
export const MAX_INPUT_BYTES = 80 * 1024 * 1024;
export const MAX_FILES = 5;

export const IMAGE_EXTS = new Set([
  ".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff", ".gif",
]);
export const PDF_EXTS = new Set([".pdf"]);

const A4_WIDTH = 595.0;
const A4_HEIGHT = 842.0;
const MAX_PAGE_SIDE = 2000.0;

export function formatSize(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function getExt(filename) {
  const idx = filename.lastIndexOf(".");
  return idx >= 0 ? filename.slice(idx).toLowerCase() : "";
}

export function getStem(filename) {
  const idx = filename.lastIndexOf(".");
  const stem = idx > 0 ? filename.slice(0, idx) : filename;
  return stem || "archivo";
}

export function supportedExtension(filename) {
  const ext = getExt(filename);
  return IMAGE_EXTS.has(ext) || PDF_EXTS.has(ext);
}

export function compressedFilename(stem, ext, combined = false) {
  const cleanExt = ext.startsWith(".") ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
  if (combined) return `${stem}_combinado_comprimido.pdf`;
  return `${stem}_comprimido${cleanExt}`;
}

function makeResult(bytes, filename, originalSize, opts = {}) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return {
    data,
    filename,
    originalSize,
    finalSize: data.byteLength,
    alreadyOk: Boolean(opts.alreadyOk),
    converted: Boolean(opts.converted),
    underLimit: data.byteLength <= TARGET_BYTES,
    note: opts.note || "",
  };
}

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("No se pudo abrir la imagen."));
    };
    img.src = url;
  });
}

function canvasToBytes(canvas, mime, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("No se pudo generar la imagen comprimida."));
          return;
        }
        blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
      },
      mime,
      quality
    );
  });
}

function drawToCanvas(img, maxSide, opaqueWhite, grayscale = false) {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  let w = srcW;
  let h = srcH;
  if (maxSide && Math.max(w, h) > maxSide) {
    const scale = maxSide / Math.max(w, h);
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
  }
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (opaqueWhite) {
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, w, h);
  }
  if (grayscale) ctx.filter = "grayscale(1)";
  ctx.drawImage(img, 0, 0, w, h);
  return canvas;
}

function hasUsefulAlpha(img) {
  const w = Math.min(256, img.naturalWidth || img.width || 1);
  const h = Math.min(256, img.naturalHeight || img.height || 1);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 250) return true;
  }
  return false;
}

async function encodeImageUnderLimit(img, mime, opaqueWhite) {
  const maxSides = [null, 2560, 1920, 1600, 1280, 1024, 800, 640, 480];
  let best = await canvasToBytes(drawToCanvas(img, null, opaqueWhite), mime, 0.8);

  for (const maxSide of maxSides) {
    const canvas = drawToCanvas(img, maxSide, opaqueWhite);
    let lo = 16;
    let hi = 88;
    let found = null;
    while (lo <= hi) {
      const q = Math.floor((lo + hi) / 2);
      const bytes = await canvasToBytes(canvas, mime, q / 100);
      if (bytes.byteLength < best.byteLength) best = bytes;
      if (bytes.byteLength <= SAFE_TARGET) {
        found = bytes;
        lo = q + 1;
      } else {
        hi = q - 1;
      }
    }
    if (found) return { bytes: found, ok: true };
  }
  return { bytes: best, ok: best.byteLength <= TARGET_BYTES };
}

async function compressImageFile(file, onProgress) {
  const ext = getExt(file.name);
  const stem = getStem(file.name);
  const originalBytes = new Uint8Array(await file.arrayBuffer());

  if (originalBytes.byteLength <= TARGET_BYTES) {
    return makeResult(
      originalBytes,
      compressedFilename(stem, ext),
      originalBytes.byteLength,
      { alreadyOk: true }
    );
  }

  onProgress?.(25, "Optimizando imagen…");
  const img = await loadImage(file);
  const prefersAlpha =
    (ext === ".png" || ext === ".webp" || ext === ".gif") && hasUsefulAlpha(img);

  const candidates = [];
  if (prefersAlpha) {
    candidates.push({ outExt: ".webp", mime: "image/webp", opaqueWhite: false });
  }
  if (ext === ".jpg" || ext === ".jpeg") {
    candidates.push({ outExt: ".jpg", mime: "image/jpeg", opaqueWhite: true });
    candidates.push({ outExt: ".webp", mime: "image/webp", opaqueWhite: true });
  } else {
    candidates.push({ outExt: ".webp", mime: "image/webp", opaqueWhite: !prefersAlpha });
    candidates.push({ outExt: ".jpg", mime: "image/jpeg", opaqueWhite: true });
  }

  let best = null;
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    onProgress?.(35 + i * 25, "Ajustando calidad y tamaño…");
    const { bytes, ok } = await encodeImageUnderLimit(img, c.mime, c.opaqueWhite);
    const outName = compressedFilename(stem, c.outExt);
    if (!best || bytes.byteLength < best.bytes.byteLength) {
      best = { bytes, outName };
    }
    if (ok) {
      const converted = getExt(best.outName) !== ext;
      return makeResult(bytes, best.outName, originalBytes.byteLength, {
        converted,
        note: converted ? "Se cambió el formato para llegar a 1 MB." : "",
      });
    }
  }

  const converted = getExt(best.outName) !== ext;
  return makeResult(best.bytes, best.outName, originalBytes.byteLength, {
    converted,
    note: "No se pudo bajar de 1 MB sin perder demasiado. Se entrega la versión más liviana.",
  });
}

async function imageFileToJpegPage(file) {
  const img = await loadImage(file);
  const canvas = drawToCanvas(img, MAX_PAGE_SIDE, true);
  const jpegBytes = await canvasToBytes(canvas, "image/jpeg", 0.92);

  let pageW = canvas.width;
  let pageH = canvas.height;
  if (pageW > A4_WIDTH * 2 || pageH > A4_HEIGHT * 2) {
    const fit = Math.min(A4_WIDTH / pageW, A4_HEIGHT / pageH);
    pageW *= fit;
    pageH *= fit;
  }
  return { jpegBytes, pageW, pageH };
}

async function mergeFilesToPdf(files, onProgress) {
  const { PDFDocument } = window.PDFLib;
  const outDoc = await PDFDocument.create();

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const ext = getExt(file.name);
    onProgress?.(
      Math.round(((i + 1) / files.length) * 30),
      `Uniendo archivo ${i + 1} de ${files.length}…`
    );

    if (PDF_EXTS.has(ext)) {
      const srcBytes = new Uint8Array(await file.arrayBuffer());
      const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
      const copied = await outDoc.copyPages(srcDoc, srcDoc.getPageIndices());
      copied.forEach((p) => outDoc.addPage(p));
    } else if (IMAGE_EXTS.has(ext)) {
      const { jpegBytes, pageW, pageH } = await imageFileToJpegPage(file);
      const jpg = await outDoc.embedJpg(jpegBytes);
      const page = outDoc.addPage([pageW, pageH]);
      page.drawImage(jpg, { x: 0, y: 0, width: pageW, height: pageH });
    } else {
      throw new Error(`Formato no soportado: ${file.name}`);
    }
  }

  return await outDoc.save({ useObjectStreams: true });
}

async function rasterizePdf(pdfBytes, dpi, quality, grayscale, onStepProgress) {
  const { PDFDocument } = window.PDFLib;
  const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice() });
  const pdf = await loadingTask.promise;
  const outDoc = await PDFDocument.create();
  const scale = dpi / 72;

  try {
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      onStepProgress?.(pageNum, pdf.numPages);
      const page = await pdf.getPage(pageNum);
      const origViewport = page.getViewport({ scale: 1 });
      const renderViewport = page.getViewport({ scale });

      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(renderViewport.width));
      canvas.height = Math.max(1, Math.round(renderViewport.height));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport: renderViewport }).promise;

      let exportCanvas = canvas;
      if (grayscale) {
        exportCanvas = document.createElement("canvas");
        exportCanvas.width = canvas.width;
        exportCanvas.height = canvas.height;
        const gctx = exportCanvas.getContext("2d");
        gctx.filter = "grayscale(1)";
        gctx.drawImage(canvas, 0, 0);
      }

      const jpgBytes = await canvasToBytes(exportCanvas, "image/jpeg", quality / 100);
      const jpgImage = await outDoc.embedJpg(jpgBytes);
      const outPage = outDoc.addPage([origViewport.width, origViewport.height]);
      outPage.drawImage(jpgImage, {
        x: 0,
        y: 0,
        width: origViewport.width,
        height: origViewport.height,
      });
    }
    return await outDoc.save({ useObjectStreams: true });
  } finally {
    await pdf.destroy();
  }
}

async function compressPdfBytes(pdfBytes, stem, originalSize, combined, onProgress) {
  const { PDFDocument } = window.PDFLib;
  const outName = compressedFilename(stem, ".pdf", combined);

  if (originalSize <= TARGET_BYTES && !combined) {
    return makeResult(pdfBytes, outName, originalSize, { alreadyOk: true });
  }
  if (combined && pdfBytes.byteLength <= TARGET_BYTES) {
    return makeResult(pdfBytes, outName, originalSize, { alreadyOk: false });
  }

  onProgress?.(35, "Optimizando estructura del PDF…");
  let best = pdfBytes;
  try {
    const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
    const lossless = await doc.save({ useObjectStreams: true });
    if (lossless.byteLength < best.byteLength) best = lossless;
    if (lossless.byteLength <= TARGET_BYTES) {
      return makeResult(lossless, outName, originalSize);
    }
  } catch (_) {
    // Continuar con rasterización por pdf.js si pdf-lib no pudo reempaquetar directo.
  }

  const plans = [
    [130, 78, false],
    [110, 70, false],
    [96, 62, false],
    [84, 52, false],
    [72, 42, false],
    [64, 34, false],
    [56, 28, true],
    [48, 22, true],
    [40, 18, true],
  ];

  for (let idx = 0; idx < plans.length; idx++) {
    const [dpi, quality, gray] = plans[idx];
    const basePct = 40 + Math.round((idx / plans.length) * 55);
    const rebuilt = await rasterizePdf(best, dpi, quality, gray, (p, total) => {
      onProgress?.(basePct, `Ajustando PDF (${dpi} dpi · página ${p}/${total})…`);
    });
    if (rebuilt.byteLength < best.byteLength) best = rebuilt;
    if (rebuilt.byteLength <= SAFE_TARGET) {
      return makeResult(rebuilt, outName, originalSize, {
        note: "El PDF se reconstruyó con menor resolución para entrar en 1 MB.",
      });
    }
  }

  return makeResult(best, outName, originalSize, {
    note: "No se pudo bajar de 1 MB. Se entrega la versión más liviana posible.",
  });
}

export async function compressUploads(files, onProgress) {
  if (!files || !files.length) throw new Error("No hay archivos para procesar.");
  if (files.length > MAX_FILES) throw new Error(`Máximo ${MAX_FILES} archivos por vez.`);

  for (const file of files) {
    if (!supportedExtension(file.name)) {
      throw new Error(`Formato no soportado: ${file.name}`);
    }
    if (file.size > MAX_INPUT_BYTES) {
      throw new Error(
        `${file.name} pesa ${formatSize(file.size)}. El máximo es ${formatSize(MAX_INPUT_BYTES)}.`
      );
    }
  }

  if (files.length === 1) {
    const file = files[0];
    if (PDF_EXTS.has(getExt(file.name))) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      return await compressPdfBytes(bytes, getStem(file.name), bytes.byteLength, false, onProgress);
    }
    return await compressImageFile(file, onProgress);
  }

  const totalOriginal = files.reduce((acc, f) => acc + f.size, 0);
  const stem = getStem(files[0].name);
  const merged = await mergeFilesToPdf(files, onProgress);
  const result = await compressPdfBytes(merged, stem, totalOriginal, true, onProgress);
  result.note = result.note
    ? `Se unieron ${files.length} archivos. ${result.note}`
    : `Se unieron ${files.length} archivos en un PDF.`;
  return result;
}
