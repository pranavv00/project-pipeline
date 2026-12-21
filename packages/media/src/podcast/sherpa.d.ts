declare module "sherpa-onnx-node" {
  export class OfflineSpeakerDiarization {
    constructor(config: {
      segmentation: { pyannote: { model: string }; numThreads?: number };
      embedding: { model: string; numThreads?: number };
      clustering: { numClusters?: number; threshold?: number };
      minDurationOn?: number;
      minDurationOff?: number;
    });
    readonly sampleRate: number;
    process(samples: Float32Array): { start: number; end: number; speaker: number }[];
  }
}
