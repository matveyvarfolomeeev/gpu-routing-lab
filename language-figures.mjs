import { clippedTerm } from "./language-model.mjs?v=f6eaa61482c8";

const number = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
export const fmt = (n) => number.format(Math.abs(n) < 1e-8 ? 0 : n);
export const signed = (n) => (n > 1e-8 ? "+" : "") + fmt(n);
export const pct = (p) => fmt(100 * p) + "%";

export function tokenTree(probabilities) {
  const [a, b, c, d] = probabilities;
  function node(x, y, label, value, focus = false) {
    return `<g transform="translate(${x}, ${y})" class="${focus ? "focus" : ""}">
      <rect x="-52" y="-25" width="104" height="50" rx="7"/>
      <text y="-4">${label}</text><text class="ll-sub" y="15">${value}</text></g>`;
  }
  return `<svg class="ll-tree" role="img" aria-label="После вопроса модель выбирает число 30 или 15, затем расчёт или остановку. Вероятности четырёх ответов: ${probabilities.map(pct).join(", ")}." viewBox="0 0 448 232">
    <g class="tree-branches">
      <path d="M208 52v12q0 6-6 6h-84q-6 0-6 6v14 M240 52v12q0 6 6 6h84q6 0 6 6v14"/>
      <path d="M96 140v12q0 6-6 6H62q-6 0-6 6v14 M128 140v12q0 6 6 6h28q6 0 6 6v14
        M320 140v12q0 6-6 6h-28q-6 0-6 6v14 M352 140v12q0 6 6 6h28q6 0 6 6v14"/>
    </g>
    ${node(224, 27, "Вопрос", "15% от 200")}
    ${node(112, 115, "30", pct(a + b))} ${node(336, 115, "15", pct(c + d))}
    ${node(56, 203, "Расчёт", pct(a), true)} ${node(168, 203, "Стоп", pct(b))}
    ${node(280, 203, "Расчёт", pct(c))} ${node(392, 203, "Стоп", pct(d))}
  </svg>`;
}

const X = (p) => 51 + p * 390;
function ticks(xLabels, yLabels) {
  return `<g class="ll-axis">${yLabels
    .map(
      ([y, label]) =>
        `<line x1="51" x2="441" y1="${y}" y2="${y}"/><text x="41" y="${y + 4}" text-anchor="end">${label}</text>`,
    )
    .join("")}${xLabels
    .map(
      ([x, label]) =>
        `<text x="${x}" y="218" text-anchor="middle">${label}</text>`,
    )
    .join("")}</g>`;
}

export function clipPlot(old, current, advantage, epsilon) {
  const low = old * (1 - epsilon);
  const high = old * (1 + epsilon);
  const term = (p) => clippedTerm(p / old, advantage, epsilon);
  const extent = Math.max(0.1, Math.abs(advantage) / old);
  const y = (v) => 192 - 164 * (advantage < 0 ? 1 + v / extent : v / extent);
  const grid = [0, 0.25, 0.5, 0.75, 1];
  const points = [0, low, high, 1].map((p) => X(p) + "," + y(term(p).value));
  return `<svg class="ll-plot" viewBox="0 0 466 232" role="img" aria-label="Вклад токена при новой вероятности ${pct(current)} равен ${fmt(term(current).value)}.">
    <rect x="${X(low)}" width="${X(high) - X(low)}" y="20" height="172" fill="#dfe9db"/>
    ${ticks(
      grid.map((v) => [X(v), pct(v)]),
      grid.map((v) => {
        const n = (advantage < 0 ? -1 : 1) * extent * v;
        return [y(n), fmt(n)];
      }),
    )}
    <path d="M${X(0)} ${y(0)} L${X(1)} ${y(term(1).raw)}" class="ll-dashed"/>
    <polyline points="${points.join(" ")}" class="ll-line"/>
    <circle cx="${X(current)}" cy="${y(term(current).value)}" r="6"/>
  </svg>`;
}

export function learningPlot(ppo, grpo, field) {
  const end = ppo.history.length - 1;
  const max = Math.max(end, 1);
  const axis = Array.from({ length: Math.min(max, 4) + 1 }, (_, i) =>
    Math.round((max * i) / Math.min(max, 4)),
  );
  const y = (v) => 192 - 168 * v;
  const line = (run) => {
    const points = run.history.map(
      (point, i) => X(i / max) + "," + y(point[field]),
    );
    return `<polyline points="${points.join(" ")}" class="ll-line ${run.method}"/>
      <circle cx="${X(end / max)}" cy="${y(run.history[end][field])}" r="5" class="${run.method}"/>`;
  };
  return `<svg class="ll-plot" viewBox="0 0 466 232" role="img" aria-label="После ${end} групп PPO — ${pct(ppo.history[end][field])}, GRPO — ${pct(grpo.history[end][field])}.">
    ${ticks(
      axis.map((i) => [X(i / max), i]),
      [0, 0.25, 0.5, 0.75, 1].map((v) => [y(v), pct(v)]),
    )}
    ${line(ppo)}${line(grpo)}</svg>`;
}
