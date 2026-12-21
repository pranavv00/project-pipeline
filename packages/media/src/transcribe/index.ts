import { readFile } from "node:fs/promises";
import { fileDigest } from "./model";
import {
  assembleTranscript,
  type Recognition,
  type ReportTranscription,
  type Transcriber,
  type TranscriptionRequest,
} from "./transcript";

export type {
  Recognition,
  Transcriber,
  TranscriptionRequest,
  TranscriptionReport,
  ReportTranscription,
} from "./transcript";
export { WhisperCppTranscriber } from "./whisper";
export { NoWordsHeardError } from "./transcript";

/** Offline JSON fixture mapping cut SHA-256 to an array of recognised cut-time words. */
export class FakeTranscriber implements Transcriber {
  constructor(
    private readonly fixtureFile: string,
    private readonly report?: ReportTranscription,
  ) {}
  async transcribe(input: TranscriptionRequest) {
    const digest = await fileDigest(input.cutFile);
    const fixtures = JSON.parse(await readFile(this.fixtureFile, "utf8")) as Record<
      string,
      Recognition[]
    >;
    const words = fixtures[digest];
    if (!words) throw new Error(`No transcript fixture for cut SHA-256 ${digest}`);
    return assembleTranscript(
      input,
      { name: "fake", model: "fixture", modelSha256: null },
      words,
      this.report,
    );
  }
}
