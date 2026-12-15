import { replicate } from "./language-model.mjs?v=f6eaa61482c8";

onmessage = ({ data }) => {
  const { votes, rounds, settings } = data;
  postMessage(replicate(votes, rounds, settings));
  close();
};
