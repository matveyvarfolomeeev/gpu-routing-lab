/** Export the same measurements that were displayed by the paired study. */
export function downloadStudy(route, data) {
  const bundle = {
    format: "rl-laboratory/paired-study/1",
    route,
    created: new Date().toISOString(),
    data,
  };
  const text = JSON.stringify(bundle, null, 2);
  const a = document.createElement("a");
  const url = URL.createObjectURL(
    new Blob([text], { type: "application/json" }),
  );
  a.href = url;
  a.download = "rl-" + route + "-paired-study.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
