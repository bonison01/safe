// src/lib/barcode.ts
// Barcode helpers shared by Inventory and Invoicing.

/** Removes spaces / line breaks that a scanner or a paste can add */
export const normalizeBarcode = (raw: unknown): string =>
  String(raw ?? "").replace(/[\s\u0000-\u001F]+/g, "").trim();

/** Allowed: letters, digits and - _ . / (3–48 characters). Everything here can be printed as CODE128. */
export const isValidBarcode = (code: string) => /^[A-Za-z0-9\-_./]{3,48}$/.test(code);

export const BARCODE_RULE_TEXT = "Use 3–48 letters or numbers (- _ . / allowed, no spaces).";

/** Check digit for the first 12 digits of an EAN-13 */
export const ean13CheckDigit = (first12: string): number => {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
};

export const isValidEan13 = (code: string) =>
  /^\d{13}$/.test(code) && ean13CheckDigit(code.slice(0, 12)) === Number(code[12]);

const randomDigits = (n: number) => {
  const buf = new Uint32Array(n);
  crypto.getRandomValues(buf);
  return Array.from(buf, (x) => String(x % 10)).join("");
};

/**
 * Creates a new EAN-13 barcode that isn't in `taken`.
 * It starts with "2" — the range kept for in-store codes — so it never clashes with
 * a manufacturer's barcode printed on a product, and every normal scanner reads it.
 */
export const generateBarcode = (taken: Iterable<string | null | undefined> = []): string => {
  const used = new Set(Array.from(taken, (t) => normalizeBarcode(t).toLowerCase()).filter(Boolean));
  for (let i = 0; i < 100; i++) {
    const body = "2" + randomDigits(11);
    const code = body + ean13CheckDigit(body);
    if (!used.has(code)) return code;
  }
  throw new Error("Couldn't create a unique barcode. Please try again.");
};

/** Which symbology to draw: proper EAN-13 when the code is one, otherwise CODE128 */
export const barcodeFormat = (code: string): "EAN13" | "CODE128" => (isValidEan13(code) ? "EAN13" : "CODE128");

/** Finds the product with this barcode (case-insensitive, ignores spaces) */
export function findByBarcode<T extends { barcode?: string | null }>(list: T[], code: unknown): T | undefined {
  const c = normalizeBarcode(code).toLowerCase();
  if (!c) return undefined;
  return list.find((p) => normalizeBarcode(p.barcode).toLowerCase() === c);
}