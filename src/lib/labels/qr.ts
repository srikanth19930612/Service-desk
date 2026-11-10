// QR codes for asset labels, as a matrix of dark modules (drawn as SVG rects by the label page,
// so no images or inline markup are needed under the content security policy).
import qrcode from "qrcode-generator";

/** Rows of modules, true for dark, for ASCII text such as a link (error correction M). */
export function qrMatrix(text: string, maxLength = 500): boolean[][] {
  if (!/^[\x20-\x7e]+$/.test(text) || text.length > maxLength) throw new Error(`QR text must be 1 to ${maxLength} printable ASCII characters.`);
  const qr = qrcode(0, "M");
  qr.addData(text, "Byte");
  qr.make();
  const n = qr.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
}
