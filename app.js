// تسجيل الـ Service Worker لتثبيت التطبيق على الموبايل
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

let deferredPrompt = null;
const installBtn = document.getElementById("installBtn");

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPrompt = e;
  installBtn.classList.remove("hidden");
});

installBtn.addEventListener("click", async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  installBtn.classList.add("hidden");
});

// التبديل بين التبويبات
const tabs = document.querySelectorAll(".tab");
const uploadTab = document.getElementById("upload-tab");
const cameraTab = document.getElementById("camera-tab");

tabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    tabs.forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    const target = tab.dataset.tab;
    uploadTab.classList.toggle("active", target === "upload");
    cameraTab.classList.toggle("active", target === "camera");
    if (target === "camera") startCamera();
    else stopCamera();
  });
});

// ---------- قسم تحويل صورة إلى Live Photo ----------
const imageInput = document.getElementById("imageInput");
const uploadBox = document.getElementById("uploadBox");
const previewArea = document.getElementById("previewArea");
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");
const liveFrame = document.getElementById("liveFrame");
const statusText = document.getElementById("statusText");

let loadedImg = null;
let currentEffect = "zoomIn";
let animFrame = null;

document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    document.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
    currentEffect = chip.dataset.effect;
    drawFrame(0);
  });
});

imageInput.addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const img = new Image();
  img.onload = () => {
    loadedImg = img;
    canvas.width = 720;
    canvas.height = 960;
    uploadBox.classList.add("hidden");
    previewArea.classList.remove("hidden");
    statusText.textContent = "";
    drawFrame(0);
  };
  img.src = URL.createObjectURL(file);
});

document.getElementById("resetImgBtn").addEventListener("click", () => {
  loadedImg = null;
  imageInput.value = "";
  previewArea.classList.add("hidden");
  uploadBox.classList.remove("hidden");
});

function drawFrame(progress) {
  if (!loadedImg) return;
  const cw = canvas.width;
  const ch = canvas.height;
  ctx.clearRect(0, 0, cw, ch);

  // حساب تغطية الصورة للإطار
  const imgRatio = loadedImg.width / loadedImg.height;
  const canvasRatio = cw / ch;
  let baseW, baseH;
  if (imgRatio > canvasRatio) {
    baseH = ch;
    baseW = ch * imgRatio;
  } else {
    baseW = cw;
    baseH = cw / imgRatio;
  }

  let scale = 1.08;
  let offsetX = 0;

  if (currentEffect === "zoomIn") scale = 1.0 + progress * 0.16;
  if (currentEffect === "zoomOut") scale = 1.16 - progress * 0.16;
  if (currentEffect === "pan") {
    scale = 1.14;
    offsetX = (progress - 0.5) * 45;
  }
  if (currentEffect === "breath") {
    scale = 1.04 + Math.sin(progress * Math.PI) * 0.12;
  }

  const w = baseW * scale;
  const h = baseH * scale;
  ctx.drawImage(loadedImg, (cw - w) / 2 + offsetX, (ch - h) / 2, w, h);
}

// تشغيل المعاينة بالضغط المطوّل
function startPreview() {
  if (!loadedImg) return;
  const start = performance.now();
  const duration = 2500;
  function step(now) {
    const p = Math.min((now - start) / duration, 1);
    drawFrame(p);
    if (p < 1) animFrame = requestAnimationFrame(step);
  }
  animFrame = requestAnimationFrame(step);
}

function stopPreview() {
  cancelAnimationFrame(animFrame);
  drawFrame(0);
}

liveFrame.addEventListener("pointerdown", startPreview);
liveFrame.addEventListener("pointerup", stopPreview);
liveFrame.addEventListener("pointerleave", stopPreview);
liveFrame.addEventListener("pointercancel", stopPreview);

// اختيار صيغة فيديو مدعومة
function getMimeType() {
  const types = ["video/mp4", "video/webm;codecs=vp9", "video/webm"];
  return types.find((t) => MediaRecorder.isTypeSupported(t)) || "";
}

function downloadBlob(blob, baseName) {
  const ext = blob.type.includes("mp4") ? "mp4" : "webm";
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${baseName}.${ext}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

document.getElementById("exportBtn").addEventListener("click", () => {
  if (!loadedImg) return;
  statusText.textContent = "جاري تجهيز الـ Live Photo...";
  const stream = canvas.captureStream(30);
  const mimeType = getMimeType();
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : {});
  const chunks = [];

  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  recorder.onstop = () => {
    const blob = new Blob(chunks, { type: mimeType || "video/webm" });
    downloadBlob(blob, `live-photo-${Date.now()}`);
    statusText.textContent = "تم حفظ الـ Live Photo ✅";
    drawFrame(0);
  };

  recorder.start();
  const start = performance.now();
  const duration = 3000;
  function renderLoop(now) {
    const p = Math.min((now - start) / duration, 1);
    drawFrame(p);
    if (p < 1) requestAnimationFrame(renderLoop);
    else recorder.stop();
  }
  requestAnimationFrame(renderLoop);
});

// ---------- قسم الكاميرا ----------
const cameraVideo = document.getElementById("cameraVideo");
const recordedPreview = document.getElementById("recordedPreview");
const recBadge = document.getElementById("recBadge");
const camResultActions = document.getElementById("camResultActions");
const camStatus = document.getElementById("camStatus");

let stream = null;
let facingMode = "environment";
let recordedBlob = null;

async function startCamera() {
  stopCamera();
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode },
      audio: false,
    });
    cameraVideo.srcObject = stream;
    cameraVideo.classList.remove("hidden");
    recordedPreview.classList.add("hidden");
    camResultActions.classList.add("hidden");
    camStatus.textContent = "";
  } catch {
    camStatus.textContent = "اسمح للمتصفح بالوصول للكاميرا (لازم رابط HTTPS أو localhost).";
  }
}

function stopCamera() {
  if (stream) {
    stream.getTracks().forEach((t) => t.stop());
    stream = null;
  }
}

document.getElementById("flipBtn").addEventListener("click", () => {
  facingMode = facingMode === "environment" ? "user" : "environment";
  startCamera();
});

document.getElementById("captureBtn").addEventListener("click", () => {
  if (!stream) return;
  const mimeType = getMimeType();
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : {});
  const chunks = [];

  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  recorder.onstop = () => {
    recordedBlob = new Blob(chunks, { type: mimeType || "video/webm" });
    recordedPreview.src = URL.createObjectURL(recordedBlob);
    cameraVideo.classList.add("hidden");
    recordedPreview.classList.remove("hidden");
    recordedPreview.play();
    recBadge.classList.add("hidden");
    camResultActions.classList.remove("hidden");
    camStatus.textContent = "جاهز للحفظ ✅";
  };

  recBadge.classList.remove("hidden");
  camStatus.textContent = "جاري تصوير Live Photo...";
  recorder.start();
  setTimeout(() => recorder.stop(), 3000);
});

document.getElementById("saveCamBtn").addEventListener("click", () => {
  if (recordedBlob) downloadBlob(recordedBlob, `live-cam-${Date.now()}`);
});

document.getElementById("retakeBtn").addEventListener("click", () => {
  recordedBlob = null;
  recordedPreview.pause();
  recordedPreview.classList.add("hidden");
  cameraVideo.classList.remove("hidden");
  camResultActions.classList.add("hidden");
  camStatus.textContent = "";
});