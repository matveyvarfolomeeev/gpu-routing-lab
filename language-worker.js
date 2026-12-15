import { replicate } from "./language-model.mjs?v=635aeac41e47";

onmessage = ({ data }) => {
  const { votes, rounds, settings } = data;
  postMessage(replicate(votes, rounds, settings));
  close();
};
