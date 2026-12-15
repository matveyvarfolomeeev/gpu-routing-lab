let runtime;

async function archive() {
  const response = await fetch("./simulator.zip?v=f6eaa61482c8");
  if (!response.ok) throw Error("Не удалось загрузить модель GPU.");
  return response.arrayBuffer();
}

async function initialize() {
  postMessage({
    phase:
      "Готовим симулятор GPU. Python, библиотеки и модели займут около 18 МБ.",
  });
  // Count decoded resources, including local HTTP cache hits, not network bytes.
  let observer;
  if (
    typeof PerformanceObserver !== "undefined" &&
    PerformanceObserver.supportedEntryTypes?.includes("resource")
  ) {
    let bytes = 0;
    observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        bytes += entry.decodedBodySize || 0;
      if (bytes > 0)
        postMessage({
          phase: `Готовим симулятор GPU. Загружено ${(bytes / 1048576).toFixed(1).replace(".", ",")} из ≈ 18 МБ.`,
        });
    });
    observer.observe({ type: "resource" });
  }
  let py, model;
  try {
    importScripts("./runtime/pyodide.js");
    // Let Pyodide fetch wheels during boot while the model archive loads separately.
    [py, model] = await Promise.all([
      loadPyodide({
        indexURL: new URL("./runtime/", location.href).href,
        packages: ["autograd"],
      }),
      archive(),
    ]);
  } finally {
    observer?.disconnect();
  }
  postMessage({ phase: "Открываем профиль Tesla T4 и чекпойнты агентов." });
  py.unpackArchive(model, "zip", {
    extractDir: "/home/pyodide",
  });
  py.runPython("import json\nfrom gpurouting.lab.service import api");
  postMessage({ phase: "Движок готов", ready: true });
  return py;
}
onmessage = async ({ data }) => {
  try {
    runtime ??= initialize().catch((error) => {
      postMessage({
        bootError:
          "Не удалось загрузить вычислительный модуль. Проверьте соединение и повторите. " +
          error.message,
      });
      throw error;
    });
    const py = await runtime;
    if (data.route === "prepare") {
      postMessage({ id: data.id, result: true });
      return;
    }
    py.globals.set("_payload", JSON.stringify(data.body));
    py.globals.set("_route", data.route);
    const result = py.runPython(
      "json.dumps(api(_route, json.loads(_payload)), allow_nan=False)",
    );
    postMessage({ id: data.id, result: JSON.parse(result) });
  } catch (error) {
    postMessage({
      id: data.id,
      error: String(error.message).trim().split("\n").at(-1),
    });
  }
};
