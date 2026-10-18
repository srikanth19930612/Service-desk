// QR codes for asset labels, as a matrix of dark modules (drawn as SVG rects by the label page,
// so no images or inline markup are needed under the content security policy).
import qrcode from "qrcode-generator";

/** Rows of modules, true for dark, for ASCII text such as a link (error correction M). */
export function qrMatrix(text: string): boolean[][] {
  if (!/^[\x20-\x7e]{1,500}$/.test(text)) throw new Error("QR text must be 1 to 500 printable ASCII characters.");
  const qr = qrcode(0, "M");
  qr.addData(text, "Byte");
  qr.make();
  const n = qr.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
}
