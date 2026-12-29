import {
  CRAFT_RULES,
  CraftReport,
  FOOTAGE_SCHEMA_VERSION,
  NORMALISED_FORMAT,
  type AspectRatio,
  type CraftFinding,
  type CraftRuleId,
  type CutMs,
  type EditPlan,
} from "@studio/core";
import { probeStreamsAndFrames, scanSignals, type IntervalSec } from "./probe";
import { measureVoiceSync } from "./sync";

const asCutMs = (ms: number): CutMs => Math.max(0, Math.round(ms)) as CutMs;

function pushFinding(
  findings: CraftFinding[],
  ruleId: CraftRuleId,
  reason: string,
  atMs: number | null,
) {
  findings.push({
    rule: ruleId,
    severity: CRAFT_RULES[ruleId].severity,
    reason,
    atMs: atMs === null ? null : asCutMs(atMs),
  });
}

function containedInBlack(freeze: IntervalSec, blackStretches: IntervalSec[]): boolean {
  // Allow ~1.5 frames of boundary skew because blackdetect stops at the last black
  // frame's PTS while freezedetect closes on the next changed frame's PTS.
  return blackStretches.some(
    (b) => freeze.startSec >= b.startSec - 0.05 && freeze.endSec <= b.endSec + 0.05,
  );
}

export interface CheckRenderFileOptions {
  /** Expected aspect ratio for resolution checks. Defaults to `"9:16"`. */
  aspect?: AspectRatio;
  /** Expected duration from the plan, when known. */
  expectedDurationMs?: number;
  /** Override `freezedetect` noise ratio for tuning experiments. */
  freezeNoise?: number;
  /** The longest still picture to accept, when it is not the rule's own. */
  maxFrozenSec?: number;
}

export interface CheckRenderInput {
  file: string;
  plan: EditPlan;
  cutFile: string;
  freezeNoise?: number;
  /** The longest still picture to accept, when it is not the rule's own. */
  maxFrozenSec?: number;
  /** Which of the plan's aspects this file was rendered for. Defaults to `plan.aspects[0]`. */
  aspect?: AspectRatio;
}

/**
 * Run every rendered-file check that needs no `EditPlan` or `cutFile`: format,
 * resolution, constant frame rate from timestamps, audio format, A/V duration
 * sync, optional plan length, loudness, true peak, black and frozen stretches.
 */
export async function checkRenderFile(
  file: string,
  options: CheckRenderFileOptions = {},
): Promise<CraftReport> {
  const findings: CraftFinding[] = [];
  const aspect: AspectRatio = options.aspect ?? "9:16";
  const freezeNoise = options.freezeNoise ?? CRAFT_RULES.render_frozen_stretch.threshold.noise;

  const info = await probeStreamsAndFrames(file);
  const hasVideo = info.videoCodec !== null;
  const hasAudio = info.audioCodec !== null;

  // Video codec & pixel format.
  const wantVideo = CRAFT_RULES.render_video_format.threshold;
  if (!hasVideo) {
    pushFinding(findings, "render_video_format", "File has no video stream.", null);
  } else {
    const problems: string[] = [];
    if (info.videoCodec !== wantVideo.videoCodec) {
      problems.push(`codec is ${info.videoCodec} (wanted ${wantVideo.videoCodec})`);
    }
    if (info.pixelFormat !== wantVideo.pixelFormat) {
      problems.push(
        `pixel format is ${info.pixelFormat ?? "missing"} (wanted ${wantVideo.pixelFormat})`,
      );
    }
    if (problems.length > 0) {
      pushFinding(findings, "render_video_format", `Video format ${problems.join(" and ")}.`, null);
    }
  }

  // Resolution.
  const wantSize = CRAFT_RULES.render_resolution.threshold.sizes[aspect];
  if (hasVideo && (info.width !== wantSize.width || info.height !== wantSize.height)) {
    pushFinding(
      findings,
      "render_resolution",
      `Resolution is ${info.width}x${info.height} (wanted ${wantSize.width}x${wantSize.height} for ${aspect}).`,
      null,
    );
  }

  // Constant frame rate from actual decoded frame timestamps.
  if (hasVideo) {
    const { fps, maxFrameDeltaErrorMs, maxMeanFpsError } =
      CRAFT_RULES.render_constant_fps.threshold;
    const expectedDeltaMs = 1000 / fps;
    const pts = info.frameTimestampsSec;
    if (pts.length < 2) {
      pushFinding(
        findings,
        "render_constant_fps",
        `Only ${pts.length} video frame(s) found; cannot verify constant ${fps} fps.`,
        null,
      );
    } else {
      let worstDeltaMs = 0;
      let worstErrorMs = 0;
      let worstAtSec = 0;
      // FFmpeg's MP4 muxer with `-use_editlist 0` and AAC 48 kHz stores the
      // 1024-sample priming delay (21.33 ms) by shifting video frame 1 onward
      // while leaving frame 0 at 0 ms. Treat that exact frame-0 gap as priming
      // rather than VFR, while still enforcing constant cadence from frame 1 on.
      const firstGapMs = (pts[1]! - pts[0]!) * 1000;
      const aacPrimingShift =
        pts.length >= 3 &&
        info.sampleRate === 48000 &&
        Math.abs(firstGapMs - (expectedDeltaMs + 1024 / 48)) <= maxFrameDeltaErrorMs;
      const startIndex = aacPrimingShift ? 2 : 1;
      for (let i = startIndex; i < pts.length; i++) {
        const deltaMs = (pts[i]! - pts[i - 1]!) * 1000;
        const errMs = Math.abs(deltaMs - expectedDeltaMs);
        if (errMs > worstErrorMs) {
          worstErrorMs = errMs;
          worstDeltaMs = deltaMs;
          worstAtSec = pts[i]!;
        }
      }
      const meanStart = aacPrimingShift ? 1 : 0;
      const spanSec = pts.at(-1)! - pts[meanStart]!;
      const meanFps = spanSec > 0 ? (pts.length - 1 - meanStart) / spanSec : 0;
      const problems: string[] = [];
      if (worstErrorMs > maxFrameDeltaErrorMs) {
        problems.push(
          `frame step reached ${worstDeltaMs.toFixed(1)} ms at ${(worstAtSec * 1000).toFixed(0)} ms (wanted ${expectedDeltaMs.toFixed(1)} ± ${maxFrameDeltaErrorMs} ms)`,
        );
      }
      if (Math.abs(meanFps - fps) > maxMeanFpsError) {
        problems.push(
          `mean frame rate is ${meanFps.toFixed(3)} fps (wanted ${fps} ± ${maxMeanFpsError})`,
        );
      }
      if (problems.length > 0) {
        pushFinding(
          findings,
          "render_constant_fps",
          `Non-constant frame rate: ${problems.join("; ")}.`,
          worstAtSec * 1000,
        );
      }
    }
  }

  // Audio codec, sample rate, and stereo layout.
  const wantAudio = CRAFT_RULES.render_audio_format.threshold;
  if (!hasAudio) {
    pushFinding(findings, "render_audio_format", "File has no audio stream.", null);
  } else {
    const problems: string[] = [];
    if (info.audioCodec !== wantAudio.audioCodec) {
      problems.push(`codec is ${info.audioCodec} (wanted ${wantAudio.audioCodec})`);
    }
    if (info.sampleRate !== wantAudio.sampleRate) {
      problems.push(
        `sample rate is ${info.sampleRate ?? "missing"} Hz (wanted ${wantAudio.sampleRate} Hz)`,
      );
    }
    if (info.channels !== wantAudio.channels) {
      problems.push(`channels is ${info.channels} (wanted ${wantAudio.channels} stereo)`);
    }
    if (problems.length > 0) {
      pushFinding(findings, "render_audio_format", `Audio format ${problems.join(", ")}.`, null);
    }
  }

  // Audio vs video stream duration.
  if (hasVideo && hasAudio && info.videoDurationSec !== null && info.audioDurationSec !== null) {
    const diffMs = Math.abs(info.videoDurationSec - info.audioDurationSec) * 1000;
    const { maxDiffMs } = CRAFT_RULES.render_av_sync.threshold;
    if (diffMs > maxDiffMs) {
      pushFinding(
        findings,
        "render_av_sync",
        `Audio (${Math.round(info.audioDurationSec * 1000)} ms) and video (${Math.round(info.videoDurationSec * 1000)} ms) differ by ${Math.round(diffMs)} ms (wanted <= ${maxDiffMs} ms).`,
        Math.min(info.videoDurationSec, info.audioDurationSec) * 1000,
      );
    }
  }

  // Duration vs expected plan length.
  if (options.expectedDurationMs !== undefined && info.videoDurationSec !== null) {
    const actualMs = info.videoDurationSec * 1000;
    // A film holds whole frames. Without this, the 21 ms that AAC adds to a file with no edit
    // list pushed about one good edit in nine past the limit.
    const { fps } = NORMALISED_FORMAT;
    const plannedMs = (Math.round((options.expectedDurationMs * fps) / 1000) * 1000) / fps;
    const diffMs = Math.abs(actualMs - plannedMs);
    const { maxDiffMs } = CRAFT_RULES.render_duration.threshold;
    if (diffMs > maxDiffMs) {
      pushFinding(
        findings,
        "render_duration",
        `Rendered duration is ${Math.round(actualMs)} ms, differing from plan duration ${options.expectedDurationMs} ms by ${Math.round(diffMs)} ms (wanted <= ${maxDiffMs} ms).`,
        Math.min(actualMs, options.expectedDurationMs),
      );
    }
  }

  // Loudness, true peak, black stretches, and frozen stretches.
  const blackRule = CRAFT_RULES.render_black_stretch.threshold;
  const maxFrozenSec =
    options.maxFrozenSec ?? CRAFT_RULES.render_frozen_stretch.threshold.maxDurationSec;
  const scan = await scanSignals(file, {
    hasVideo,
    hasAudio,
    videoDurationSec: info.videoDurationSec,
    blackDurationSec: blackRule.maxDurationSec,
    blackPixelThreshold: blackRule.pixelThreshold,
    blackPictureThreshold: blackRule.pictureThreshold,
    freezeDurationSec: maxFrozenSec,
    freezeNoise,
  });

  if (hasAudio) {
    const { targetLufs, toleranceLu } = CRAFT_RULES.render_loudness.threshold;
    if (scan.loudnessLufs === null || !Number.isFinite(scan.loudnessLufs)) {
      pushFinding(
        findings,
        "render_loudness",
        `Could not measure integrated loudness (got ${String(scan.loudnessLufs)}; wanted ${targetLufs} ± ${toleranceLu} LUFS).`,
        null,
      );
    } else if (Math.abs(scan.loudnessLufs - targetLufs) > toleranceLu) {
      pushFinding(
        findings,
        "render_loudness",
        `Integrated loudness is ${scan.loudnessLufs.toFixed(1)} LUFS (wanted ${targetLufs - toleranceLu} to ${targetLufs + toleranceLu} LUFS around ${targetLufs} LUFS).`,
        null,
      );
    }

    const { maxDbfs } = CRAFT_RULES.render_true_peak.threshold;
    if (scan.truePeakDbfs === null || !Number.isFinite(scan.truePeakDbfs)) {
      pushFinding(
        findings,
        "render_true_peak",
        `Could not measure true peak (got ${String(scan.truePeakDbfs)}; wanted <= ${maxDbfs} dBFS).`,
        null,
      );
    } else if (scan.truePeakDbfs > maxDbfs) {
      pushFinding(
        findings,
        "render_true_peak",
        `True peak is ${scan.truePeakDbfs.toFixed(1)} dBFS (wanted <= ${maxDbfs} dBFS).`,
        null,
      );
    }
  }

  for (const stretch of scan.blackStretches) {
    pushFinding(
      findings,
      "render_black_stretch",
      `Black stretch of ${stretch.durationSec.toFixed(2)} s from ${stretch.startSec.toFixed(2)} s to ${stretch.endSec.toFixed(2)} s (maximum ${blackRule.maxDurationSec} s).`,
      stretch.startSec * 1000,
    );
  }

  for (const stretch of scan.frozenStretches) {
    if (containedInBlack(stretch, scan.blackStretches)) continue;
    pushFinding(
      findings,
      "render_frozen_stretch",
      `Frozen stretch of ${stretch.durationSec.toFixed(2)} s from ${stretch.startSec.toFixed(2)} s to ${stretch.endSec.toFixed(2)} s (maximum ${maxFrozenSec} s, noise=${freezeNoise}).`,
      stretch.startSec * 1000,
    );
  }

  return CraftReport.parse({
    schemaVersion: FOOTAGE_SCHEMA_VERSION,
    subject: "render",
    passed: !findings.some((f) => f.severity === "fail"),
    findings,
  });
}

/**
 * Full render check: runs all format, cadence, loudness, black, freeze, and plan
 * duration checks, plus audio-envelope voice sync against `cutFile` at start,
 * middle, and end.
 */
export async function checkRender({
  file,
  plan,
  cutFile,
  freezeNoise,
  maxFrozenSec,
  aspect,
}: CheckRenderInput): Promise<CraftReport> {
  const chosen: AspectRatio = aspect ?? plan.aspects[0] ?? "9:16";
  const base = await checkRenderFile(file, {
    aspect: chosen,
    expectedDurationMs: plan.cut.cutDurationMs,
    freezeNoise,
    maxFrozenSec,
  });
  const findings: CraftFinding[] = [...base.findings];

  const syncRule = CRAFT_RULES.render_voice_sync.threshold;
  const windows = await measureVoiceSync(file, cutFile, {
    maxSearchLagMs: syncRule.maxSearchLagMs,
    windowMs: syncRule.windowMs,
  });

  const measurable = windows.filter((w) => w.measured);
  if (measurable.length === 0) {
    pushFinding(
      findings,
      "render_voice_sync",
      "Could not measure voice alignment against the cut file (all windows were silent).",
      0,
    );
  } else {
    for (const w of measurable) {
      if (w.correlation < syncRule.minCorrelation) {
        pushFinding(
          findings,
          "render_voice_sync",
          `Voice envelope at ${w.position} (${w.windowStartMs}-${w.windowEndMs} ms) does not match the cut file (correlation ${w.correlation.toFixed(2)}, wanted >= ${syncRule.minCorrelation}).`,
          w.windowStartMs,
        );
      } else if (w.offsetMs !== null && Math.abs(w.offsetMs) > syncRule.maxOffsetMs) {
        const direction = w.offsetMs > 0 ? "late" : "early";
        pushFinding(
          findings,
          "render_voice_sync",
          `Voice at ${w.position} (${w.windowStartMs}-${w.windowEndMs} ms) is ${Math.abs(w.offsetMs)} ms ${direction} relative to the cut file (wanted within ${syncRule.maxOffsetMs} ms; correlation ${w.correlation.toFixed(2)}).`,
          w.windowStartMs,
        );
      }
    }
  }

  return CraftReport.parse({
    schemaVersion: FOOTAGE_SCHEMA_VERSION,
    subject: "render",
    passed: !findings.some((f) => f.severity === "fail"),
    findings,
  });
}
