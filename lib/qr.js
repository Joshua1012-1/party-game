// QR 코드를 SVG로 만들어 준다 (외부 인터넷 없이 동작)
// QR 인코더: Kazuhiko Arase (MIT license), qrcode-terminal 패키지에 포함된 버전 사용
const QRCode = require('./qrcode');
const QRErrorCorrectLevel = require('./qrcode/QRErrorCorrectLevel');

function qrSvg(text) {
  const qr = new QRCode(-1, QRErrorCorrectLevel.M);
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount(), q = 4, size = n + q * 2;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + q} ${r + q}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">` +
    `<rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
module.exports = { qrSvg };
