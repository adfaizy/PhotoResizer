const TARGET_WIDTH = 600;
const TARGET_HEIGHT = 800;
const MIN_SIZE_KB = 10;
const MAX_SIZE_KB = 25;
const MIN_SIZE_BYTES = MIN_SIZE_KB * 1024;
const MAX_SIZE_BYTES = MAX_SIZE_KB * 1024;

const isDesktop = Boolean(window.electronAPI?.isDesktop);

const dropZone = document.getElementById("dropZone");
const fileInput = document.getElementById("fileInput");
const results = document.getElementById("results");
const actionsBar = document.getElementById("actionsBar");
const clearBtn = document.getElementById("clearBtn");
const downloadAllBtn = document.getElementById("downloadAllBtn");

/** @type {{ id: string, name: string, blob: Blob | null, originalUrl: string, resultUrl: string | null, meta: object | null, error: string | null }[]} */
let processedItems = [];

if (isDesktop) {
  window.electronAPI.onMenuOpenFiles(() => openFilesFromDesktop());
}

dropZone.addEventListener("click", () => fileInput.click());

dropZone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropZone.classList.add("dragover");
});

dropZone.addEventListener("dragleave", () => {
  dropZone.classList.remove("dragover");
});

dropZone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropZone.classList.remove("dragover");
  handleFiles(e.dataTransfer.files);
});

fileInput.addEventListener("change", () => {
  handleFiles(fileInput.files);
  fileInput.value = "";
});

clearBtn.addEventListener("click", () => {
  processedItems.forEach((item) => {
    URL.revokeObjectURL(item.originalUrl);
    if (item.resultUrl) URL.revokeObjectURL(item.resultUrl);
  });
  processedItems = [];
  results.innerHTML = "";
  actionsBar.hidden = true;
  downloadAllBtn.disabled = true;
});

downloadAllBtn.addEventListener("click", downloadAll);

async function openFilesFromDesktop() {
  const files = await window.electronAPI.openFiles();
  if (files.length === 0) return;

  const fileObjects = files.map(
    (f) => new File([new Uint8Array(f.data)], f.name, { type: guessMimeType(f.name) })
  );
  handleFiles(fileObjects);
}

function guessMimeType(name) {
  const ext = name.split(".").pop()?.toLowerCase();
  const map = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
    bmp: "image/bmp",
  };
  return map[ext] || "image/jpeg";
}

async function handleFiles(fileList) {
  const files = Array.from(fileList).filter((f) => f.type.startsWith("image/"));
  if (files.length === 0) return;

  actionsBar.hidden = false;

  for (const file of files) {
    const id = crypto.randomUUID();
    const item = {
      id,
      name: file.name,
      blob: null,
      originalUrl: URL.createObjectURL(file),
      resultUrl: null,
      meta: null,
      error: null,
    };
    processedItems.push(item);
    renderCard(item, "processing");
    processFile(file, item);
  }

  updateDownloadAllState();
}

async function processFile(file, item) {
  try {
    const bitmap = await loadImage(file);
    const canvas = cropAndResize(bitmap);
    bitmap.close?.();

    const { blob, quality, attempts } = await encodeToTargetSize(canvas);
    const outputName = getOutputName(file.name);

    item.blob = blob;
    item.resultUrl = URL.createObjectURL(blob);
    item.meta = {
      width: TARGET_WIDTH,
      height: TARGET_HEIGHT,
      sizeKB: (blob.size / 1024).toFixed(1),
      quality: Math.round(quality * 100),
      attempts,
      outputName,
    };
    item.error = null;

    renderCard(item, "success");
  } catch (err) {
    item.error = err.message || "Failed to process image";
    renderCard(item, "error");
  }

  updateDownloadAllState();
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    createImageBitmap(file)
      .then(resolve)
      .catch(() => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
          URL.revokeObjectURL(url);
          resolve(img);
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error("Could not load image"));
        };
        img.src = url;
      });
  });
}

function cropAndResize(source) {
  const canvas = document.createElement("canvas");
  canvas.width = TARGET_WIDTH;
  canvas.height = TARGET_HEIGHT;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, TARGET_WIDTH, TARGET_HEIGHT);

  const srcW = source.width;
  const srcH = source.height;
  const targetRatio = TARGET_WIDTH / TARGET_HEIGHT;
  const srcRatio = srcW / srcH;

  let cropX, cropY, cropW, cropH;

  if (srcRatio > targetRatio) {
    cropH = srcH;
    cropW = srcH * targetRatio;
    cropX = (srcW - cropW) / 2;
    cropY = 0;
  } else {
    cropW = srcW;
    cropH = srcW / targetRatio;
    cropX = 0;
    cropY = (srcH - cropH) / 2;
  }

  ctx.drawImage(source, cropX, cropY, cropW, cropH, 0, 0, TARGET_WIDTH, TARGET_HEIGHT);
  return canvas;
}

function canvasToBlob(canvas, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality);
  });
}

async function encodeToTargetSize(canvas) {
  let low = 0.1;
  let high = 0.98;
  let bestBlob = null;
  let bestQuality = 0.85;
  let attempts = 0;
  const maxAttempts = 20;

  while (attempts < maxAttempts && high - low > 0.005) {
    attempts++;
    const mid = (low + high) / 2;
    const blob = await canvasToBlob(canvas, mid);

    if (!blob) throw new Error("JPEG encoding failed");

    if (blob.size >= MIN_SIZE_BYTES && blob.size <= MAX_SIZE_BYTES) {
      return { blob, quality: mid, attempts };
    }

    if (blob.size < MIN_SIZE_BYTES) {
      low = mid;
      if (!bestBlob || blob.size > bestBlob.size) {
        bestBlob = blob;
        bestQuality = mid;
      }
    } else {
      high = mid;
      if (!bestBlob || blob.size < bestBlob.size) {
        bestBlob = blob;
        bestQuality = mid;
      }
    }
  }

  if (bestBlob) {
    if (bestBlob.size >= MIN_SIZE_BYTES && bestBlob.size <= MAX_SIZE_BYTES) {
      return { blob: bestBlob, quality: bestQuality, attempts };
    }

    if (bestBlob.size > MAX_SIZE_BYTES) {
      return { blob: bestBlob, quality: bestQuality, attempts };
    }
  }

  const maxQualityBlob = await canvasToBlob(canvas, 0.98);
  if (maxQualityBlob && maxQualityBlob.size < MIN_SIZE_BYTES) {
    throw new Error(
      `Image too simple to reach ${MIN_SIZE_KB} KB minimum. Try a more detailed photo.`
    );
  }

  const minQualityBlob = await canvasToBlob(canvas, 0.1);
  if (minQualityBlob) {
    return { blob: minQualityBlob, quality: 0.1, attempts };
  }

  throw new Error("Could not produce a valid JPEG output");
}

function getOutputName(originalName) {
  const base = originalName.replace(/\.[^.]+$/, "");
  return `${base}_passport_600x800.jpg`;
}

function renderCard(item, status) {
  let card = document.getElementById(`card-${item.id}`);

  if (!card) {
    card = document.createElement("article");
    card.id = `card-${item.id}`;
    card.className = "result-card";
    results.appendChild(card);
  }

  card.className = `result-card ${status}`;

  if (status === "processing") {
    card.innerHTML = `
      <div class="result-header">
        <span class="result-name">${escapeHtml(item.name)}</span>
        <span class="result-status processing"><span class="spinner"></span>Processing</span>
      </div>
      <div class="preview-row">
        <div class="preview-box">
          <div class="preview-label">Original</div>
          <div class="preview-img-wrap">
            <img src="${item.originalUrl}" alt="Original">
          </div>
        </div>
        <div class="preview-box">
          <div class="preview-label">Passport Size</div>
          <div class="preview-img-wrap" style="display:flex;align-items:center;justify-content:center;color:var(--text-muted);font-size:0.8rem;">
            Resizing…
          </div>
        </div>
      </div>
    `;
    return;
  }

  if (status === "error") {
    card.innerHTML = `
      <div class="result-header">
        <span class="result-name">${escapeHtml(item.name)}</span>
        <span class="result-status error">Error</span>
      </div>
      <p style="color:var(--error);font-size:0.875rem;">${escapeHtml(item.error)}</p>
      <div class="preview-row" style="margin-top:1rem;">
        <div class="preview-box">
          <div class="preview-label">Original</div>
          <div class="preview-img-wrap">
            <img src="${item.originalUrl}" alt="Original">
          </div>
        </div>
      </div>
    `;
    return;
  }

  const { meta } = item;
  const sizeOk = parseFloat(meta.sizeKB) >= MIN_SIZE_KB && parseFloat(meta.sizeKB) <= MAX_SIZE_KB;
  const sizeNote = sizeOk
    ? ""
    : `<span style="color:var(--error);"> (closest achievable)</span>`;

  card.innerHTML = `
    <div class="result-header">
      <span class="result-name">${escapeHtml(item.name)}</span>
      <span class="result-status success">Ready</span>
    </div>
    <div class="preview-row">
      <div class="preview-box">
        <div class="preview-label">Original</div>
        <div class="preview-img-wrap">
          <img src="${item.originalUrl}" alt="Original">
        </div>
      </div>
      <div class="preview-box">
        <div class="preview-label">Passport Size</div>
        <div class="preview-img-wrap">
          <img src="${item.resultUrl}" alt="Passport size result">
        </div>
      </div>
    </div>
    <div class="result-meta">
      <span>Resolution: <strong>${meta.width} × ${meta.height} px</strong></span>
      <span>File size: <strong>${meta.sizeKB} KB</strong>${sizeNote}</span>
      <span>JPEG quality: <strong>${meta.quality}%</strong></span>
      <span>Format: <strong>JPEG</strong></span>
    </div>
    <div class="result-footer">
      <button type="button" class="btn btn-download" data-id="${item.id}">${isDesktop ? "Save JPG" : "Download JPG"}</button>
    </div>
  `;

  card.querySelector(".btn-download").addEventListener("click", () => downloadItem(item));
}

async function downloadItem(item) {
  if (!item.blob) return;

  if (isDesktop) {
    const buffer = await item.blob.arrayBuffer();
    await window.electronAPI.saveFile(buffer, item.meta.outputName);
    return;
  }

  const a = document.createElement("a");
  a.href = item.resultUrl;
  a.download = item.meta.outputName;
  a.click();
}

async function downloadAll() {
  const ready = processedItems.filter((i) => i.blob);
  if (ready.length === 0) return;

  if (isDesktop) {
    if (ready.length === 1) {
      await downloadItem(ready[0]);
      return;
    }

    const files = await Promise.all(
      ready.map(async (item) => ({
        name: item.meta.outputName,
        data: await item.blob.arrayBuffer(),
      }))
    );
    await window.electronAPI.saveAllFiles(files);
    return;
  }

  if (ready.length === 1) {
    downloadItem(ready[0]);
    return;
  }

  const zip = new JSZip();
  for (const item of ready) {
    zip.file(item.meta.outputName, item.blob);
  }

  const zipBlob = await zip.generateAsync({ type: "blob" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(zipBlob);
  a.download = "passport_photos.zip";
  a.click();
  URL.revokeObjectURL(a.href);
}

function updateDownloadAllState() {
  const readyCount = processedItems.filter((i) => i.blob).length;
  downloadAllBtn.disabled = readyCount === 0;
  if (isDesktop) {
    downloadAllBtn.textContent =
      readyCount > 1 ? `Save All (${readyCount}) to Folder` : "Save All";
  } else {
    downloadAllBtn.textContent =
      readyCount > 1 ? `Download All (${readyCount}) as ZIP` : "Download All";
  }
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}
