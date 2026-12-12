// Flat Field and Dark Frame, a Safelight extension (GPL-3.0-or-later).
// The calibration library's records and how a master is built from frames.
// Building reads one frame at a time (`read`), so only the running sum and
// the frame being read are in memory.

import { bayerOf, unsupportedReason, type FrameInfo, type RawReadout } from "./frame";
import { fitXtrans, phaseMeans, type CfaPattern } from "./cfa";
import { FrameMean, buildDark, type DarkMaster } from "./dark";
import { buildFlat, type FlatMaster } from "./flat";
import { blackLevels, makerBlack, maskedBlack, median, type BlackSource } from "./levels";
import { sameCamera, sameFrame, sameLens, type Shot } from "./match";
import { visibleMosaic } from "./frame";
import { english, type Translate } from "./text";

export type MasterKind = "dark" | "flat";

export interface FrameSummary {
  name: string;
  iso: number;
  shutter: number;
  aperture: number;
  focal: number;
  temperature: number | null;
  timestamp: number | null;
}

export interface MasterSummary {
  id: string;
  kind: MasterKind;
  created: number;
  /** What matching goes by: the camera, frame and lens, and the frames' median settings. */
  shot: Shot;
  frames: FrameSummary[];
  black: [number, number, number];
  blackSource: BlackSource | "frame";
  white: number;
  /** Plain-language notes on how the master was made, for the library. */
  notes: string[];
  /** Darks: hot sensels found and the median dark signal (range units). Flats:
   *  the strongest correction, corner against centre. */
  hot?: number;
  level?: number;
  strongest?: number;
}

export interface MasterRecord {
  summary: MasterSummary;
  dark?: DarkMaster;
  flat?: FlatMaster;
}

export function shotOf(info: FrameInfo): Shot {
  return {
    make: info.make,
    model: info.model,
    lens: info.lens,
    iso: info.iso,
    shutter: info.shutter,
    aperture: info.aperture,
    focal: info.focal,
    temperature: info.temperature,
    timestamp: info.timestamp,
    width: info.width,
    height: info.height,
  };
}

/** One frame as `read` hands it over. */
export interface ReadFrame {
  name: string;
  info: FrameInfo;
  readout: RawReadout;
}

export class BuildError extends Error {}

/** What a master's summary notes about how it was made. Kept in English in the
 *  library, and translated where they are shown. */
export const NOTES = {
  maskedBlack: "Black level measured from the sensor's masked border.",
  frameBlack: "The file's black level didn't fit these frames, so their own median level stands in for it: dark current that is even across the frame isn't taken off.",
  xtransGlow: "X-Trans: the dark's glow is taken off all colours alike.",
  xtransRedBlue: "X-Trans: red and blue read too alike to tell apart, so their shading is corrected together.",
} as const;

const medianOr = (values: number[]) => (values.length ? median(values) : 0);

function settingsOf(frames: FrameSummary[], first: Shot): Shot {
  const temps = frames.map((f) => f.temperature).filter((t): t is number => t !== null);
  const stamps = frames.map((f) => f.timestamp).filter((t): t is number => t !== null);
  return {
    ...first,
    iso: medianOr(frames.map((f) => f.iso)),
    shutter: medianOr(frames.map((f) => f.shutter)),
    aperture: medianOr(frames.map((f) => f.aperture)),
    focal: medianOr(frames.map((f) => f.focal)),
    temperature: temps.length ? temps.reduce((a, b) => a + b, 0) / temps.length : null,
    timestamp: stamps.length ? Math.max(...stamps) : null,
  };
}

/** Build a master from `count` frames, read in turn by `read(i)`. Every frame
 *  must come from the first frame's camera at its frame size (and, for a flat,
 *  its lens), or the build stops with a BuildError naming the frame. */
export async function buildMaster(
  kind: MasterKind,
  count: number,
  read: (index: number) => Promise<ReadFrame>,
  id: string,
  now = Date.now(),
  t: Translate = english,
): Promise<MasterRecord> {
  if (count < 1) throw new BuildError(t("Pick at least one frame."));
  const sum = new FrameMean();
  const frames: FrameSummary[] = [];
  let first: { info: FrameInfo; readout: RawReadout; shot: Shot } | null = null;
  for (let i = 0; i < count; i++) {
    const { name, info, readout } = await read(i);
    const why = unsupportedReason(info);
    if (why) throw new BuildError(t("{file} can't be used: {reason}.", { file: name, reason: t(why) }));
    const shot = shotOf(info);
    if (first) {
      if (!sameCamera(first.shot, shot)) throw new BuildError(t("{file} is from another camera ({camera}).", { file: name, camera: `${shot.make} ${shot.model}` }));
      if (!sameFrame(first.shot, shot)) throw new BuildError(t("{file} has another frame size ({width} × {height}).", { file: name, width: shot.width, height: shot.height }));
      if (kind === "flat" && !sameLens(first.shot, shot)) throw new BuildError(shot.lens ? t("{file} was shot with another lens ({lens}).", { file: name, lens: shot.lens }) : t("{file} was shot with another lens (none recorded).", { file: name }));
    } else {
      first = { info, readout, shot };
    }
    const visible = visibleMosaic(readout);
    sum.add({ width: visible.width, height: visible.height, data: visible.mosaic });
    frames.push({ name, iso: shot.iso, shutter: shot.shutter, aperture: shot.aperture, focal: shot.focal, temperature: shot.temperature, timestamp: shot.timestamp });
  }
  if (!first) throw new BuildError(t("Pick at least one frame."));
  const { info, readout } = first;
  const width = sum.width;
  const height = sum.height;
  const notes: string[] = [];
  const bayer = bayerOf(info);
  const levels = blackLevels(info.black, maskedBlack(readout, bayer), makerBlack(info));
  if (levels.source === "masked") notes.push(NOTES.maskedBlack);
  const mean = sum.mean();
  const summary: MasterSummary = {
    id,
    kind,
    created: now,
    shot: settingsOf(frames, first.shot),
    frames,
    black: levels.black,
    blackSource: levels.source,
    white: info.white,
    notes,
  };

  if (kind === "dark") {
    const dark = buildDark(mean, width, height, bayer, levels.black, info.white);
    if (dark.blackEstimated) {
      summary.blackSource = "frame";
      notes.push(NOTES.frameBlack);
    }
    if (!bayer) notes.push(NOTES.xtransGlow);
    summary.hot = dark.hot.length;
    summary.level = dark.level;
    return { summary, dark };
  }

  let pattern: CfaPattern;
  let redBlueKnown = true;
  if (bayer) {
    pattern = bayer;
  } else {
    const fit = fitXtrans(phaseMeans(mean, width, height, levels.black[1]), info.camMul);
    pattern = fit.pattern;
    redBlueKnown = fit.redBlueKnown;
    if (!redBlueKnown) notes.push(NOTES.xtransRedBlue);
  }
  const flat = buildFlat(mean, width, height, pattern, levels.black, redBlueKnown);
  let lowest = Infinity;
  for (const v of flat.grid.data) if (v > 1 && v < lowest) lowest = v;
  const centre = flat.grid.data[(Math.floor(flat.grid.height / 2) * flat.grid.width + Math.floor(flat.grid.width / 2)) * 3 + 1];
  summary.strongest = lowest > 0 && centre > 0 ? centre / lowest : undefined;
  return { summary, flat };
}

/** A label for a master: what it is and what it was shot at. */
export function masterLabel(s: MasterSummary, t: Translate = english): string {
  return [s.kind === "dark" ? t("Dark") : t("Flat"), ...settingsParts(s)].join(" · ");
}

/** What a master was shot at, for a list already headed by its kind; its kind
 *  alone when nothing was recorded. */
export function settingsLabel(s: MasterSummary, t: Translate = english): string {
  const parts = settingsParts(s);
  return parts.length ? parts.join(" · ") : masterLabel(s, t);
}

function settingsParts(s: MasterSummary): string[] {
  const parts: string[] = [];
  if (s.kind === "flat" && s.shot.lens) parts.push(s.shot.lens);
  if (s.kind === "flat" && s.shot.focal > 0) parts.push(`${Math.round(s.shot.focal)} mm`);
  if (s.kind === "flat" && s.shot.aperture > 0) parts.push(`f/${s.shot.aperture.toFixed(1).replace(/\.0$/, "")}`);
  if (s.kind === "dark" && s.shot.iso > 0) parts.push(`ISO ${Math.round(s.shot.iso)}`);
  if (s.kind === "dark" && s.shot.shutter > 0) parts.push(formatShutter(s.shot.shutter));
  return parts;
}

export function formatShutter(s: number): string {
  if (s >= 0.5) return `${Number(s.toFixed(1))} s`;
  return `1/${Math.round(1 / s)} s`;
}
