const portable = document.documentElement.dataset.engine === "wasm";
let worker,
  sequence = 0;
const pending = new Map();

function browserCall(route, body) {
  if (!worker) {
    document.querySelector("#compute").textContent =
      "Первый запуск: загружаем Python и модели в браузер (около 18 МБ).";
    worker = new Worker(new URL("./worker.js?v=f7314ed59e32", import.meta.url));
    worker.onmessage = ({ data }) => {
      const job = pending.get(data.id);
      if (!job) return;
      pending.delete(data.id);
      if (data.error) job.reject(Error(data.error));
      else job.resolve(data.result);
    };
    worker.onerror = () => {
      for (const job of pending.values())
        job.reject(
          Error(
            "Не удалось запустить вычисления. Обновите страницу и повторите.",
          ),
        );
      pending.clear();
      worker.terminate();
      worker = null;
    };
  }
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, route, body });
  });
}

const builtInCases = new Map();

async function caseFile(seed, round, phase) {
  const url = new URL(`./duel/${seed}-${round}-${phase}.json`, import.meta.url);
  url.search = new URL(import.meta.url).search;
  const key = url.href;
  if (!builtInCases.has(key)) {
    builtInCases.set(
      key,
      fetch(url)
        .then((response) => {
          if (!response.ok)
            throw Error("Не удалось загрузить ситуацию. Попробуйте ещё раз.");
          return response.json();
        })
        .catch((error) => {
          builtInCases.delete(key);
          throw error;
        }),
    );
  }
  return builtInCases.get(key);
}

export async function request(route, body) {
  if (
    portable &&
    body.seed === 42 &&
    Number.isInteger(body.round) &&
    body.round >= 0 &&
    body.round < 6
  ) {
    if (route === "duel-preview")
      return caseFile(body.seed, body.round, "preview");
    if (route === "duel-reveal") {
      const preview = await caseFile(body.seed, body.round, "preview");
      if (!preview.actions.some((row) => row.batch === body.batch))
        throw Error("Этот ход недоступен.");
      return {
        player: body.batch,
        ...(await caseFile(body.seed, body.round, "reveal")),
      };
    }
  }
  if (portable) return browserCall(route, body);
  const response = await fetch("./api/" + route, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "Ошибка запроса");
  return data;
}

export function closeSession(id) {
  if (!portable)
    navigator.sendBeacon(
      "./api/close",
      new Blob([JSON.stringify({ id })], { type: "application/json" }),
    );
}
