let runtime;

async function initialize() {
  importScripts("./runtime/pyodide.js");
  const py = await loadPyodide({
    indexURL: new URL("./runtime/", location.href).href,
  });
  await py.loadPackage("autograd");
  const response = await fetch("./simulator.zip?v=3d34d20d753b");
  if (!response.ok) throw Error("Не удалось загрузить модель GPU.");
  py.unpackArchive(await response.arrayBuffer(), "zip", {
    extractDir: "/home/pyodide",
  });
  py.runPython("import json\nfrom gpurouting.lab.service import api");
  return py;
}
onmessage = async ({ data }) => {
  try {
    runtime ??= initialize();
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
