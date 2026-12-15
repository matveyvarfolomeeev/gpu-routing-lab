import { randomFrom } from "./environments.mjs?v=f6eaa61482c8";
import { textPieces } from "./decoder.mjs?v=f6eaa61482c8";

// A fixed evaluation set separate from the current rated prompt. These examples
// test personal preference on generated text, not generalization beyond the corpus.
const questions = [
  "Сочини историю про кота и поезд.",
  "Зачем агент пробует новое?",
  "Расскажи сказку про белку и лес.",
  "Что такое языковая модель?",
];
const labels = { before: "До обучения", ppo: "PPO", grpo: "GRPO" };
const letters = ["А", "Б", "В"];

export function testPrompts(prompt) {
  const clean = (text) => text.toLowerCase().replace(/[^а-яёa-z0-9]/g, "");
  return questions.filter((p) => clean(p) !== clean(prompt)).slice(0, 3);
}

export function anonymousChoices(preview) {
  const rows = [];
  for (const [method, result] of Object.entries(preview.rows)) {
    const identical = rows.find(
      (v) => v.tokens.join(".") === result.tokens.join("."),
    );
    if (identical) identical.methods.push(method);
    else rows.push({ tokens: result.tokens, methods: [method] });
  }
  const rng = randomFrom(preview.seed ^ 0xbad531e);
  for (let i = rows.length - 1; i > 0; i--) {
    const j = Math.floor((i + 1) * rng());
    [rows[i], rows[j]] = [rows[j], rows[i]];
  }
  return {
    prompt: preview.prompt,
    seed: preview.seed,
    rows,
    choice: rows.length === 1 ? -1 : null,
  };
}

export function blindSummary(history) {
  const count = { before: 0, ppo: 0, grpo: 0 };
  let skipped = 0;
  for (const trial of history) {
    if (trial.choice === null) continue;
    if (trial.choice === -1) skipped++;
    else for (const method of trial.rows[trial.choice].methods) count[method]++;
  }
  return { count, skipped };
}

export function blindView(history, vocab) {
  const last = history.at(-1);
  if (!last) return "";
  const revealed = last.choice !== null;
  const final = revealed && history.length === 3;
  const { count, skipped } = blindSummary(history);
  const variants = last.rows
    .map((v, i) => {
      const text = textPieces(vocab, v.tokens).join("") || "Пустой ответ";
      const title = revealed
        ? v.methods.map((m) => labels[m]).join(" и ")
        : "Вариант " + letters[i];
      const content = `<b>${title}${last.choice === i ? " · ваш выбор" : ""}</b><span>${text}</span>`;
      // Rendering uses only the bundled, checksum-verified vocabulary.
      return revealed
        ? `<div class="st-eval-row ${last.choice === i ? "preferred" : ""}">${content}</div>`
        : `<button type="button" class="st-eval-row" data-preference="${i}">${content}</button>`;
    })
    .join("");
  return `<h2 tabindex="-1">Слепая проверка · ${history.length} из 3</h2>
    <p>${revealed ? "Совпадающие тексты показаны один раз." : "Выберите самый полезный или интересный ответ. Авторы откроются после вашего выбора."} Оценки проверки не меняют веса.</p>
    <h3>${last.prompt}</h3>
    <div class="st-blind-rows">${variants}</div>
    ${last.rows.length === 1 ? "<p>Все три версии дали один и тот же текст. Этот случай считаем ничьей.</p>" : ""}
    ${
      final
        ? `<div class="st-conclusion"><h3>Сколько раз вы выбрали ответ каждой версии</h3>
      <p>Исходная модель — ${count.before}, PPO — ${count.ppo}, GRPO — ${count.grpo}. Без победителя — ${skipped}.</p>
      <p>Если выбранный текст совпал у двух версий, балл получают обе. Это ваши предпочтения на трёх запросах. Полезно проверить больше примеров с разными формулировками.</p>
      ${history.map((v, i) => `<button type="button" class="st-link" data-revisit="${i}">Разобрать вопрос ${i + 1}</button>`).join("")}</div>`
        : ""
    }
    <div class="st-actions">${
      !revealed
        ? '<button data-preference="-1">Нет предпочтения</button>'
        : final
          ? '<button data-action="blindRestart">Другая выборка</button>'
          : '<button class="st-primary" data-action="blindNext">Следующий запрос</button>'
    }
      <button class="st-link" data-action="hideBlind">Свернуть проверку</button>
    </div>`;
}
