import { closeSync, openSync, readSync, fstatSync, writeFileSync } from "node:fs";
import sherpa from "sherpa-onnx-node";

// Its own process: the model holds the thread for minutes, and brings its own ONNX runtime.
const [pcm, answer, segments, voices, people] = process.argv.slice(2) as [
  string,
  string,
  string,
  string,
  string,
];
const file = openSync(pcm, "r");
const samples = new Float32Array(fstatSync(file).size / 4);
const bytes = new Uint8Array(samples.buffer);
for (
  let at = 0, read;
  (read = readSync(file, bytes, at, Math.min(1 << 28, bytes.length - at), at));
)
  at += read;
closeSync(file);
const listener = new sherpa.OfflineSpeakerDiarization({
  segmentation: { pyannote: { model: segments }, numThreads: 4 },
  embedding: { model: voices, numThreads: 4 },
  clustering: { numClusters: Number(people), threshold: 0.5 },
  minDurationOn: 0.25,
  minDurationOff: 0.4,
});
writeFileSync(answer, JSON.stringify(listener.process(samples)));
