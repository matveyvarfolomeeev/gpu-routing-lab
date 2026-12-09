let runtime;

async function initialize() {
  postMessage({
    phase:
      "Первый полный расчёт: загружаем Python в браузер. Движок и модели займут около 18 МБ.",
  });
  importScripts("./runtime/pyodide.js");
  const py = await loadPyodide({
    indexURL: new URL("./runtime/", location.href).href,
  });
  postMessage({ phase: "Подготавливаем численные библиотеки." });
  await py.loadPackage("autograd");
  postMessage({ phase: "Открываем профиль Tesla T4 и чекпойнты агентов." });
  const response = await fetch("./simulator.zip?v=d1c45fa993da");
  if (!response.ok) throw Error("Не удалось загрузить модель GPU.");
  py.unpackArchive(await response.arrayBuffer(), "zip", {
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
