// Civil dates are mapped onto midnight UTC so a local daylight-saving change
// cannot turn a one-day interval into 23 or 25 hours.
function dayNumber(text: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || text.startsWith("0000")) return null;
  const value = Date.parse(text + "T00:00:00Z");
  if (
    !Number.isFinite(value) ||
    new Date(value).toISOString().slice(0, 10) !== text
  )
    return null;
  return value / 86400000;
}
export function elapsedDays(start: string, end: string) {
  const first = dayNumber(start),
    last = dayNumber(end);
  return first === null || last === null ? null : last - first;
}
export const radices = [2, 8, 10, 16] as const;
const digits = "0123456789ABCDEF";
export function baseValues(text: string, base: number) {
  const raw = text.trim().toUpperCase();
  const unsigned = raw.replace(/^[+-]/, "");
  if (!radices.some((n) => n === base) || !unsigned || unsigned.length > 128)
    return null;
  let total = 0n;
  for (const char of unsigned) {
    const digit = digits.indexOf(char);
    if (digit < 0 || digit >= base) return null;
    total = total * BigInt(base) + BigInt(digit);
  }
  if (raw.startsWith("-")) total = -total;
  return radices.map((radix) => ({
    radix,
    value: total.toString(radix).toUpperCase(),
  }));
}

function field(value: string) {
  return /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim()) ? Number(value) : NaN;
}
export function mortgage(principal: string, annual: string, term: string) {
  const p = field(principal),
    annualPercent = field(annual),
    n = field(term);
  if (
    !(p > 0 && p <= 1e12) ||
    !(annualPercent >= 0 && annualPercent <= 100) ||
    !Number.isInteger(n) ||
    n < 1 ||
    n > 1200
  )
    return null;
  const rate = annualPercent / 1200;
  // Stable for rates near zero; negative exponent avoids overflow on long loans.
  const fixed =
    rate === 0 ? p / n : (p * rate) / -Math.expm1(-n * Math.log1p(rate));
  return {
    fixed,
    fixedInterest: Math.max(0, fixed * n - p),
    first: p / n + p * rate,
    last: (p / n) * (1 + rate),
    decliningInterest: (p * rate * (n + 1)) / 2,
  };
}

export function estimateTax(taxable: string, rate: string, quick: string) {
  const income = field(taxable),
    percent = field(rate),
    deduction = field(quick);
  if (
    !(income >= 0 && income <= 1e12) ||
    !(percent >= 0 && percent <= 100) ||
    !(deduction >= 0 && deduction <= 1e12)
  )
    return null;
  return Math.max(0, (income * percent) / 100 - deduction);
}
