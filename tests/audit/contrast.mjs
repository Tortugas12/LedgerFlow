// WCAG AA contrast for every text/background pair the UI uses, in all 10 themes.
import fs from "node:fs";
import path from "node:path";
import { ROOT, recorder } from "./lib.mjs";

const { check, finish } = recorder("contrast");
const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
const parse = (v) => {
  if (v.startsWith("#")) return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16)).concat(1);
  return v.match(/[\d.]+/g).map(Number);
};
const over = (f, b) => [0, 1, 2].map((i) => f[i] * f[3] + b[i] * (1 - f[3])).concat(1);
const lum = (c) => [0, 1, 2].map((i) => c[i] / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
for (const m of css.matchAll(/html\[data-theme="([\w-]+)"\]\[data-mode="(\w+)"\] \{([^}]+)\}/g)) {
  const v = Object.fromEntries([...m[3].matchAll(/--([\w-]+):\s*([^;]+);/g)].map((q) => [q[1], parse(q[2])]));
  const low = [];
  const pair = (f, b, min, base = "surface") => { const bg = over(v[b], v[base]); const r = ratio(over(v[f], bg), bg); if (r < min) low.push(`${f} on ${b} ${r.toFixed(2)}<${min}`); };
  for (const b of ["bg", "surface", "surface-2", "surface-3"]) for (const f of ["text", "text-muted"]) pair(f, b, 4.5);
  for (const f of ["positive", "negative", "warning", "info", "accent"]) for (const b of ["surface", "surface-2"]) pair(f, b, 4.5);
  for (const f of ["positive", "negative", "warning", "info"]) pair(f, `${f}-soft`, 4.5);
  pair("accent-text", "accent", 4.5);
  for (const c of ["chart-1", "chart-2", "chart-3"]) pair(c, "surface", 3);
  check(`CON-${m[1]}-${m[2]}`, `${m[1]} ${m[2]} meets AA`, low.length === 0, low);
}
finish();
