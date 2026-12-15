import { replicate } from "./language-model.mjs?v=7034fe93f325";

onmessage = ({ data }) => {
  const { votes, rounds, settings } = data;
  postMessage(replicate(votes, rounds, settings));
  close();
};
