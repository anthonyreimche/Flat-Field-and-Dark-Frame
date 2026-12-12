// Flat Field and Dark Frame, a Safelight extension (GPL-3.0-or-later).
// The calibration library: build a master from dark or flat frames, see what
// each master was made from, delete one. A window of core's (api.registerWindow),
// opened from the Develop panel.

import type { Controller } from "./controller";
import { formatShutter, masterLabel, type MasterKind, type MasterSummary } from "./library";
import { useController } from "./Panel";
import { React, api } from "./rt";
import type { Translate } from "./text";

/** What the file pickers take: Safelight's RAW extensions. */
export const RAW_ACCEPT = [
  "3fr", "ari", "arw", "bay", "cr2", "cr3", "crw", "dcr", "dng", "erf", "fff", "iiq", "k25", "kdc", "mef", "mos", "mrw",
  "nef", "nrw", "orf", "pef", "raf", "raw", "rw2", "rwl", "sr2", "srf", "srw", "x3f",
].map((e) => `.${e}`).join(",");

function details(m: MasterSummary, t: Translate): string[] {
  const s = m.shot;
  const lines = [`${s.make} ${s.model}, ${s.width} × ${s.height}`];
  if (m.kind === "flat") lines.push(`${s.lens || t("No lens recorded")}, f/${s.aperture.toFixed(1)}, ${Math.round(s.focal)} mm`);
  lines.push(`ISO ${Math.round(s.iso)}, ${formatShutter(s.shutter)}${s.temperature !== null ? `, ${s.temperature.toFixed(0)} °C` : ""}`);
  const count = m.frames.length;
  lines.push(s.timestamp ? t("{count} frames, {date}", { count, date: new Date(s.timestamp).toLocaleDateString() }) : t("{count} frames, date not recorded", { count }));
  if (m.kind === "dark" && m.hot !== undefined) lines.push(t("{count} hot pixels repaired", { count: m.hot }));
  if (m.kind === "flat" && m.strongest !== undefined) lines.push(t("Corners lifted up to ×{factor}", { factor: m.strongest.toFixed(2) }));
  const levels = { black: Math.round(m.black[1]), white: Math.round(m.white) };
  lines.push(
    m.blackSource === "masked" ? t("Black level {black} (from the masked border), white {white}", levels)
    : m.blackSource === "frame" ? t("Black level {black} (from the frames themselves), white {white}", levels)
    : m.blackSource === "maker" ? t("Black level {black} (the camera maker's, as the file has none), white {white}", levels)
    : t("Black level {black} (from the file), white {white}", levels),
  );
  return [...lines, ...m.notes.map((note) => t(note))];
}

const DARK_TIP = "RAW files shot with the lens cap on, at the ISO, exposure time and temperature of your photos. Several frames make a cleaner master.";
const FLAT_TIP = "RAW files of an evenly lit, featureless target, shot with the lens, aperture and focal length of your photos. Several frames make a cleaner master.";

export function makeLibraryWindow(controller: Controller) {
  return function LibraryWindow() {
    const c = useController(controller);
    const { Button, Stack, Row, ProgressBar, Card, Section, Text, tokens, notify, confirmDialog } = api.ui;
    const input = React.useRef<HTMLInputElement>(null);
    const [kind, setKind] = React.useState<MasterKind>("dark");
    const t = api.i18n.useT();

    const pick = (k: MasterKind) => {
      setKind(k);
      input.current?.click();
    };
    const build = async (files: File[]) => {
      if (files.length === 0) return;
      const failure = await c.addMaster(kind, files);
      if (failure) notify({ message: kind === "dark" ? t("Dark frames: {failure}", { failure }) : t("Flat frames: {failure}", { failure }), tone: "error" });
    };
    const remove = async (m: MasterSummary) => {
      const ok = await confirmDialog({ title: t("Delete master"), message: t("Delete {master}? Photos using it are no longer corrected.", { master: masterLabel(m, t) }), confirmLabel: t("Delete"), variant: "danger" });
      if (ok) await c.removeMaster(m.id);
    };
    const list = (k: MasterKind, title: string) => {
      const items = c.masters.filter((m) => m.kind === k);
      return (
        <Section
          title={
            <span role="heading" aria-level={3}>
              {title}
            </span>
          }
        >
          <Stack gap={6}>
            {items.length === 0 ? <Text tone="muted">{t("None yet.")}</Text> : null}
            {items.map((m) => (
              <Card key={m.id}>
                <Row justify="space-between" align="flex-start">
                  <Stack gap={2}>
                    <div style={{ fontWeight: 600 }}>
                      <Text>{masterLabel(m, t)}</Text>
                    </div>
                    {details(m, t).map((line) => (
                      <Text key={line} tone="secondary">{line}</Text>
                    ))}
                  </Stack>
                  <Button size="sm" variant="danger" aria-label={t("Delete {master}", { master: masterLabel(m, t) })} title={t("Delete {master}", { master: masterLabel(m, t) })} onClick={() => void remove(m)}>
                    {t("Delete")}
                  </Button>
                </Row>
              </Card>
            ))}
          </Stack>
        </Section>
      );
    };

    const reading = c.progress ? { current: Math.min(c.progress.done + 1, c.progress.total), total: c.progress.total } : undefined;

    return (
      <div style={{ padding: 16, color: tokens.textPrimary }}>
        <Stack gap={12}>
          <Row gap={8}>
            <Button size="sm" title={t(DARK_TIP)} disabled={!!c.progress} onClick={() => pick("dark")}>
              {t("Add dark frames…")}
            </Button>
            <Button size="sm" title={t(FLAT_TIP)} disabled={!!c.progress} onClick={() => pick("flat")}>
              {t("Add flat frames…")}
            </Button>
          </Row>
          {c.progress ? (
            <Stack gap={4}>
              <Text role="status">
                {c.progress.kind === "dark" ? t("Reading dark frame {current} of {total}…", reading) : t("Reading flat frame {current} of {total}…", reading)}
              </Text>
              <ProgressBar value={c.progress.done / Math.max(1, c.progress.total)} label={c.progress.kind === "dark" ? t("Reading dark frames") : t("Reading flat frames")} />
            </Stack>
          ) : null}
          {list("dark", t("Dark frames"))}
          {list("flat", t("Flat fields"))}
        </Stack>
        <input
          ref={input}
          type="file"
          multiple
          accept={RAW_ACCEPT}
          aria-label={t("Calibration frames")}
          style={{ display: "none" }}
          onChange={(e) => {
            const files = [...(e.currentTarget.files ?? [])];
            e.currentTarget.value = "";
            void build(files);
          }}
        />
      </div>
    );
  };
}
