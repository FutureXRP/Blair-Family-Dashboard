// All money is integer cents. Parse at the input boundary, format at the
// render boundary, integers in between. No floats reach storage or arithmetic.

/** Parse user input like "12", "12.5", "$12.50", "1,240.00" into integer cents. */
export function parseCents(input: string): number | null {
  const cleaned = input.trim().replace(/^\$/, "").replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ""] = cleaned.split(".");
  const centsPart = (frac + "00").slice(0, 2);
  return parseInt(whole, 10) * 100 + parseInt(centsPart, 10);
}

/** Format integer cents as "$12.50". Negative values render as "-$12.50". */
export function formatCents(cents: number): string {
  if (!Number.isInteger(cents)) throw new Error(`formatCents got a non-integer: ${cents}`);
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  return `${sign}$${dollars.toLocaleString("en-US")}.${String(rem).padStart(2, "0")}`;
}

/** Compact form for tight UI: whole dollars drop the ".00". */
export function formatCentsCompact(cents: number): string {
  if (cents % 100 === 0) {
    const sign = cents < 0 ? "-" : "";
    return `${sign}$${Math.floor(Math.abs(cents) / 100).toLocaleString("en-US")}`;
  }
  return formatCents(cents);
}
