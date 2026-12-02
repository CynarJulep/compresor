import {
  IMAGE_EXTS,
  MAX_FILES,
  MAX_INPUT_BYTES,
  TARGET_BYTES,
  compressUploads,
  formatSize,
  getExt,
  supportedExtension,
} from "./compressor.js";

const state = {
  files: [],
  processing: false,
  result: null,
  downloadUrl: null,
  alert: "",
};

const els = {
  stepTitle: document.getElementById("step-title"),
  stepHelp: document.getElementById("step-help"),
  stepDots: document.getElementById("step-dots"),
  alerts: document.getElementById("alerts"),
  wizardBody: document.getElementById("wizard-body"),
  dropzone: document.getElementById("dropzone"),
  fileInput: document.getElementById("file-input"),
  fileList: document.getElementById("file-list"),
  listActions: document.getElementById("list-actions"),
  btnClearAll: document.getElementById("btn-clear-all"),
  progressBox: document.getElementById("progress-box"),
  progressBarFill: document.getElementById("progress-bar-fill"),
  progressText: document.getElementById("progress-text"),
  resultBox: document.getElementById("result-box"),
  metricsLine: document.getElementById("metrics-line"),
  resultNote: document.getElementById("result-note"),
  colAction: document.getElementById("col-action"),
  btnCompress: document.getElementById("btn-compress"),
  btnDownload: document.getElementById("btn-download"),
  btnRestart: document.getElementById("btn-restart"),
  explainer: document.getElementById("explainer"),
};

function shortName(name, maxLen = 44) {
  if (name.length <= maxLen) return name;
  const ext = getExt(name);
  const keep = Math.max(12, maxLen - ext.length - 1);
  return `${name.slice(0, keep)}…${ext}`;
}

function revokeDownload() {
  if (state.downloadUrl) {
    URL.revokeObjectURL(state.downloadUrl);
    state.downloadUrl = null;
  }
}

function addFiles(incoming) {
  if (state.processing) return;
  revokeDownload();
  state.result = null;
  state.alert = "";

  const existingKeys = new Set(state.files.map((f) => `${f.name}:${f.size}`));
  const rejected = [];

  for (const file of incoming) {
    if (!supportedExtension(file.name)) {
      rejected.push(`Formato no soportado: ${file.name}`);
      continue;
    }
    if (file.size > MAX_INPUT_BYTES) {
      rejected.push(`${file.name} supera el máximo de ${formatSize(MAX_INPUT_BYTES)}.`);
      continue;
    }
    const key = `${file.name}:${file.size}`;
    if (existingKeys.has(key)) continue;
    if (state.files.length >= MAX_FILES) {
      rejected.push(`Máximo ${MAX_FILES} archivos por vez.`);
      break;
    }
    existingKeys.add(key);
    state.files.push(file);
  }

  if (rejected.length) state.alert = rejected[0];
  render();
}

function removeFile(index) {
  if (state.processing) return;
  revokeDownload();
  state.result = null;
  state.alert = "";
  state.files.splice(index, 1);
  render();
}

function clearAll() {
  if (state.processing) return;
  revokeDownload();
  state.files = [];
  state.result = null;
  state.alert = "";
  els.fileInput.value = "";
  render();
}

function currentStep() {
  if (!state.files.length) return 1;
  if (state.result) return 3;
  return 2;
}

function render() {
  const step = currentStep();
  const n = state.files.length;

  if (step === 1) {
    els.stepTitle.textContent = "Subí los archivos";
    els.stepHelp.textContent = "Hasta 5 · PDF o imágenes";
  } else if (step === 2) {
    els.stepTitle.textContent = n <= 1 ? "Comprimí" : "Uní y comprimí";
    els.stepHelp.textContent =
      n <= 1 ? "Tocá el botón de la derecha." : `${n} archivos → un PDF bajo 1 MB.`;
  } else {
    els.stepTitle.textContent = "Descargá";
    els.stepHelp.textContent = "Listo para el trámite.";
  }

  Array.from(els.stepDots.children).forEach((dot, idx) => {
    const pos = idx + 1;
    dot.className = pos < step ? "done" : pos === step ? "current" : "";
  });

  els.alerts.hidden = !state.alert;
  els.alerts.textContent = state.alert;

  const showDropzone = step < 3 && n < MAX_FILES && !state.processing;
  els.dropzone.hidden = !showDropzone;

  els.fileList.hidden = n === 0;
  els.fileList.innerHTML = "";
  state.files.forEach((file, idx) => {
    const li = document.createElement("li");
    li.className = "file-item";

    const icon = document.createElement("img");
    icon.className = "file-item-icon";
    icon.alt = "";
    icon.src = IMAGE_EXTS.has(getExt(file.name))
      ? "assets/icons/image.png"
      : "assets/icons/document.png";

    const body = document.createElement("div");
    body.className = "file-item-body";
    const nameEl = document.createElement("span");
    nameEl.className = "file-item-name";
    nameEl.textContent = shortName(file.name);
    const metaEl = document.createElement("span");
    metaEl.className = "file-item-meta";
    metaEl.textContent = formatSize(file.size);
    body.append(nameEl, metaEl);

    li.append(icon, body);

    if (step < 3 && !state.processing) {
      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "file-remove";
      rm.textContent = "×";
      rm.title = `Quitar ${file.name}`;
      rm.setAttribute("aria-label", `Quitar ${file.name}`);
      rm.addEventListener("click", () => removeFile(idx));
      li.append(rm);
    }

    els.fileList.append(li);
  });

  els.listActions.hidden = !(n > 0 && step < 3 && !state.processing);
  els.progressBox.hidden = !state.processing;

  const showSidebar = step >= 2;
  els.wizardBody.classList.toggle("with-sidebar", showSidebar);
  els.colAction.hidden = !showSidebar;

  els.btnCompress.hidden = step !== 2;
  els.btnCompress.disabled = state.processing;
  els.btnCompress.textContent = n <= 1 ? "Comprimir" : "Unir y comprimir";

  if (step === 3 && state.result) {
    const r = state.result;
    els.resultBox.hidden = false;
    const saved = Math.max(0, r.originalSize - r.finalSize);

    els.metricsLine.innerHTML = "";
    const addMetric = (label, value, ok = false) => {
      const span = document.createElement("span");
      span.textContent = label + " ";
      const strong = document.createElement("strong");
      strong.textContent = value;
      if (ok) strong.className = "badge-ok";
      span.append(strong);
      els.metricsLine.append(span);
    };
    addMetric("Original", formatSize(r.originalSize));
    addMetric("Resultado", formatSize(r.finalSize), r.underLimit);
    addMetric("Techo", formatSize(TARGET_BYTES));

    if (r.alreadyOk) {
      els.resultNote.textContent = "Ya estaba bajo 1 MB. Se entrega como versión comprimida.";
    } else if (r.underLimit) {
      els.resultNote.textContent = r.note || `Ahorro: ${formatSize(saved)}.`;
    } else {
      els.resultNote.textContent =
        r.note || "Quedó por encima de 1 MB; se entrega lo más liviano posible.";
    }

    els.btnDownload.hidden = false;
    els.btnDownload.href = state.downloadUrl;
    els.btnDownload.download = r.filename;
    els.btnRestart.hidden = false;
  } else {
    els.resultBox.hidden = true;
    els.btnDownload.hidden = true;
    els.btnRestart.hidden = true;
  }

  els.explainer.hidden = step !== 1;
}

els.fileInput.addEventListener("change", (e) => {
  if (e.target.files?.length) addFiles(Array.from(e.target.files));
  els.fileInput.value = "";
});

["dragenter", "dragover"].forEach((ev) => {
  els.dropzone.addEventListener(ev, (e) => {
    e.preventDefault();
    els.dropzone.classList.add("drag-over");
  });
});

["dragleave", "drop"].forEach((ev) => {
  els.dropzone.addEventListener(ev, (e) => {
    e.preventDefault();
    els.dropzone.classList.remove("drag-over");
  });
});

els.dropzone.addEventListener("drop", (e) => {
  if (e.dataTransfer?.files?.length) {
    addFiles(Array.from(e.dataTransfer.files));
  }
});

els.btnClearAll.addEventListener("click", clearAll);
els.btnRestart.addEventListener("click", clearAll);

els.btnCompress.addEventListener("click", async () => {
  if (state.processing || !state.files.length) return;
  state.processing = true;
  state.alert = "";
  els.progressBarFill.style.width = "12%";
  els.progressText.textContent =
    state.files.length <= 1 ? "Comprimiendo…" : "Uniendo y comprimiendo…";
  render();

  try {
    const result = await compressUploads(state.files, (pct, text) => {
      els.progressBarFill.style.width = `${Math.max(10, Math.min(100, pct))}%`;
      if (text) els.progressText.textContent = text;
    });
    const mime = result.filename.toLowerCase().endsWith(".pdf")
      ? "application/pdf"
      : "application/octet-stream";
    revokeDownload();
    state.downloadUrl = URL.createObjectURL(new Blob([result.data], { type: mime }));
    state.result = result;
  } catch (err) {
    state.result = null;
    state.alert =
      err?.message || "No se pudo procesar. Probá con menos archivos o un PDF más corto.";
  } finally {
    state.processing = false;
    render();
  }
});

render();
