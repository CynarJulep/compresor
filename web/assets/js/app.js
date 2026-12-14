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

const COMPRESOR_RPC_URL =
  "https://nylgilarbuodzidxrtmg.supabase.co/rest/v1/rpc/registrar_compresion";
const COMPRESOR_RPC_KEY = "sb_publishable_cSYsWofNQ9zFzhVWSLCwvw_TbsGzqv_";

function registrarCompresionAnonima(files, result) {
  try {
    const bytesOriginales = (files || []).reduce((acc, f) => acc + (Number(f?.size) || 0), 0);
    const bytesResultado = Number(result?.data?.byteLength ?? result?.data?.length ?? 0);
    const ext = String(result?.filename || "").toLowerCase();
    const tipoSalida = ext.endsWith(".pdf") ? "pdf" : ext ? "imagen" : "otro";
    fetch(COMPRESOR_RPC_URL, {
      method: "POST",
      keepalive: true,
      headers: {
        "Content-Type": "application/json",
        apikey: COMPRESOR_RPC_KEY,
      },
      body: JSON.stringify({
        p_cantidad_archivos: Math.max(1, Math.min(50, files?.length || 1)),
        p_bytes_originales: Math.max(0, Math.round(bytesOriginales)),
        p_bytes_resultado: Math.max(0, Math.round(bytesResultado)),
        p_tipo_salida: tipoSalida,
      }),
    }).catch(() => {});
  } catch {
    // No interrumpir la descarga si el ping falla o está bloqueado.
  }
}

const state = {
  files: [],
  processing: false,
  result: null,
  downloadUrl: null,
  alert: "",
};

const els = {
  stepper: document.getElementById("stepper"),
  stepTitle: document.getElementById("step-title"),
  stepStatus: document.getElementById("step-status"),
  alerts: document.getElementById("alerts"),
  panelWork: document.getElementById("panel-work"),
  panelResult: document.getElementById("panel-result"),
  dropzone: document.getElementById("dropzone"),
  fileInput: document.getElementById("file-input"),
  fileList: document.getElementById("file-list"),
  progressBox: document.getElementById("progress-box"),
  progressText: document.getElementById("progress-text"),
  progressPct: document.getElementById("progress-pct"),
  progressBarFill: document.getElementById("progress-bar-fill"),
  workActions: document.getElementById("work-actions"),
  btnClearAll: document.getElementById("btn-clear-all"),
  btnDownloadLocked: document.getElementById("btn-download-locked"),
  btnCompress: document.getElementById("btn-compress"),
  resultFilename: document.getElementById("result-filename"),
  resultNote: document.getElementById("result-note"),
  resultBadge: document.getElementById("result-badge"),
  metricsLine: document.getElementById("metrics-line"),
  btnBack: document.getElementById("btn-back"),
  btnRestart: document.getElementById("btn-restart"),
  btnDownload: document.getElementById("btn-download"),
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

function currentStep() {
  if (!state.files.length) return 1;
  if (state.result) return 3;
  return 2;
}

function showLockedMessage() {
  state.alert = "Primero comprimí los archivos para habilitar la descarga.";
  render();
  els.btnDownloadLocked.classList.remove("shake");
  void els.btnDownloadLocked.offsetWidth;
  els.btnDownloadLocked.classList.add("shake");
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

function moveFile(index, delta) {
  if (state.processing) return;
  const target = index + delta;
  if (target < 0 || target >= state.files.length) return;
  const [item] = state.files.splice(index, 1);
  state.files.splice(target, 0, item);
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

function backToEdit() {
  if (state.processing) return;
  revokeDownload();
  state.result = null;
  state.alert = "";
  render();
}

function renderStepper(step) {
  const pills = els.stepper.querySelectorAll(".step-pill");
  const lines = els.stepper.querySelectorAll(".step-line");

  pills.forEach((pill, idx) => {
    const s = idx + 1;
    pill.classList.remove("current", "done", "locked");
    const numEl = pill.querySelector(".step-num");

    if (s < step) {
      pill.classList.add("done");
      pill.disabled = state.processing;
      pill.removeAttribute("aria-disabled");
      numEl.textContent = "✓";
    } else if (s === step) {
      pill.classList.add("current");
      pill.disabled = true;
      pill.removeAttribute("aria-disabled");
      numEl.textContent = String(s);
    } else {
      numEl.textContent = String(s);
      if (s === 3) {
        pill.classList.add("locked");
        pill.disabled = false;
        pill.setAttribute("aria-disabled", "true");
      } else {
        pill.disabled = true;
      }
    }
  });

  lines.forEach((line, idx) => {
    line.classList.toggle("active", idx + 1 < step);
  });
}

function renderFileList(n) {
  els.fileList.hidden = n === 0;
  els.fileList.innerHTML = "";

  state.files.forEach((file, idx) => {
    const li = document.createElement("li");
    li.className = "file-item";

    if (n > 1) {
      const order = document.createElement("span");
      order.className = "file-order";
      order.textContent = String(idx + 1);
      li.append(order);
    }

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

    if (!state.processing) {
      const controls = document.createElement("div");
      controls.className = "file-controls";

      if (n > 1) {
        const up = document.createElement("button");
        up.type = "button";
        up.className = "icon-btn";
        up.textContent = "↑";
        up.disabled = idx === 0;
        up.title = "Subir";
        up.setAttribute("aria-label", `Subir ${file.name}`);
        up.addEventListener("click", () => moveFile(idx, -1));

        const down = document.createElement("button");
        down.type = "button";
        down.className = "icon-btn";
        down.textContent = "↓";
        down.disabled = idx === n - 1;
        down.title = "Bajar";
        down.setAttribute("aria-label", `Bajar ${file.name}`);
        down.addEventListener("click", () => moveFile(idx, 1));

        controls.append(up, down);
      }

      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "icon-btn danger";
      rm.textContent = "×";
      rm.title = `Quitar ${file.name}`;
      rm.setAttribute("aria-label", `Quitar ${file.name}`);
      rm.addEventListener("click", () => removeFile(idx));
      controls.append(rm);

      li.append(controls);
    }

    els.fileList.append(li);
  });
}

function renderResult(r) {
  els.resultFilename.textContent = r.filename;
  const saved = Math.max(0, r.originalSize - r.finalSize);
  const pct =
    r.originalSize > 0
      ? Math.max(0, Math.round((1 - r.finalSize / r.originalSize) * 100))
      : 0;

  if (r.alreadyOk) {
    els.resultNote.textContent = "Ya pesaba menos de 1 MB. Listo para descargar.";
    els.resultBadge.textContent = "Sin cambios";
  } else if (r.underLimit) {
    els.resultNote.textContent = r.note || `Ahorraste ${formatSize(saved)}.`;
    els.resultBadge.textContent = pct > 0 ? `-${pct}%` : "Bajo 1 MB";
  } else {
    els.resultNote.textContent =
      r.note || "Quedó por encima de 1 MB; se entrega la versión más liviana.";
    els.resultBadge.textContent = pct > 0 ? `-${pct}%` : "Optimizado";
  }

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
  addMetric("Límite", formatSize(TARGET_BYTES));

  els.btnDownload.href = state.downloadUrl;
  els.btnDownload.download = r.filename;
}

function render() {
  const step = currentStep();
  const n = state.files.length;
  renderStepper(step);

  if (step === 1) {
    els.stepTitle.textContent = "Subí los archivos";
    els.stepStatus.textContent = "Hasta 5 archivos · PDF o imágenes (máx. 80 MB c/u)";
  } else if (step === 2) {
    if (state.processing) {
      els.stepTitle.textContent = n <= 1 ? "Comprimiendo…" : "Uniendo y comprimiendo…";
      els.stepStatus.textContent = "No cierres esta pestaña.";
    } else {
      els.stepTitle.textContent = n <= 1 ? "Listo para comprimir" : "Ordená y comprimí";
      els.stepStatus.textContent =
        n <= 1
          ? "Tocá Comprimir para habilitar la descarga."
          : `${n} archivos → se unirán en un PDF bajo 1 MB.`;
    }
  } else {
    els.stepTitle.textContent = "Descargá tu archivo";
    els.stepStatus.textContent = "Compresión completada.";
  }

  els.alerts.hidden = !state.alert;
  els.alerts.textContent = state.alert;

  const isResult = step === 3 && Boolean(state.result);
  els.panelWork.hidden = isResult;
  els.panelResult.hidden = !isResult;

  if (!isResult) {
    els.dropzone.hidden = n >= MAX_FILES || state.processing;
    renderFileList(n);
    els.progressBox.hidden = !state.processing;
    els.workActions.hidden = n === 0 || state.processing;
    els.btnCompress.disabled = state.processing;
    els.btnCompress.textContent = n <= 1 ? "Comprimir" : "Unir y comprimir";
  } else {
    renderResult(state.result);
  }

  els.explainer.hidden = step !== 1;
}

els.stepper.addEventListener("click", (e) => {
  const pill = e.target.closest(".step-pill");
  if (!pill || state.processing) return;
  const target = Number(pill.dataset.step);
  if (target === 3 && !state.result) {
    showLockedMessage();
    return;
  }
  if (target === 1 && currentStep() > 1) clearAll();
  if (target === 2 && currentStep() === 3) backToEdit();
});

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
  if (e.dataTransfer?.files?.length) addFiles(Array.from(e.dataTransfer.files));
});

els.btnClearAll.addEventListener("click", clearAll);
els.btnRestart.addEventListener("click", clearAll);
els.btnBack.addEventListener("click", backToEdit);
els.btnDownloadLocked.addEventListener("click", showLockedMessage);

els.btnCompress.addEventListener("click", async () => {
  if (state.processing || !state.files.length) return;
  state.processing = true;
  state.alert = "";
  els.progressBarFill.style.width = "10%";
  els.progressPct.textContent = "10%";
  els.progressText.textContent =
    state.files.length <= 1 ? "Iniciando compresión…" : "Uniendo archivos…";
  render();

  try {
    const result = await compressUploads(state.files, (pct, text) => {
      const clamped = Math.max(10, Math.min(100, Math.round(pct)));
      els.progressBarFill.style.width = `${clamped}%`;
      els.progressPct.textContent = `${clamped}%`;
      if (text) els.progressText.textContent = text;
    });
    const mime = result.filename.toLowerCase().endsWith(".pdf")
      ? "application/pdf"
      : "application/octet-stream";
    revokeDownload();
    state.downloadUrl = URL.createObjectURL(new Blob([result.data], { type: mime }));
    state.result = result;
    registrarCompresionAnonima(state.files, result);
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
