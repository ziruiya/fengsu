// 女孩端 PWA 图标生成（public/cast/icon-*.png）。改设计时改这里再跑：node scripts/make-cast-icons.mjs
import sharp from "sharp";

const ACCENT = "#c2185b";
const svg = (size, pad) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
  <rect width="100" height="100" fill="${ACCENT}"/>
  <g transform="translate(${pad} ${pad}) scale(${(100 - 2 * pad) / 100})">
    <rect x="22" y="26" width="56" height="52" rx="6" fill="#fff"/>
    <rect x="22" y="26" width="56" height="12" rx="6" fill="#fde4ee"/>
    <rect x="32" y="18" width="6" height="14" rx="3" fill="#fff"/>
    <rect x="62" y="18" width="6" height="14" rx="3" fill="#fff"/>
    <g fill="${ACCENT}">
      <rect x="30" y="46" width="10" height="8" rx="2"/><rect x="45" y="46" width="10" height="8" rx="2"/>
      <rect x="60" y="46" width="10" height="8" rx="2"/><rect x="30" y="60" width="10" height="8" rx="2"/>
      <rect x="45" y="60" width="10" height="8" rx="2"/>
    </g>
  </g>
</svg>`;

for (const [name, size, pad] of [
  ["icon-192.png", 192, 4],
  ["icon-512.png", 512, 4],
  ["icon-maskable-512.png", 512, 14],
  ["apple-touch-icon.png", 180, 6],
]) {
  await sharp(Buffer.from(svg(size, pad))).resize(size, size).png().toFile(`public/cast/${name}`);
  console.log("wrote", name);
}
