#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const size = 512;
const scale = 4;
const width = size * scale;
const height = size * scale;
const pixels = new Uint8ClampedArray(width * height * 4);

drawIcon();
writeFileSync("assets/extension-icon.png", encodePng(downsample(pixels, width, height, scale), size, size));

function drawIcon() {
  fill([13, 18, 23, 255]);

  drawRoundedRect(24, 24, 464, 464, 92, (x, y) => {
    const t = y / size;
    return lerpColor([15, 20, 26, 255], [27, 37, 45, 255], t);
  });

  drawRoundedRect(76, 84, 360, 372, 54, [5, 8, 12, 82]);
  drawRoundedRect(92, 92, 328, 344, 44, (x, y) => {
    const tx = x / size;
    const ty = y / size;
    return lerpColor([25, 169, 177, 255], [15, 120, 157, 255], Math.min(1, tx * 0.36 + ty * 0.74));
  });

  drawRoundedRect(130, 148, 252, 38, 19, [223, 250, 252, 58]);
  drawRoundedRect(130, 214, 252, 28, 14, [223, 250, 252, 42]);
  drawRoundedRect(130, 270, 188, 28, 14, [223, 250, 252, 34]);

  drawRoundedRect(174, 62, 164, 86, 38, [8, 30, 45, 255]);
  drawRoundedRect(204, 86, 104, 36, 18, [246, 253, 255, 255]);
  drawRoundedRect(220, 96, 72, 16, 8, [25, 169, 177, 255]);

  drawPinAccent();

  drawRoundedStroke(24, 24, 464, 464, 92, [255, 255, 255, 24], 3);
}

function drawPinAccent() {
  const gold = [255, 205, 74, 255];
  const goldDark = [226, 150, 40, 255];
  const white = [255, 247, 199, 255];

  drawPolygon(
    [
      [350, 102],
      [438, 102],
      [438, 190],
    ],
    (x, y) => lerpColor(gold, goldDark, (x + y - 452) / 176),
  );
  drawPolygon(
    [
      [438, 102],
      [438, 190],
      [472, 156],
    ],
    [252, 220, 102, 255],
  );
  drawCircle(398, 146, 17, white);
  drawCircle(398, 146, 8, [16, 121, 151, 255]);
}

function fill(color) {
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = color[0];
    pixels[i + 1] = color[1];
    pixels[i + 2] = color[2];
    pixels[i + 3] = color[3];
  }
}

function drawRoundedRect(x, y, w, h, r, colorOrFn) {
  const sx = Math.floor(x * scale);
  const sy = Math.floor(y * scale);
  const ex = Math.ceil((x + w) * scale);
  const ey = Math.ceil((y + h) * scale);
  const sr = r * scale;

  for (let py = sy; py < ey; py++) {
    for (let px = sx; px < ex; px++) {
      const lx = px - sx;
      const ly = py - sy;
      const dx = Math.max(sr - lx, 0, lx - (w * scale - sr));
      const dy = Math.max(sr - ly, 0, ly - (h * scale - sr));

      if (dx * dx + dy * dy <= sr * sr) {
        const color = typeof colorOrFn === "function" ? colorOrFn(px / scale, py / scale) : colorOrFn;
        blend(px, py, color);
      }
    }
  }
}

function drawRoundedStroke(x, y, w, h, r, color, strokeWidth) {
  const sw = strokeWidth * scale;
  drawRoundedRect(x, y, w, h, r, color);
  drawRoundedRect(x + strokeWidth, y + strokeWidth, w - strokeWidth * 2, h - strokeWidth * 2, Math.max(0, r - strokeWidth), [0, 0, 0, 0]);

  for (let py = Math.floor((y + strokeWidth) * scale); py < Math.ceil((y + h - strokeWidth) * scale); py++) {
    for (let px = Math.floor((x + strokeWidth) * scale); px < Math.ceil((x + w - strokeWidth) * scale); px++) {
      const ix = Math.floor(px);
      const iy = Math.floor(py);
      const idx = (iy * width + ix) * 4;
      if (pixels[idx + 3] === 0 && sw > 0) {
        pixels[idx] = lerp(pixels[idx], 13, 1);
        pixels[idx + 1] = lerp(pixels[idx + 1], 18, 1);
        pixels[idx + 2] = lerp(pixels[idx + 2], 23, 1);
        pixels[idx + 3] = 255;
      }
    }
  }
}

function drawCircle(cx, cy, radius, color) {
  const sx = Math.floor((cx - radius) * scale);
  const sy = Math.floor((cy - radius) * scale);
  const ex = Math.ceil((cx + radius) * scale);
  const ey = Math.ceil((cy + radius) * scale);
  const rr = radius * scale * radius * scale;

  for (let py = sy; py < ey; py++) {
    for (let px = sx; px < ex; px++) {
      const dx = px - cx * scale;
      const dy = py - cy * scale;
      if (dx * dx + dy * dy <= rr) {
        blend(px, py, color);
      }
    }
  }
}

function drawPolygon(points, colorOrFn) {
  const scaled = points.map(([x, y]) => [x * scale, y * scale]);
  const minX = Math.floor(Math.min(...scaled.map(([x]) => x)));
  const maxX = Math.ceil(Math.max(...scaled.map(([x]) => x)));
  const minY = Math.floor(Math.min(...scaled.map(([, y]) => y)));
  const maxY = Math.ceil(Math.max(...scaled.map(([, y]) => y)));

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (pointInPolygon(x, y, scaled)) {
        const color = typeof colorOrFn === "function" ? colorOrFn(x / scale, y / scale) : colorOrFn;
        blend(x, y, color);
      }
    }
  }
}

function pointInPolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const xi = points[i][0];
    const yi = points[i][1];
    const xj = points[j][0];
    const yj = points[j][1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function blend(x, y, color) {
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const idx = (Math.floor(y) * width + Math.floor(x)) * 4;
  const alpha = color[3] / 255;
  const inv = 1 - alpha;
  pixels[idx] = color[0] * alpha + pixels[idx] * inv;
  pixels[idx + 1] = color[1] * alpha + pixels[idx + 1] * inv;
  pixels[idx + 2] = color[2] * alpha + pixels[idx + 2] * inv;
  pixels[idx + 3] = Math.min(255, color[3] + pixels[idx + 3] * inv);
}

function downsample(source, sourceWidth, sourceHeight, factor) {
  const target = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let oy = 0; oy < factor; oy++) {
        for (let ox = 0; ox < factor; ox++) {
          const idx = ((y * factor + oy) * sourceWidth + (x * factor + ox)) * 4;
          r += source[idx];
          g += source[idx + 1];
          b += source[idx + 2];
          a += source[idx + 3];
        }
      }
      const count = factor * factor;
      const out = (y * size + x) * 4;
      target[out] = Math.round(r / count);
      target[out + 1] = Math.round(g / count);
      target[out + 2] = Math.round(b / count);
      target[out + 3] = Math.round(a / count);
    }
  }
  return target;
}

function encodePng(rgba, w, h) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr(w, h)),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function ihdr(w, h) {
  const data = Buffer.alloc(13);
  data.writeUInt32BE(w, 0);
  data.writeUInt32BE(h, 4);
  data[8] = 8;
  data[9] = 6;
  return data;
}

function chunk(type, data) {
  const typeBuffer = Buffer.from(type);
  const length = Buffer.alloc(4);
  const crc = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])) >>> 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function crc32(buffer) {
  let crc = ~0;
  for (const byte of buffer) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return ~crc;
}

function lerpColor(a, b, t) {
  const clamped = Math.max(0, Math.min(1, t));
  return [
    Math.round(lerp(a[0], b[0], clamped)),
    Math.round(lerp(a[1], b[1], clamped)),
    Math.round(lerp(a[2], b[2], clamped)),
    Math.round(lerp(a[3], b[3], clamped)),
  ];
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}
