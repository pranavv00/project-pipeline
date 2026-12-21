/** Reads the samples of a PCM16 or float32 WAV, mixed down to one channel. */
function samplesOf(file: Buffer) {
  if (file.toString("latin1", 0, 4) !== "RIFF" || file.toString("latin1", 8, 12) !== "WAVE")
    throw new Error("not a WAV file");
  let format: { tag: number; channels: number; rate: number; bits: number } | undefined;
  for (let at = 12; at + 8 <= file.length;) {
    const id = file.toString("latin1", at, at + 4);
    const size = file.readUInt32LE(at + 4);
    const body = at + 8;
    if (id === "fmt ") {
      const tag = file.readUInt16LE(body);
      format = {
        // The extensible form keeps the real tag at the head of its sub-format.
        tag: tag === 0xfffe ? file.readUInt16LE(body + 24) : tag,
        channels: file.readUInt16LE(body + 2),
        rate: file.readUInt32LE(body + 4),
        bits: file.readUInt16LE(body + 14),
      };
    }
    if (id === "data") {
      if (!format) throw new Error("WAV data comes before its format");
      const { tag, channels, rate, bits } = format;
      const kind = `${tag}/${bits}`;
      if (kind !== "1/16" && kind !== "3/32")
        throw new Error(`cannot read WAV format ${tag} at ${bits} bits: use PCM16 or float32`);
      const bytes = bits / 8;
      // A streamed file states no true size, so read to the end of what is there.
      const count = Math.floor(Math.min(size, file.length - body) / (bytes * channels));
      const samples = new Float32Array(count);
      for (let i = 0; i < count; i++)
        for (let c = 0; c < channels; c++) {
          const offset = body + (i * channels + c) * bytes;
          samples[i]! +=
            (bits === 16 ? file.readInt16LE(offset) / 32768 : file.readFloatLE(offset)) / channels;
        }
      return { samples, rate };
    }
    // Chunks start on even bytes.
    at = body + size + (size % 2);
  }
  throw new Error("WAV has no audio data");
}

/**
 * One amplitude per video frame of a WAV, for waveform_reveal: the loudness (RMS)
 * of the sound playing during that frame, with the loudest frame at 1. Give a span
 * to read one line out of a whole narration. Frames past the end of the file are 0.
 */
export function waveform(
  file: Buffer,
  { fps = 30, startMs = 0, endMs }: { fps?: number; startMs?: number; endMs?: number } = {},
): number[] {
  const { samples, rate } = samplesOf(file);
  const until = endMs ?? (samples.length / rate) * 1000;
  if (!(fps > 0 && startMs >= 0 && until >= startMs))
    throw new Error(`no such span: ${startMs} to ${until} ms at ${fps} fps`);
  const frames = Math.round(((until - startMs) * fps) / 1000);
  const loudness = Array.from({ length: frames }, (_, i) => {
    const from = Math.round((startMs / 1000 + i / fps) * rate);
    const to = Math.round((startMs / 1000 + (i + 1) / fps) * rate);
    let sum = 0;
    for (let s = from; s < Math.min(to, samples.length); s++) sum += samples[s]! ** 2;
    return Math.sqrt(sum / Math.max(1, to - from));
  });
  const peak = loudness.reduce((a, b) => Math.max(a, b), 0);
  return loudness.map((v) => (peak ? Math.round((v / peak) * 1000) / 1000 : 0));
}
