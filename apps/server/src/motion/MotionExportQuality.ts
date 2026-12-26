// @effect-diagnostics nodeBuiltinImport:off -- FFmpeg inspects the encoded media on the Motion host.
import * as NodeChildProcess from "node:child_process";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import type { MotionExportQuality, MotionExportQualityIssue } from "@t3tools/contracts";
import { motionToolExecutable } from "./MotionToolchain.ts";

const run = NodeUtil.promisify(NodeChildProcess.execFile);
const samplesPerSecond = 12;
const exemptBoundaryTolerance = 0.15;
const minNonExemptSpan = 0.35;

interface InspectMotionExportQualityOptions {
  readonly exemptRanges?: readonly { readonly start: number; readonly end: number }[];
}

type MotionExportQualityResult =
  | (Extract<MotionExportQuality, { status: "checked" }> & {
      readonly truePeakDbtp?: number;
    })
  | Extract<MotionExportQuality, { status: "unavailable" }>;

function subtractExemptRanges(
  start: number,
  end: number,
  exemptRanges: readonly { readonly start: number; readonly end: number }[] | undefined,
): Array<{ start: number; end: number }> {
  if (!exemptRanges?.length) return [{ start, end }];
  let remaining: Array<{ start: number; end: number }> = [{ start, end }];
  for (const exempt of exemptRanges) {
    if (!Number.isFinite(exempt.start) || !Number.isFinite(exempt.end) || exempt.end <= exempt.start)
      continue;
    const exStart = exempt.start - exemptBoundaryTolerance;
    const exEnd = exempt.end + exemptBoundaryTolerance;
    const next: Array<{ start: number; end: number }> = [];
    for (const span of remaining) {
      if (exEnd <= span.start || exStart >= span.end) {
        next.push(span);
        continue;
      }
      if (span.start < exStart) next.push({ start: span.start, end: exStart });
      if (span.end > exEnd) next.push({ start: exEnd, end: span.end });
    }
    remaining = next;
  }
  return remaining.filter((span) => span.end - span.start >= minNonExemptSpan);
}

export async function inspectMotionExportQuality(
  file: string,
  duration: number,
  signal: AbortSignal,
  options?: InspectMotionExportQualityOptions,
): Promise<MotionExportQualityResult> {
  try {
    const { stderr } = await run(
      motionToolExecutable("ffmpeg"),
      [
        "-nostdin",
        "-hide_banner",
        "-nostats",
        "-v",
        "info",
        "-protocol_whitelist",
        "file",
        "-threads",
        "2",
        "-filter_threads",
        "1",
        "-i",
        file,
        "-map",
        "0:v:0",
        "-map",
        "0:a:0?",
        "-vf",
        `fps=${samplesPerSecond},scale=160:-2,blackdetect=d=0.35:pix_th=0.08:pic_th=0.98,freezedetect=n=-55dB:d=1.5`,
        "-af",
        "silencedetect=n=-48dB:d=0.75,ebur128=framelog=verbose:peak=true",
        "-f",
        "null",
        "-",
      ],
      {
        cwd: NodePath.dirname(file),
        signal,
        timeout: 120_000,
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024,
      },
    );
    const issues: MotionExportQualityIssue[] = [];
    function add(kind: MotionExportQualityIssue["kind"], from: number, to: number) {
      const start = Math.max(0, from);
      const end = Math.min(duration, to);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
      const spans =
        kind === "freeze" || kind === "silence"
          ? subtractExemptRanges(start, end, options?.exemptRanges)
          : [{ start, end }];
      for (const span of spans) {
        issues.push({
          kind,
          start: Math.round(span.start * 1000) / 1000,
          end: Math.round(span.end * 1000) / 1000,
        });
      }
    }
    for (const [, start, end] of stderr.matchAll(
      /black_start:\s*([-\d.]+)\s+black_end:\s*([-\d.]+)/g,
    )) {
      const to = Number(end);
      add("black", Number(start), duration - to <= 1 / samplesPerSecond + 0.001 ? duration : to);
    }
    for (const kind of ["freeze", "silence"] as const) {
      const pattern = new RegExp(`${kind}_(start|end):\\s*([-\\d.]+)`, "g");
      let start: number | undefined;
      for (const [, boundary, value] of stderr.matchAll(pattern)) {
        if (boundary === "start") start = Number(value);
        else if (start !== undefined) {
          add(kind, start, Number(value));
          start = undefined;
        }
      }
      if (start !== undefined) add(kind, start, duration);
    }
    const integrated = Number(/\bI:\s*(-?\d+(?:\.\d+)?)\s*LUFS/.exec(stderr)?.[1]);
    const truePeakMatch =
      /True peak:[\s\S]*?\bPeak:\s*(-?\d+(?:\.\d+)?)\s*dB(?:FS|TP)/i.exec(stderr) ??
      /\bTrue peak:\s*(-?\d+(?:\.\d+)?)\s*dB(?:FS|TP)/i.exec(stderr);
    const truePeakDbtp = truePeakMatch ? Number(truePeakMatch[1]) : Number.NaN;
    issues.sort((a, b) => a.start - b.start || a.end - b.end);
    return {
      status: "checked",
      audio: Number.isFinite(integrated),
      ...(Number.isFinite(integrated) && { integratedLufs: integrated }),
      ...(Number.isFinite(truePeakDbtp) && { truePeakDbtp }),
      issues: issues.slice(0, 48),
      ...(issues.length > 48 && { more: issues.length - 48 }),
    };
  } catch {
    signal.throwIfAborted();
    return { status: "unavailable" };
  }
}
