const portable = document.documentElement.dataset.engine === "wasm";
let worker,
  sequence = 0;
const pending = new Map();

export function canPrepareEngine() {
  return portable && !worker;
}

function browserCall(route, body) {
  if (!worker) {
    const status = document.querySelector("#compute");
    function reset(error) {
      for (const job of pending.values()) job.reject(error);
      pending.clear();
      worker?.terminate();
      worker = null;
      status.hidden = true;
    }
    worker = new Worker(new URL("./worker.js?v=f6eaa61482c8", import.meta.url));
    worker.onmessage = ({ data }) => {
      if (data.bootError) {
        reset(Error(data.bootError));
        return;
      }
      if (data.phase) {
        status.textContent = data.phase;
        status.hidden = data.ready === true;
        return;
      }
      const job = pending.get(data.id);
      if (!job) return;
      pending.delete(data.id);
      if (data.error) job.reject(Error(data.error));
      else job.resolve(data.result);
    };
    worker.onerror = () =>
      reset(
        Error(
          "Не удалось запустить вычисления. Проверьте соединение и повторите.",
        ),
      );
  }
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, route, body });
  });
}

const builtInCases = new Map();

async function packedFile(path) {
  const url = new URL(path, import.meta.url);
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
  const mission = body.mission ?? "burst";
  if (
    portable &&
    body.seed === 42 &&
    ["burst", "rollout", "fanout"].includes(mission) &&
    Array.isArray(body.moves) &&
    body.moves.length <= 2 &&
    body.moves.every((a) => [0, 8, 16, 32, 64, 128].includes(a))
  ) {
    const prefix = mission === "burst" ? "42" : mission + "-42";
    if (route === "episode-preview" && !body.moves.length)
      return packedFile(`./episode/${prefix}-preview.json`);
    if (route === "episode-replay") {
      const [initial, ...history] = await Promise.all([
        packedFile(`./episode/${prefix}-preview.json`),
        ...body.moves.map((_, i) => {
          const path = body.moves.slice(0, i + 1).join(".");
          return packedFile(`./episode/${prefix}-step-${path}.json`);
        }),
      ]);
      return { initial, history };
    }
    if (
      route === "episode-step" &&
      body.moves.length < 2 &&
      [0, 8, 16, 32, 64, 128].includes(body.batch)
    )
      return packedFile(
        `./episode/${prefix}-step-${[...body.moves, body.batch].join(".")}.json`,
      );
  }
  if (
    portable &&
    body.seed === 42 &&
    Number.isInteger(body.round) &&
    body.round >= 0 &&
    body.round < 6
  ) {
    if (route === "duel-preview")
      return packedFile(`./duel/${body.seed}-${body.round}-preview.json`);
    if (route === "duel-reveal") {
      const preview = await packedFile(
        `./duel/${body.seed}-${body.round}-preview.json`,
      );
      if (!preview.actions.some((row) => row.batch === body.batch))
        throw Error("Этот ход недоступен.");
      return {
        player: body.batch,
        ...(await packedFile(`./duel/${body.seed}-${body.round}-reveal.json`)),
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
