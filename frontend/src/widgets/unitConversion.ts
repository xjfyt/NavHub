export type Unit = { symbol: string; factor: number; zero?: number };

// Values in each family pass through one reference unit (m, kg, °C or byte).
export const UNITS: Record<string, Unit[]> = {
  长度: [
    { symbol: "m", factor: 1 },
    { symbol: "cm", factor: 0.01 },
    { symbol: "mm", factor: 0.001 },
    { symbol: "km", factor: 1000 },
    { symbol: "in", factor: 0.0254 },
    { symbol: "ft", factor: 0.3048 },
    { symbol: "mi", factor: 1609.344 },
  ],
  质量: [
    { symbol: "kg", factor: 1 },
    { symbol: "斤", factor: 0.5 },
    { symbol: "g", factor: 0.001 },
    { symbol: "lb", factor: 0.45359237 },
    { symbol: "oz", factor: 0.028349523125 },
  ],
  温度: [
    { symbol: "°C", factor: 1 },
    { symbol: "°F", factor: 5 / 9, zero: 32 },
    { symbol: "K", factor: 1, zero: 273.15 },
  ],
  存储: [
    { symbol: "GiB", factor: 2 ** 30 },
    { symbol: "MiB", factor: 2 ** 20 },
    { symbol: "KiB", factor: 2 ** 10 },
    { symbol: "GB", factor: 1e9 },
    { symbol: "MB", factor: 1e6 },
    { symbol: "kB", factor: 1e3 },
    { symbol: "B", factor: 1 },
  ],
};

export function convertValue(input: string, from: Unit, to: Unit): string {
  const text = input.trim();
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return "";
  const base = (Number(text) - (from.zero ?? 0)) * from.factor;
  const result = base / to.factor + (to.zero ?? 0);
  if (!Number.isFinite(result)) return "";
  if (to.zero && Math.abs(result) < Number.EPSILON * to.zero) return "0";
  return String(Number(result.toPrecision(12)));
}
