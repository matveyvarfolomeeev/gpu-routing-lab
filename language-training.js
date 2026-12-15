import { sheet, panelTabs, icon } from "./ui.js?v=f6eaa61482c8";
import { answers, defaults, sigmoid, train } from "./language-model.mjs?v=f6eaa61482c8";
import {
  fmt,
  pct,
  signed,
  learningPlot,
  tokenTree,
} from "./language-figures.mjs?v=f6eaa61482c8";
import { downloadStudy } from "./study-export.js?v=f6eaa61482c8";

const sources = {
  human: "Оценки человека",
  check: "Проверка числа",
  length: "За вторую строку",
};
const rules = {
  human:
    "Побеждает то, что понравилось судье. Его веса получены из трёх сравнений.",
  check:
    "Награда 1 за число 30 и 0 за число 15. Пояснение не влияет на награду.",
  length:
    "Награда 1 за вторую строку, даже если в ней ошибка. Короткий ответ даёт 0.",
};
const label = (id) =>
  answers[id].number +
  (answers[id].reason ? " с пояснением" : " без пояснения");

function options(values, selected) {
  return values
    .map(
      (value) =>
        `<option value="${value}" ${value === selected ? "selected" : ""}>${fmt(value)}</option>`,
    )
    .join("");
}

function describe(ppo, grpo, rounds) {
  if (!rounds)
    return "Обе модели начинают с одной политики. Запустите первую группу и проверьте, как изменилась вероятность числа 30.";
  const sentence = [ppo, grpo].map((run) => {
    const before = run.history[0];
    const after = run.history.at(-1);
    const delta = after.correct - before.correct;
    return `<b>${run.method.toUpperCase()}</b> · награда ${fmt(before.reward)} → ${fmt(after.reward)}, верное число ${signed(100 * delta)} п. п.`;
  });
  const drift = [ppo, grpo].some((run) => {
    const first = run.history[0],
      last = run.history.at(-1);
    return last.reward > first.reward && last.correct < first.correct;
  });
  return (
    sentence.join("<br>") +
    `<p>${
      drift
        ? "Хотя бы у одной модели награда выросла, а шанс верного числа упал. Модель нашла способ заработать баллы в ущерб решению задачи. Так можно заметить подмену цели."
        : "Сравните с другим правилом награды или начальным числом. По одному вопросу и одному запуску нельзя выбрать лучший алгоритм."
    }</p>`
  );
}

function replications(result) {
  return `<div class="scroll" tabindex="0"><table><thead><tr><th>Алгоритм</th><th>Шанс верного числа в среднем</th><th>От минимума до максимума</th><th>Награда выросла, точность упала</th></tr></thead>
    <tbody>${["ppo", "grpo"]
      .map((method) => {
        const { mean, min, max, drift } = result[method];
        return `<tr><th>${method.toUpperCase()}</th><td>${pct(mean)}</td><td>${pct(min)} – ${pct(max)}</td><td>${drift} из 32</td></tr>`;
      })
      .join("")}</tbody></table></div>
    <p>Поменяли только случайные числа для выбора ответов. Разброс показывает, как сильно результат зависит от того, что попало в группы. Новые задачи здесь не проверялись. Все 32 пары доступны в JSON.</p>`;
}

function firstGroup(panel, ppo, grpo) {
  const left = ppo.groups[0],
    right = grpo.groups[0];
  if (!left) {
    panel.replaceChildren();
    return;
  }
  const ids = [...new Set(left.batch.map((row) => row.id))];
  const contrast = left.batch.findIndex(
    (row, i) => row.advantages[0] * right.batch[i].advantages[0] < -1e-8,
  );
  panel.innerHTML = `<h2>Одна группа глазами двух алгоритмов</h2>
    <p>Посмотрите на первый набор ответов, пока обе модели одинаковы. Каждая кнопка — один из выпавших вариантов. Выберите его и проследите, что произошло с вероятностью первого числа.</p>
    <div class="ll-toggle">${ids
      .map(
        (id) =>
          `<button data-response="${id}">${label(id)} · ×${left.batch.filter((r) => r.id === id).length}</button>`,
      )
      .join("")}</div>
    <div class="ll-signal" role="status"></div>`;
  const buttons = panel.querySelectorAll("[data-response]");
  function show(id) {
    for (const b of buttons)
      b.setAttribute("aria-pressed", String(Number(b.dataset.response) === id));
    const index = left.batch.findIndex((row) => row.id === id);
    const reward = left.batch[index].reward;
    const a = left.batch[index].advantages[0];
    const b = right.batch[index].advantages[0];
    const { center, spread } = right.group;
    const signal = (v) =>
      Math.abs(v) < 1e-8 ? "нет сигнала" : v > 0 ? "повысить" : "снизить";
    const before = left.epochs[0].tokens[2 * index].before;
    const after = (run) => {
      const { old, epochs } = run.groups[0];
      const logit = old[0] + run.settings.rate * epochs[0].gradient[0];
      return pct(sigmoid(answers[id].features[0] ? logit : -logit));
    };
    const reason =
      a * b < -1e-8
        ? "Одна награда дала противоположные сигналы. Ответ превысил один ориентир и не дотянул до другого."
        : "Даже если один ответ даёт сигнал повысить вероятность числа, другие ответы могут перевесить его. В нашей задаче рост вероятности 30 одновременно уменьшает вероятность 15.";
    panel.querySelector(".ll-signal").innerHTML =
      `<p>За «${label(id)}» судья дал <b>${fmt(reward)}</b>. До обучения вероятность числа ${answers[id].number} была <b>${pct(before)}</b>.</p>
      <div class="ll-reasons">
        <div><h3>PPO</h3><p>Критик ещё не обучен, его прогноз равен нулю.</p>
          <strong>${fmt(reward)} − 0 = ${signed(a)}</strong>
          <p>Сигнал от примера — <b>${signal(a)}</b>.<br>После общего шага — <b>${after(ppo)}</b>.</p></div>
        <div><h3>GRPO</h3><p>Среднее по группе ${fmt(center)}, разброс ${fmt(spread)}.</p>
          <strong>${spread < 1e-10 ? "Оценки равны, A = 0" : `(${fmt(reward)} − ${fmt(center)}) / ${fmt(spread)} ≈ ${signed(b)}`}</strong>
          <p>Сигнал от примера — <b>${signal(b)}</b>.<br>После общего шага — <b>${after(grpo)}</b>.</p></div>
      </div>
      <p>${reason} На параметры действуют все примеры сразу. Здесь показан первый шаг, на графике каждая группа уже прошла четыре шага.</p>`;
  }
  for (const b of buttons) b.onclick = () => show(Number(b.dataset.response));
  show(left.batch[Math.max(0, contrast)].id);
}

function comparison(ppo, grpo) {
  const columns = [ppo.history[0], ppo.history.at(-1), grpo.history.at(-1)];
  const metrics = [
    ["Верное число", (v) => pct(v.correct)],
    ["30 с расчётом", (v) => pct(v.probabilities[0])],
    ["Есть пояснение", (v) => pct(v.explained)],
    ["Средняя награда", (v) => fmt(v.reward)],
    ["KL от старта", (v) => fmt(v.kl)],
  ];
  return `<table class="ll-scores"><thead><tr><th>Метрика</th><th>Старт</th><th>PPO</th><th>GRPO</th></tr></thead>
    <tbody>${metrics.map(([name, read]) => `<tr><th>${name}</th>${columns.map((col) => `<td>${read(col)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}

function trace(inspection, run, round, epoch) {
  const group = run.groups[round - 1];
  const step = group.epochs[epoch - 1];
  const method = run.method.toUpperCase();
  const clipped = step.tokens.filter((t) => t.clipped).length;
  const baseline = group.critic
    ? `Критик до числа ожидал ${fmt(group.critic[0])}, после 30 — ${fmt(group.critic[1])}, после 15 — ${fmt(group.critic[2])}. Из награды вычитается прогноз перед каждым действием.`
    : `Средняя награда группы ${fmt(group.group.center)}, стандартное отклонение ${fmt(group.group.spread)}. ${group.group.spread < 1e-10 ? "Сигнал от награды нулевой, возможен только вклад KL." : "Внутри одного ответа оба токена получают одинаковое преимущество."}`;
  inspection.innerHTML = `<p><b>${method} · группа ${round} · проход ${epoch}.</b> ${baseline}</p>
    <p>Ограничение сработало у ${clipped} из ${step.tokens.length} решений. ${epoch === 1 ? "На первом проходе вероятности ещё совпадают со старыми. Откройте четвёртый проход." : "Вклад измеряется до усреднения и штрафа KL."}</p>
    <div class="scroll" tabindex="0"><table class="ll-trace"><thead><tr><th>Ответ</th><th>Выбор</th><th>R</th><th>A</th><th>Старая</th><th>Текущая</th><th>ρ</th><th>Вклад</th><th>Clip</th></tr></thead>
    <tbody>${step.tokens
      .map((t, i) => {
        const row = group.batch[Math.floor(i / 2)];
        const decision =
          t.state === 0 ? answers[t.id].number : t.action ? "Пояснить" : "Стоп";
        return `<tr class="${t.clipped ? "is-clipped" : ""}">
        ${i % 2 === 0 ? `<th rowspan="2">${i / 2 + 1}. ${label(t.id)}</th>` : ""}
        <td>${decision}</td><td>${fmt(row.reward)}</td><td>${signed(t.advantage)}</td>
        <td>${pct(t.before)}</td><td>${pct(t.now)}</td><td>${fmt(t.ratio)}</td>
        <td>${signed(t.value)}</td><td>${t.clipped ? "Да" : "Нет"}</td></tr>`;
      })
      .join("")}</tbody></table></div>
    <p class="ll-caption">R — итоговая награда. A — преимущество. ρ — текущая вероятность выбранного токена, делённая на старую. Вклад равен меньшему из ρA и clip(ρ, 1 − ε, 1 + ε)A. Все вычисления идут до округления.</p>
    <p>Целевая функция после вычета штрафа — <b>${fmt(step.value)}</b>. На этом проходе штраф равен ${fmt(run.settings.beta)} × ${fmt(step.kl)}. Градиент для трёх параметров модели — [${step.gradient.map(signed).join(", ")}].</p>`;
}

export function mountTraining(root, votes, demo, next) {
  root.innerHTML = `<h1>Чему научится <em>ваша модель?</em></h1>
    <p class="ll-lead">Сколько будет 15% от 200? Выберите награду и обучите две модели на одном вопросе.</p>
    <div class="ll-controls">
      <div class="ll-toggle">${Object.entries(sources)
        .map(
          ([v, name]) =>
            `<button data-source="${v}" aria-pressed="${v === "human"}">${name}</button>`,
        )
        .join("")}</div>
      <p id="ll-rule"></p><div id="ll-demo">${demo}</div>

      <div class="ll-actions">
        <button class="ll-primary" data-rounds="1">Одна группа</button>
        <button data-rounds="10">Ещё 10 групп</button>
        <button class="lab-tool" data-reset>${icon("redo")}Сначала</button>
     ${sheet(
       "study-settings",
       "Параметры",
       `<div class="ll-settings">
        <label>Ответов в группе<select id="size">${options([4, 8, 16], 8)}</select></label>
        <label>Коридор ε<select id="epsilon">${options([0.1, 0.2, 0.4], 0.2)}</select></label>
        <label>Штраф за KL · β<select id="beta">${options([0, 0.1, 0.5, 1], 0.1)}</select></label>
        <label>Начальное число<select id="seed">${options([42, 101, 314, 7001, 9001], 42)}</select></label></div>
        <p>Чем больше β, тем сильнее штраф за уход от стартовой модели. ε определяет ширину коридора PPO-Clip для обоих алгоритмов. Изменение условий начинает опыт заново. При одном начальном числе запуск воспроизводится.</p>
       <div class="lab-actions"><button data-dismiss class="lab-main">Готово</button></div>`,
       { title: "Условия обучения", symbol: "adjust" },
     )}
        <button class="ll-text" data-counter>Опыт с плохой наградой</button>
      </div>
    </div>
    <div class="ll-results">
      <div><div class="ll-plot-head"><h2>Ход обучения</h2>
      <select aria-label="Что показать на графике" id="metric"><option value="correct">Верное число</option><option value="explained">Есть пояснение</option></select></div>
      <div id="ll-chart"></div>
      <div class="ll-key"><span class="ppo">PPO</span><span class="grpo">GRPO</span><small>По горизонтали — число групп</small></div></div>
      <div class="ll-sheet"><h2 id="ll-count"></h2><div id="ll-table"></div>
      <p class="ll-caption">Вероятности и средняя награда рассчитаны по всем четырём вариантам ответа на этот вопрос.</p></div>
    </div>
    <div class="ll-note" id="ll-comment" role="status"></div>
    <div id="replication" hidden><button data-repeat>Проверить на 32 запусках</button><div id="replicas" role="status"></div></div>
    <div id="ll-analysis">
    ${panelTabs("learning", "Разбор обучения", [
      {
        id: "group",
        label: "Первый шаг",
        icon: "compare",
        html: '<div id="first-group"></div>',
      },
      {
        id: "tokens",
        label: "По токенам",
        icon: "series",
        html: `<div id="ll-inspect"><div class="ll-settings">
      <label>Алгоритм<select id="algorithm"><option value="grpo">GRPO</option><option value="ppo">PPO</option></select></label>
      <label>Группа<select id="round"></select></label>
      <label>Проход<select id="epoch">${options([1, 2, 3, 4], 4)}</select></label></div>
      <div id="trace"></div></div>`,
      },
      {
        id: "paths",
        label: "Пути ответов",
        icon: "map",
        html: `<div class="ll-results" id="trees"></div>
      <p>Первое разветвление — число. Второе — переход к пояснению или остановка. В нижнем ряду указана вероятность всего ответа, то есть произведение вероятностей обоих выборов.</p>`,
      },
    ])}</div>${sheet(
      "training-math",
      "Математика обучения",
      `<p>Обе модели стартуют с одних и тех же вероятностей. В первой группе они получают одинаковые ответы. Дальше случайные числа остаются общими, но каждая модель выбирает по своему распределению, поэтому ответы могут разойтись.</p>
      <p>В каждой группе ответы выбираются с возвращением. Три параметра — логиты выбора числа 30, продолжения после 30 и продолжения после 15. Вероятность получается через сигмоиду. Всё после второго выбора задано шаблоном.</p>
      <p>PPO использует критика из трёх чисел. Вначале прогнозы равны нулю. После группы каждый посещённый прогноз сдвигается на половину расстояния к средней итоговой награде ответов, которые прошли через него. На время обновления политики прогнозы зафиксированы.</p>
      <p>GRPO рассчитывает преимущество по всем ответам этой группы. Дисперсия делится на размер группы. Когда σ меньше 10⁻¹⁰, все преимущества полагаем нулевыми.</p>
      <p>Делаем четыре прохода градиентного подъёма с шагом 0,9 на одной группе. Цель каждого — среднее PPO-Clip по двум решениям каждого ответа минус β × KL(текущая || стартовая). KL вычисляется точно как сумма p × ln(p / q) по четырём ответам. p — текущая вероятность, q — стартовая.</p>
      <p>Пример расчёта градиента. Если вероятность 30 равна 0,4 и выпало 30, производная логарифма этой вероятности по первому логиту равна 1 − 0,4 = 0,6. Если выпало 15, она равна 0 − 0,4 = −0,4. Умножаем её на ρA. На плато вклад в градиент нулевой. Усредняем по решениям, вычитаем градиент штрафа, умножаем на шаг и прибавляем к логиту.</p>
      <p>Общий штраф здесь позволяет отдельно сравнить способы получения преимущества. В классическом RLHF с PPO штраф часто включают в награду за токены. В исходном GRPO используют оценку KL по выборке. Настоящие языковые модели работают со словарём из множества токенов, большим числом вопросов и нейросетями. Результат этого опыта относится к одной задаче.</p>`,
      { wide: true },
    )}
    <div class="ll-actions">${next}<a href="./studio.html">Дообучить Transformer</a><button data-export-study>Скачать расчёты JSON</button></div>`;
  const get = (id) => root.querySelector("#" + id);
  const runs = {};
  const repeat = root.querySelector("[data-repeat]");
  const replicas = get("replicas");
  let worker;
  repeat.onclick = () => {
    repeat.disabled = true;
    replicas.textContent =
      "Повторяем обучение с 32 разными начальными числами…";
    function failed() {
      repeat.disabled = false;
      replicas.textContent =
        "Серию не удалось запустить. Обновите страницу и повторите.";
    }
    try {
      worker = new Worker(new URL("./language-worker.js?v=f6eaa61482c8", import.meta.url), {
        type: "module",
      });
      worker.onerror = failed;
      worker.onmessage = ({ data }) => {
        runs.replications = data;
        replicas.innerHTML = replications(data);
        repeat.hidden = true;
      };
      worker.postMessage({ votes, rounds, settings: runs.ppo.settings });
    } catch {
      failed();
    }
  };
  let source = "human";
  let rounds = 0;
  const key = "rl-training.1";
  const controls = ["size", "epsilon", "beta", "seed"];
  try {
    const stored = JSON.parse(localStorage.getItem(key));
    if (
      stored &&
      stored.votes === votes.join(".") &&
      Number.isInteger(stored.rounds) &&
      stored.rounds >= 0 &&
      stored.rounds <= 60 &&
      Object.hasOwn(sources, stored.source)
    ) {
      source = stored.source;
      rounds = stored.rounds;
      for (const name of controls) {
        if (
          [...get(name).options].some((o) => Number(o.value) === stored[name])
        )
          get(name).value = stored[name];
      }
    }
  } catch {
    /* The lesson also runs without persistent storage. */
  }
  function chart() {
    get("ll-chart").innerHTML = learningPlot(
      runs.ppo,
      runs.grpo,
      get("metric").value,
    );
  }
  function inspect() {
    if (rounds)
      trace(
        get("trace"),
        runs[get("algorithm").value],
        Number(get("round").value),
        Number(get("epoch").value),
      );
  }
  function render() {
    worker?.terminate();
    delete runs.replications;
    get("replication").hidden = !rounds;
    repeat.disabled = repeat.hidden = false;
    replicas.replaceChildren();
    const settings = { source };
    for (const name of controls) settings[name] = Number(get(name).value);
    for (const method of ["ppo", "grpo"])
      runs[method] = train(method, votes, rounds, settings);
    root
      .querySelectorAll("[data-source]")
      .forEach((el) =>
        el.setAttribute("aria-pressed", String(el.dataset.source === source)),
      );
    get("ll-rule").textContent = rules[source];
    get("ll-demo").hidden = source !== "human";
    get("ll-count").textContent = "Групп обработано — " + rounds;
    get("ll-table").innerHTML = comparison(runs.ppo, runs.grpo);
    get("ll-comment").innerHTML = describe(runs.ppo, runs.grpo, rounds);
    firstGroup(get("first-group"), runs.ppo, runs.grpo);
    try {
      localStorage.setItem(
        key,
        JSON.stringify({ ...settings, rounds, votes: votes.join(".") }),
      );
    } catch {
      /* All computations stay available in memory. */
    }
    get("trees").innerHTML = Object.values(runs)
      .map(
        (run) =>
          `<figure><figcaption>${run.method.toUpperCase()}</figcaption>${tokenTree(run.history.at(-1).probabilities)}</figure>`,
      )
      .join("");
    get("ll-analysis").hidden = !rounds;
    get("round").innerHTML = options(
      Array.from({ length: rounds }, (_, i) => i + 1),
      rounds,
    );
    root.querySelectorAll("[data-rounds]").forEach((el) => {
      el.disabled = rounds + Number(el.dataset.rounds) > 60;
    });
    root.querySelector("[data-export-study]").disabled = !rounds;
    chart();
    inspect();
  }
  function restart() {
    rounds = 0;
    render();
  }
  root.querySelectorAll("[data-source]").forEach(
    (el) =>
      (el.onclick = () => {
        if (source !== el.dataset.source) {
          source = el.dataset.source;
          restart();
        }
      }),
  );
  root.querySelectorAll("[data-rounds]").forEach(
    (el) =>
      (el.onclick = () => {
        rounds += Number(el.dataset.rounds);
        render();
        root.querySelector(".ll-results").scrollIntoView({ block: "nearest" });
      }),
  );
  root.querySelector("[data-counter]").onclick = () => {
    source = "length";
    for (const name of controls) get(name).value = defaults[name];
    get("metric").value = "correct";
    rounds = 10;
    render();
    get("ll-comment").scrollIntoView({ block: "nearest" });
  };
  root.querySelector("[data-reset]").onclick = restart;
  root.querySelector("[data-export-study]").onclick = () =>
    downloadStudy("llm", { answers, ...runs });
  get("metric").onchange = chart;
  for (const name of controls) get(name).onchange = restart;
  for (const name of ["algorithm", "round", "epoch"])
    get(name).onchange = inspect;
  render();
}
