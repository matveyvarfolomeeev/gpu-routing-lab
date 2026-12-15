import { sheet, icon } from "./ui.js?v=f6eaa61482c8";
import { downloadStudy } from "./study-export.js?v=f6eaa61482c8";
import { request } from "./transport.js?v=f6eaa61482c8";

export const challenges = {
  burst: {
    title: "Всплеск запросов",
    question: "Сколько успеет GPU между всплесками?",
    design:
      "За 100 мс интенсивность меняется пять раз. Приходы генерируются открытым пуассоновским потоком, длительности операций выбираются из замеров Tesla T4.",
  },
  fanout: {
    title: "Веер вызовов",
    question:
      "Сохранится ли ваша стратегия, когда сразу несколько десятков запросов занимают очередь?",
    design:
      "Использованы группы из публичного журнала Mooncake ToolAgent. Из 16 секунд исходных времён прихода строится окно 160 мс. Число одновременных запросов сохраняется. Обслуживание задаёт отдельный профиль CNN на T4.",
  },
  rollout: {
    title: "Выкладка модели",
    question:
      "Когда переключить размер батча, если тот же запрос скоро станет дороже?",
    design:
      "Окно длится 220 мс. Момент выкладки зависит от seed. Уведомление приходит за 20 мс до переключения. Для запросов после него время инференса умножается на 2,8. Это синтетическое изменение измеренного профиля.",
  },
};
const fmt = (v, d = 1) =>
  Number(v).toLocaleString("ru-RU", { maximumFractionDigits: d });
const labels = {
  custom: "Ваше правило",
  alone: "Только инференс",
  fixed: "Правило до 32",
  q: "Q-learning",
  ddqn: "Double DQN",
  ppo: "PPO",
};
function sizes(selected) {
  return [0, 8, 16, 32, 64, 128]
    .map(
      (s) =>
        `<option value="${s}" ${s === selected ? "selected" : ""}>${s || "Ждать"}</option>`,
    )
    .join("");
}

export function missionHeading(mission, seed) {
  const c = challenges[mission];
  return `<div class="ep-mission-lead"><label>Сценарий<select data-ep-mission>${Object.entries(
    challenges,
  )
    .map(
      ([id, m]) =>
        `<option value="${id}" ${mission === id ? "selected" : ""}>${m.title}</option>`,
    )
    .join(
      "",
    )}</select></label><div><h2>${c.question}</h2><div class="lab-actions"><button class="lab-tool" data-ep-open-protocol type="button">${icon("science")} Проверить правило</button>
    ${sheet(
      "gpu-method",
      "Данные и метод",
      `<p>${c.design}</p><p>Seed ${seed}. Сравниваем совместное использование GPU при приоритете FIFO-инференса: максимизируем фоновые примеры при доле просрочек до 1% за окно. Дедлайн ответа — 12 мс. Одна видеокарта выполняет одну операцию одновременно. В SIRIUS авторы исследуют пространственное совмещение и передачу памяти, в Berth — подачу ядер с учётом SLO. Здесь проверяется точка уступки между микробатчами.</p>
    <p>${mission === "fanout" ? "В комплекте 64 непересекающихся окна. Seed выбирает окно, размеры входов CNN и выборки длительностей. Токены и время исполнения исходного LLM в модель не входят. " : ""}<a href="https://www.usenix.org/conference/atc25/presentation/wang-jiali" target="_blank" rel="noopener noreferrer">SIRIUS ↗</a> · <a href="https://arxiv.org/html/2611.25091v1" target="_blank" rel="noopener noreferrer">Berth ↗</a> · <a href="https://github.com/kvcache-ai/Mooncake/tree/main/FAST25-release" target="_blank" rel="noopener noreferrer">Mooncake FAST’25 ↗</a></p>`,
      { symbol: "book", title: `Как устроен поток и откуда данные` },
    )}</div></div></div>`;
}

export function telemetry(p) {
  const phase =
    p.mission === "rollout"
      ? p.deployed
        ? "Новая модель обслуживает запросы. Стоимость ×2,8."
        : p.notice
          ? "Получено уведомление о выкладке."
          : "Выкладка ещё не объявлена."
      : "";
  const window =
    p.mission === "fanout" && p.trace_start_ms !== null
      ? `Начало исходного окна: ${fmt(p.trace_start_ms / 1000)} с.`
      : "";
  if (!phase && !window) return "";
  return `<p class="ep-research-signal">${phase || window} Доля времени инференса за последние 50 мс: <b>${fmt(100 * p.observed_load)}%</b>.</p>`;
}

function report(r) {
  const n = r.rows.length;
  const byId = Object.fromEntries(r.summary.map((m) => [m.id, m]));
  const score = byId.custom;
  const impossible = n - byId.alone.safe;
  const title =
    r.split === "holdout"
      ? "Проверка зафиксированного правила"
      : "Настройка правила";
  const max = Math.max(
    1,
    ...r.rows.flatMap((row) => [row.metrics[0].work, row.metrics[2].work]),
  );
  const delta = (v) => (v > 0 ? "+" : "") + fmt(v);
  return `<div class="ep-rule-result"><div class="ep-rule-title"><h4>${title}</h4><small>${n} независимых окон</small></div>
    <div class="ep-rule-figures"><div><strong>${score.safe} / ${n}</strong><span>окон в лимите</span></div>
    <div><strong>${fmt(score.work)}</strong><span>примеров за окно</span></div><div><strong>${delta(r.paired_delta)}</strong><span>к фиксированному 32, парная разница</span></div></div>
    <figure class="ep-pairs"><figcaption>Полезная работа на одинаковых потоках</figcaption><small>Шкала от 0 до ${fmt(max, 0)} завершённых примеров за окно.</small><div class="ep-pair-key"><b></b> Ваше правило <i></i> Фиксированный 32</div>
    <div class="ep-pair-bars">${r.rows
      .map((row) => {
        const a = row.metrics[0],
          b = row.metrics[2];
        return `<div title="Seed ${row.seed} · правило ${a.work} · фикс. 32 ${b.work}"><div><b style="height:${(100 * a.work) / max}%"></b><i style="height:${(100 * b.work) / max}%"></i></div><small>${row.seed}</small></div>`;
      })
      .join("")}</div></figure>
    <p>95% интервал парной средней разницы по примерам: [${delta(r.paired_interval[0])}; ${delta(r.paired_interval[1])}]. Без фоновой работы нарушений лимита: ${impossible} из ${n} окон. В каждом окне оцениваются собственные решения политики на одной общей трассе.</p>
    ${sheet("gpu-metrics", "Все измерения", `<div class="ep-table" tabindex="0"><table><thead><tr><th>Политика</th><th>В лимите</th><th>Примеров/окно</th><th>Просрочки</th><th>Медиана p99, мс</th></tr></thead><tbody>${r.summary.map((m) => `<tr><th>${labels[m.id]}</th><td>${m.safe}/${n}</td><td>${fmt(m.work)}</td><td>${m.misses}/${m.receipts}</td><td>${fmt(m.median_p99, 2)}</td></tr>`).join("")}</tbody></table></div><p>Лимит проверяется в каждом целом окне по всем принятым запросам. Интервал получен из 2 000 бутстрэп-выборок целых пар окон. На малом числе окон интервал зависит от состава выборки. Политики получают одинаковые приходы и выборки из одного профиля устройства. После просмотра результаты этих окон уже известны игроку.</p>`, { wide: true, symbol: "series" })}</div>`;
}

export function mountProtocol(host, mission) {
  const c = challenges[mission];
  host.innerHTML = `<div class="ep-rulelab"><h3 tabindex="-1">Сработает ли правило на другом потоке?</h3><div class="ep-rule-body">
    <p>В миссии «${c.title}» правило принимает решения на свободной GPU. Выберите предел батча для тихого потока и для перегрузки. Условие проверяется на каждом ходу по работе уже обслуженных запросов за 50 мс.</p>
    <form class="ep-rule-form"><label>При низкой нагрузке<select name="quiet">${sizes(64)}</select></label><label>При высокой нагрузке<select name="busy">${sizes(8)}</select></label>
    <label>Порог загрузки, %<input type="number" name="threshold" min="0" max="200" value="35" step="1" required></label>
    ${mission === "rollout" ? '<label class="ep-check"><input name="notice" type="checkbox" checked> Считать уведомление сигналом перегрузки</label>' : ""}
    <button class="primary" type="submit">Проверить на 4 потоках</button></form>
    <p data-ep-rule-status role="status"></p><div data-ep-development></div><button hidden type="button" class="ep-holdout" data-ep-holdout>Зафиксировать и проверить на 12 новых потоках</button><div data-ep-held></div><button hidden type="button" data-ep-transfer>Испытать то же правило в двух других миссиях</button><div data-ep-transfer-results></div><button hidden type="button" data-ep-download>Скачать результаты исследования</button>
    </div></div>`;
  const form = host.querySelector("form"),
    state = host.querySelector("[data-ep-rule-status]"),
    hold = host.querySelector("[data-ep-holdout]");
  const transfer = host.querySelector("[data-ep-transfer]");
  let held = null,
    development = null;
  const transfers = {};
  const download = host.querySelector("[data-ep-download]");
  download.onclick = () => {
    if (!held) return;
    downloadStudy("lab", {
      mission,
      frozen_rule: held.rule,
      protocol: {
        deadline_ms: 12,
        limit_fraction: 0.01,
        bootstrap_pairs: 2000,
        fixed_control_batch: 32,
        rule_history_ms: 50,
      },
      units: {
        work: "completed background examples",
        served: "requests",
        receipts: "requests",
        misses: "requests",
        peak_queue: "waiting requests",
        p99_ms: "ms",
        median_p99: "ms",
        duration_s: "s",
        safe: "windows within limit",
        paired_delta: "examples per window",
        paired_interval: "examples per window",
        threshold: "inference work / 50 ms",
      },
      development,
      holdout: held,
      transfer: transfers,
    });
  };
  let last = null,
    locked = false,
    running = false;
  async function run(split) {
    if (
      running ||
      locked ||
      !form.reportValidity() ||
      (split === "holdout" && !last)
    )
      return;
    const rule =
      split === "holdout"
        ? last
        : {
            quiet: Number(form.elements.quiet.value),
            busy: Number(form.elements.busy.value),
            threshold: Number(form.elements.threshold.value) / 100,
            notice: !!form.elements.notice?.checked,
          };
    running = true;
    const controls = form.querySelectorAll("select,input,button");
    controls.forEach((e) => (e.disabled = true));
    hold.disabled = true;
    state.textContent = "Воспроизводим потоки для всех политик…";
    try {
      const data = await request("episode-benchmark", { mission, rule, split });
      if (!form.isConnected) return;
      host.querySelector(
        split === "holdout" ? "[data-ep-held]" : "[data-ep-development]",
      ).innerHTML = report(data);
      locked = split === "holdout";
      last = rule;
      hold.hidden = locked;
      if (!locked) development = data;
      if (locked) {
        held = data;
        download.hidden = false;
        transfer.hidden = false;
      }
      state.textContent = locked
        ? "Правило зафиксировано до проверки. Результаты сохранены на экране в течение этой сессии."
        : "Проверка завершена. Меняйте правило или откройте контрольный набор один раз.";
    } catch (e) {
      if (form.isConnected)
        state.textContent = "Не удалось выполнить сравнение. " + e.message;
    } finally {
      running = false;
      controls.forEach((e) => (e.disabled = locked));
      hold.disabled = locked;
    }
  }
  form.oninput = () => {
    last = null;
    hold.hidden = true;
    host.querySelector("[data-ep-development]").replaceChildren();
    state.textContent = "Правило изменено. Повторите настройку.";
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    void run("development");
  };
  hold.onclick = () => void run("holdout");
  transfer.onclick = async () => {
    if (running || !held) return;
    running = true;
    transfer.disabled = true;
    state.textContent = "Проверяем перенос с неизменными параметрами…";
    try {
      const data = [held];
      for (const other of Object.keys(challenges)) {
        if (other === mission) continue;
        transfers[other] ??= await request("episode-benchmark", {
          mission: other,
          rule: last,
          split: "holdout",
        });
        data.push(transfers[other]);
      }
      if (!form.isConnected) return;
      const rows = data.map((r) => {
        const custom = r.summary.find((row) => row.id === "custom");
        const fixed = r.summary.find((row) => row.id === "fixed");
        const scale = 3.6 / r.duration_s;
        const cell = (m) =>
          `<td><b>${m.safe}/${r.rows.length}</b><small>${fmt((m.work * scale) / 1000, 2)} млн/ч</small></td>`;
        return `<tr><th>${challenges[r.mission].title}</th>${cell(custom)}${cell(fixed)}</tr>`;
      });
      host.querySelector("[data-ep-transfer-results]").innerHTML =
        `<h4>Перенос между нагрузками</h4><div class="ep-table" tabindex="0"><table><caption>Окна в лимите и миллионы примеров в час</caption><thead><tr><th>Миссия</th><th>Ваше правило</th><th>Фикс. 32</th></tr></thead><tbody>${rows.join("")}</tbody></table></div><p>Здесь скорость приведена к часу, чтобы сравнить окна разной длины. Правило зафиксировано на этапе настройки в миссии «${c.title}».</p>`;
      state.textContent = "Проверка переноса завершена.";
      transfer.hidden = true;
    } catch (e) {
      state.textContent = "Не удалось проверить перенос. " + e.message;
    } finally {
      running = false;
      transfer.disabled = false;
    }
  };
}
