import {
  challengeLink,
  linkTo,
  missions,
  snapshot,
} from "./experiment-record.mjs?v=7034fe93f325";

export const draftPrefix = "rl-draft.1.";
const inMemory = new Map();

function validForecast(route, state, value) {
  if (
    value?.seed !== state.seed ||
    value.scenario !== state.scenario ||
    value.metric !== missions[route].metric ||
    !["min", "max"].includes(value.direction) ||
    !Number.isFinite(value.target)
  )
    return null;
  const { seed, scenario, metric, direction, target } = value;
  return { seed, scenario, metric, direction, target };
}

export function readDraft(route) {
  if (inMemory.has(route)) return inMemory.get(route);
  try {
    const saved = JSON.parse(localStorage.getItem(draftPrefix + route));
    if (!saved || !Number.isFinite(saved.date)) return null;
    const state = snapshot(route, saved);
    if (saved.against?.length)
      state.against = snapshot(route, {
        ...state,
        actions: saved.against,
      }).actions;
    const forecast = validForecast(route, state, saved.forecast);
    if (!state.actions.length && !forecast) return null;
    return { ...state, forecast, date: saved.date };
  } catch {
    return null;
  }
}

export function saveDraft(route, state, prediction, against) {
  const draft = {
    ...snapshot(route, state),
    forecast: validForecast(route, state, prediction),
    date: Date.now(),
  };
  if (against?.length) draft.against = against;
  if (!draft.actions.length && !draft.forecast) return null;
  try {
    localStorage.setItem(draftPrefix + route, JSON.stringify(draft));
    inMemory.delete(route);
  } catch {
    draft.memory = true;
    inMemory.set(route, draft);
  }
  return draft;
}

// A reset or a finish in an older tab must not discard a newer attempt.
export function clearDraft(route, owned) {
  if (!owned) return;
  const saved = readDraft(route);
  if (
    !saved ||
    saved.date !== owned.date ||
    resumeLink(route, saved) !== resumeLink(route, owned)
  )
    return;
  try {
    localStorage.removeItem(draftPrefix + route);
    inMemory.delete(route);
  } catch {
    inMemory.set(route, null);
  }
}

export function resumeLink(route, draft) {
  const href = draft.against
    ? challengeLink(route, { ...draft, actions: draft.against }, draft.actions)
    : linkTo(route, draft);
  return href + "&resume=1";
}

export function matchingDraft(route, state) {
  const draft = readDraft(route);
  return draft && state && resumeLink(route, draft) === resumeLink(route, state)
    ? draft
    : null;
}
