// 给重新保存的 JPG 写入一套拍摄信息（EXIF）。
// 不依赖第三方库，浏览器和服务器共用；只写 EXIF，不碰画面像素。
// 设备：Apple iPhone 18 Pro Max；其余曝光、光圈、焦距等是按这款手机主摄生成的合理值。
(function (global) {
  function u16(n) {
    return [n & 255, (n >> 8) & 255];
  }
  function u32(n) {
    return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  }
  function catBytes(list) {
    let total = 0;
    for (const a of list) total += a.length;
    const out = new Uint8Array(total);
    let p = 0;
    for (const a of list) { out.set(a, p); p += a.length; }
    return out;
  }
  function ascii(str) {
    const src = unescape(encodeURIComponent(str));
    const out = new Uint8Array(src.length + 1);
    for (let i = 0; i < src.length; i++) out[i] = src.charCodeAt(i);
    out[src.length] = 0;
    return out;
  }
  function short(tag, n) { return { tag, type: 3, count: 1, data: new Uint8Array(u16(n)) }; }
  function long(tag, n) { return { tag, type: 4, count: 1, data: new Uint8Array(u32(n)) }; }
  function rational(tag, num, den) { return { tag, type: 5, count: 1, data: new Uint8Array(u32(num).concat(u32(den))) }; }
  function srational(tag, num, den) { return { tag, type: 10, count: 1, data: new Uint8Array(u32(num).concat(u32(den))) }; }
  function asciiEntry(tag, str) { const d = ascii(str); return { tag, type: 2, count: d.length, data: d }; }
  function undefinedEntry(tag, arr) { const d = Uint8Array.from(arr); return { tag, type: 7, count: d.length, data: d }; }

  function extTotal(entries) {
    let t = 0;
    for (const e of entries) {
      if (e.data.length > 4) t += e.data.length + (e.data.length % 2 ? 1 : 0);
    }
    return t;
  }

  function buildIfd(entries, baseOffset) {
    const n = entries.length;
    const ifdSize = 2 + 12 * n + 4;
    let cursor = baseOffset + ifdSize;
    const offs = [];
    for (const e of entries) {
      if (e.data.length > 4) {
        offs.push(cursor);
        cursor += e.data.length + (e.data.length % 2 ? 1 : 0);
      } else {
        offs.push(0);
      }
    }
    const buf = new Uint8Array(cursor - baseOffset);
    const dv = new DataView(buf.buffer);
    dv.setUint16(0, n, true);
    for (let i = 0; i < n; i++) {
      const e = entries[i];
      const o = 2 + 12 * i;
      dv.setUint16(o, e.tag, true);
      dv.setUint16(o + 2, e.type, true);
      dv.setUint32(o + 4, e.count, true);
      if (e.data.length > 4) {
        dv.setUint32(o + 8, offs[i], true);
        buf.set(e.data, offs[i] - baseOffset);
      } else {
        buf.set(e.data, o + 8);
      }
    }
    dv.setUint32(2 + 12 * n, 0, true);
    return buf;
  }

  function formatDate(d) {
    const p = (x) => String(x).padStart(2, "0");
    return d.getFullYear() + ":" + p(d.getMonth() + 1) + ":" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
  }

  // 生成 TIFF 格式的 EXIF 数据（不含「Exif\0\0」头）
  function buildTiff(width, height, when) {
    const date = formatDate(when || new Date());
    const ifd0 = [
      asciiEntry(0x010F, "Apple"),
      asciiEntry(0x0110, "iPhone 18 Pro Max"),
      short(0x0112, 1), // Orientation：正常
      rational(0x011A, 72, 1),
      rational(0x011B, 72, 1),
      short(0x0128, 2), // ResolutionUnit：英寸
      asciiEntry(0x0131, "iOS 20.1"),
      asciiEntry(0x0132, date),
    ];
    const ext0 = extTotal(ifd0);
    const ifd0Size = 2 + 12 * (ifd0.length + 1) + 4;
    const exifOffset = 8 + ifd0Size + ext0;
    ifd0.push(long(0x8769, exifOffset)); // ExifIFDPointer

    const exif = [
      rational(0x829A, 1, 125), // ExposureTime：1/125 秒
      rational(0x829D, 178, 100), // FNumber：f/1.78
      short(0x8822, 2), // ExposureProgram：自动
      short(0x8827, 50), // ISO 50
      undefinedEntry(0x9000, [0x30, 0x32, 0x33, 0x32]), // ExifVersion 2.32
      asciiEntry(0x9003, date), // DateTimeOriginal
      asciiEntry(0x9004, date), // DateTimeDigitized
      undefinedEntry(0x9101, [1, 2, 3, 0]), // ComponentsConfiguration：YCbCr
      srational(0x9201, 7, 1), // ShutterSpeedValue（APEX）
      rational(0x9202, 168, 100), // ApertureValue（APEX）
      srational(0x9204, 0, 1), // ExposureBiasValue：0
      short(0x9207, 5), // MeteringMode：多区测光
      short(0x9209, 0), // Flash：未闪光
      rational(0x920A, 686, 100), // FocalLength：6.86 mm
      short(0xA001, 1), // ColorSpace：sRGB
      long(0xA002, width), // PixelXDimension
      long(0xA003, height), // PixelYDimension
      short(0xA403, 0), // WhiteBalance：自动
      rational(0xA404, 1, 1), // DigitalZoomRatio：1
      short(0xA405, 24), // FocalLengthIn35mmFilm：24 mm
      short(0xA406, 0), // SceneCaptureType：标准
      asciiEntry(0xA433, "Apple"),
      asciiEntry(0xA434, "iPhone 18 Pro Max back camera 6.86mm f/1.78"),
    ];

    const ifd0Bytes = buildIfd(ifd0, 8);
    const ifd1Bytes = buildIfd(exif, exifOffset);
    const header = new Uint8Array([0x49, 0x49, 0x2A, 0x00].concat(u32(8)));
    return catBytes([header, ifd0Bytes, ifd1Bytes]);
  }

  // 往 JPEG 里插入（或替换）APP1 EXIF 段，保留其他段和压缩数据
  function injectJpeg(input, width, height, when) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (bytes.length < 4 || bytes[0] !== 0xFF || bytes[1] !== 0xD8) return bytes;
    const tiff = buildTiff(width, height, when);
    const payload = catBytes([new Uint8Array([0x45, 0x78, 0x69, 0x66, 0, 0]), tiff]);
    const segLen = payload.length + 2;
    const app1 = catBytes([new Uint8Array([0xFF, 0xE1, (segLen >> 8) & 255, segLen & 255]), payload]);

    const segments = [];
    let pos = 2;
    let sosPos = -1;
    while (pos + 3 < bytes.length) {
      if (bytes[pos] !== 0xFF) break;
      const marker = bytes[pos + 1];
      if (marker === 0xDA) { sosPos = pos; break; }
      const len = (bytes[pos + 2] << 8) | bytes[pos + 3];
      const end = pos + 2 + len;
      segments.push({ marker, bytes: bytes.slice(pos, end) });
      pos = end;
    }
    if (sosPos < 0) return bytes;

    // 去掉所有旧的 APP1（EXIF/XMP），把新的 EXIF 紧跟 SOI（或 APP0 之后）写入，兼容 iOS 相册和平台
    const kept = segments.filter((seg) => seg.marker !== 0xE1).map((seg) => seg.bytes);
    const out = [];
    out.push(bytes.slice(0, 2));
    if (kept.length && segments.find((s) => s.marker === 0xE0)) {
      out.push(kept[0]);
      out.push(app1);
      for (let i = 1; i < kept.length; i++) out.push(kept[i]);
    } else {
      out.push(app1);
      for (const k of kept) out.push(k);
    }
    out.push(bytes.slice(sosPos));
    return catBytes(out);
  }

  global.finishExif = { buildTiff, injectJpeg };
})(typeof globalThis !== "undefined" ? globalThis : window);
