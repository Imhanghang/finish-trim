// 成片微调网页版：全部在浏览器里完成，不向服务器上传照片。
const $ = (id) => document.getElementById(id);
const fileInput = $("file");
const drop = $("drop");
const controls = $("controls");
const result = $("result");
const strength = $("strength");
const quality = $("quality");
const format = $("format");
const mode = $("mode");

let picked = null;
let decoded = null;       // { source, width, height, type, name }
let beforeUrl = "";
let afterUrl = "";
let afterBlob = null;

function setStatus(text, kind = "") {
  const el = $("status");
  el.textContent = text;
  el.className = "status " + kind;
}

function fmtBytes(n) {
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
  return (n / 1024 / 1024).toFixed(2) + " MB";
}

function tagHtml(tags, okText) {
  const box = document.createElement("div");
  box.replaceChildren();
  box.className = "tags";
  if (!tags || tags.length === 0) {
    const s = document.createElement("span");
    s.className = "tag ok";
    s.textContent = okText || "文件很干净";
    box.appendChild(s);
    return box;
  }
  for (const t of tags) {
    const s = document.createElement("span");
    s.className = "tag hit";
    s.textContent = t;
    box.appendChild(s);
  }
  return box;
}

function metaText(info) {
  if (!info) return "";
  const parts = [];
  if (info.width) parts.push(`${info.width} × ${info.height}`);
  parts.push(fmtBytes(info.bytes));
  if (info.format) parts.push(String(info.format).toUpperCase());
  return parts.join(" · ");
}

function syncLabels() {
  $("strengthVal").textContent = Number(strength.value).toFixed(2);
  $("qualityVal").textContent = quality.value;
  $("qualityWrap").style.opacity = format.value === "png" ? ".4" : "1";
  quality.disabled = format.value === "png";
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("图片读不出来，请换一张 JPG、PNG、WebP 或 AVIF"));
    img.src = url;
  });
}

// 重新绘制时只保留像素，元数据自然不再带过去
async function redraw(img, w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return { canvas: c, ctx };
}

async function choose(file) {
  if (!file) return;
  picked = file;
  if (beforeUrl) URL.revokeObjectURL(beforeUrl);
  if (afterUrl) URL.revokeObjectURL(afterUrl);
  if (afterBlob && afterBlob.close) afterBlob.close();
  afterBlob = null;
  beforeUrl = URL.createObjectURL(file);
  afterUrl = "";
  $("beforeImg").src = beforeUrl;
  $("beforeMeta").textContent = fmtBytes(file.size) + " · 正在读取";
  controls.classList.remove("hidden");
  result.classList.remove("hidden");
  $("saveHint").classList.add("hidden");
  $("run").disabled = true;
  setStatus("正在本机读取图片…");

  try {
    const img = await loadImage(beforeUrl);
    decoded = { source: img, width: img.naturalWidth, height: img.naturalHeight };
    $("beforeMeta").textContent = metaText({ width: decoded.width, height: decoded.height, bytes: file.size, format: file.type || "image" });
    const beforeBox = $("beforeTags");
    beforeBox.replaceChildren(tagHtml([], "已载入，将在本机处理").firstChild);
    $("afterImg").removeAttribute("src");
    $("afterMeta").textContent = "";
    const afterBox = $("afterTags");
    afterBox.replaceChildren(tagHtml([], "处理后看这里").firstChild);
    $("run").disabled = false;
    setStatus("图片已就绪，点「开始微调」");
  } catch (e) {
    decoded = null;
    setStatus(String(e.message || e), "err");
  }
}

// 截屏重拍：把处理好的图铺到一张画布上，当成屏幕上的画面，再整屏截下来，重新生成一遍像素。
function screenReshoot(sourceCanvas, w, h) {
  // 屏幕外留一圈很窄的边，截屏时裁掉，避免贴边
  const pad = Math.max(2, Math.round(Math.min(w, h) * 0.006));
  const W = w + pad * 2, H = h + pad * 2;
  const screen = document.createElement("canvas");
  screen.width = W; screen.height = H;
  const sctx = screen.getContext("2d", { willReadFrequently: true });
  // 手机屏幕常见的轻微亮度、冷暖偏差：极轻一层，不做夸张
  sctx.fillStyle = "#f2f0ed";
  sctx.fillRect(0, 0, W, H);
  sctx.drawImage(sourceCanvas, pad, pad, w, h);
  const data = sctx.getImageData(0, 0, W, H);
  const d = data.data;
  // 屏幕显示时的极轻微整体色偏和亮度偏移（每个像素固定，不带随机）
  const tintR = 1 + 0.012, tintG = 1 + 0.004, tintB = 1 - 0.010;
  const lift = 0.008;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = Math.max(0, Math.min(255, Math.round((d[i] / 255) * tintR * 255 + lift * 255)));
    d[i + 1] = Math.max(0, Math.min(255, Math.round((d[i + 1] / 255) * tintG * 255 + lift * 255)));
    d[i + 2] = Math.max(0, Math.min(255, Math.round((d[i + 2] / 255) * tintB * 255 + lift * 255)));
  }
  sctx.putImageData(data, 0, 0);
  // 再“截”下来：取中间区域，去掉屏幕外的边
  const shot = document.createElement("canvas");
  shot.width = w; shot.height = h;
  shot.getContext("2d").drawImage(screen, pad, pad, w, h, 0, 0, w, h);
  return shot;
}

async function run() {
  if (!picked || !decoded) return;
  $("run").disabled = true;
  setStatus("正在本机处理，图片越大越慢…");
  try {
    // 先按长边 2000 重新绘制，原图和页面都不改
    const MAX_EDGE = 2000;
    const scale = Math.max(decoded.width, decoded.height) > MAX_EDGE ? MAX_EDGE / Math.max(decoded.width, decoded.height) : 1;
    const w = Math.max(1, Math.round(decoded.width * scale)), h = Math.max(1, Math.round(decoded.height * scale));
    const { canvas, ctx } = await redraw(decoded.source, w, h);
    const imageData = ctx.getImageData(0, 0, w, h);

    // 轻微柔化：在缩小再放大的副本上取色，避免整张图做卷积太慢
    const s = Number(strength.value);
    if (s > 0) {
      const small = document.createElement("canvas");
      const k = Math.max(0.35, 1 - s * 0.22);
      const sw = Math.max(1, Math.round(w * k)), sh = Math.max(1, Math.round(h * k));
      small.width = sw; small.height = sh;
      const sctx = small.getContext("2d");
      sctx.drawImage(canvas, 0, 0, sw, sh);
      ctx.globalAlpha = 0.35;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(small, 0, 0, w, h);
      ctx.globalAlpha = 1;
    }
    // 本机颗粒（截屏重拍时由屏幕画面自己决定纹理，这里只在微调质感模式加）
    const useScreen = mode.value === "screen";
    if (!useScreen) {
      const seed = (picked.size ^ Math.round(s * 1e6)) >>> 0;
      window.finishTexture(imageData.data, s, seed);
      ctx.putImageData(imageData, 0, 0);
    }

    let outCanvas = canvas;
    if (useScreen) outCanvas = screenReshoot(canvas, w, h);

    const type = format.value === "jpeg" ? "image/jpeg" : format.value === "webp" ? "image/webp" : "image/png";
    const q = Number(quality.value) / 100;
    let blob = await new Promise((resolve) => outCanvas.toBlob(resolve, type, q));
    if (!blob) throw new Error("导出失败，换一种输出格式试试");
    if (format.value === "jpeg" && window.finishExif) {
      const raw = new Uint8Array(await blob.arrayBuffer());
      const withExif = window.finishExif.injectJpeg(raw, w, h, new Date());
      blob = new Blob([withExif], { type: "image/jpeg" });
    }
    if (afterBlob && afterBlob.close) afterBlob.close();
    afterBlob = blob;
    if (afterUrl) URL.revokeObjectURL(afterUrl);
    afterUrl = URL.createObjectURL(blob);
    $("afterImg").src = afterUrl;
    $("afterMeta").textContent = metaText({ width: w, height: h, bytes: blob.size, format: format.value });
    const afterBox = $("afterTags");
    afterBox.replaceChildren(tagHtml([], "文件很干净，原始信息已整理掉").firstChild);
    const coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    $("saveHint").textContent = coarse ? "长按图片保存到相册" : "右键图片另存为";
    $("saveHint").classList.remove("hidden");
    setStatus("好了，长按图片即可保存", "ok");
  } catch (e) {
    setStatus(String(e.message || e), "err");
  } finally {
    $("run").disabled = false;
  }
}

function reset() {
  picked = null;
  decoded = null;
  fileInput.value = "";
  if (beforeUrl) URL.revokeObjectURL(beforeUrl);
  if (afterUrl) URL.revokeObjectURL(afterUrl);
  if (afterBlob && afterBlob.close) afterBlob.close();
  beforeUrl = afterUrl = "";
  afterBlob = null;
  controls.classList.add("hidden");
  result.classList.add("hidden");
  $("saveHint").classList.add("hidden");
  setStatus("");
}

drop.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => choose(fileInput.files && fileInput.files[0]));
for (const ev of ["dragenter", "dragover"]) {
  drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); });
}
for (const ev of ["dragleave", "drop"]) {
  drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); });
}
drop.addEventListener("drop", (e) => {
  const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) choose(f);
});
strength.addEventListener("input", syncLabels);
quality.addEventListener("input", syncLabels);
format.addEventListener("change", syncLabels);
$("run").addEventListener("click", run);
$("reset").addEventListener("click", reset);
syncLabels();
