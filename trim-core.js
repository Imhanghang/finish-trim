// 成片微调的核心像素处理：纯本机、无依赖，浏览器和 Node/Bun 都能用。
// 输入是 RGBA 的 Uint8ClampedArray（来自 canvas.getImageData），只改颜色，不动透明度。
function finishMulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function finishGaussian(rand) {
  let u = 0;
  while (u === 0) u = rand();
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function finishTexture(rgba, strength, seed) {
  const s = Math.max(0, Math.min(1, strength));
  if (s <= 0) return;
  const rand = finishMulberry32(seed);
  const sigmaY = 4.2 * s;
  const sigmaC = 1.15 * s;
  const matte = 0.012 * s;
  const hlStart = 0.78;
  const hlComp = 0.07 * s;
  const hlDesat = 0.10 * s;

  for (let i = 0; i < rgba.length; i += 4) {
    let r = rgba[i] / 255, g = rgba[i + 1] / 255, b = rgba[i + 2] / 255;

    // 极轻的哑光和高光压缩
    r = r * (1 - matte) + matte * (1 - r) * 0; // 保留原色，仅轻微抬黑
    r = matte + r * (1 - matte); g = matte + g * (1 - matte); b = matte + b * (1 - matte);
    if (r > hlStart) r = hlStart + (r - hlStart) * (1 - hlComp);
    if (g > hlStart) g = hlStart + (g - hlStart) * (1 - hlComp);
    if (b > hlStart) b = hlStart + (b - hlStart) * (1 - hlComp);

    // 高光轻微去饱和
    const y0 = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (y0 > 0.72) {
      const k = Math.min(1, (y0 - 0.72) / 0.28) * hlDesat;
      r += (y0 - r) * k; g += (y0 - g) * k; b += (y0 - b) * k;
    }

    // 按亮度分布的细颗粒和极小色噪
    const env = 0.38 + 0.62 * 4 * y0 * (1 - y0);
    const nY = finishGaussian(rand) * sigmaY * env;
    const nR = finishGaussian(rand) * sigmaC;
    const nG = finishGaussian(rand) * sigmaC;
    const nB = finishGaussian(rand) * sigmaC;
    r += (nY + nR) / 255;
    g += (nY + nG) / 255;
    b += (nY + nB) / 255;

    rgba[i] = Math.max(0, Math.min(255, Math.round(r * 255)));
    rgba[i + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
    rgba[i + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
  }
}

if (typeof window !== "undefined") {
  window.finishTexture = finishTexture;
}
if (typeof module !== "undefined" && module.exports) {
  module.exports = { finishTexture };
}
