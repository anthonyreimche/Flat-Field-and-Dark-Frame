// Flat Field and Dark Frame, a Safelight extension (GPL-3.0-or-later).
// The Develop panel: each correction's section, with its switch in the header
// and its controls hidden while it is off: its master (automatic or a
// pick), what was matched or why nothing was, and the flat's blur and clip
// control. The library window opens from here.

import { BLUR_LABELS, type Controller } from "./controller";
import { BLUR_TYPES, MAX_BLUR_RADIUS, type BlurType } from "./flat";
import { formatShutter, masterLabel, settingsLabel, type MasterSummary } from "./library";
import { AUTO, DEFAULT_CHOICES, LIBRARY_ID, choicePatch, readChoices, type Choices } from "./params";
import type { Side } from "./resolve";
import { React, api } from "./rt";
import { english, type Translate } from "./text";

export function useController(c: Controller): Controller {
  const [, tick] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => c.subscribe(tick), [c]);
  return c;
}

function matchedText(side: Side, t: Translate): string | null {
  if (side.state === "off") return null;
  if (side.state === "none") return side.reason;
  const m = side.master;
  const settings = m.kind === "dark" ? `ISO ${Math.round(m.shot.iso)}, ${formatShutter(m.shot.shutter)}` : `${m.shot.lens || t("no lens recorded")}, f/${m.shot.aperture.toFixed(1)}, ${Math.round(m.shot.focal)} mm`;
  const values = { settings, count: m.frames.length };
  return side.auto ? t("Matched: {settings} ({count} frames).", values) : t("Using: {settings} ({count} frames).", values);
}

function masterOptions(kind: "dark" | "flat", masters: readonly MasterSummary[], side: Side, t: Translate) {
  const auto = side.state === "matched" && side.auto ? t("Automatic ({settings})", { settings: settingsLabel(side.master, t) }) : t("Automatic");
  return [{ value: AUTO, label: auto }, ...masters.filter((m) => m.kind === kind).map((m) => ({ value: m.id, label: `${settingsLabel(m, t)} · ${m.shot.model}` }))];
}

/** The picked master in full, for when Larger text cuts the pick short. */
function masterTip(pick: string, masters: readonly MasterSummary[], side: Side, t: Translate): string | undefined {
  if (pick === AUTO) return side.state === "matched" && side.auto ? t("Automatic: {master}", { master: `${masterLabel(side.master, t)} · ${side.master.shot.model}` }) : undefined;
  const m = masters.find((x) => x.id === pick);
  return m ? `${masterLabel(m, t)} · ${m.shot.model}` : undefined;
}

export function makePanel(controller: Controller) {
  return function FlatFieldDarkFramePanel() {
    const c = useController(controller);
    const { Slider } = api.components;
    const { Select, Stack, Button, Field, Section, Text, LoadingDots, useDelayedFlag } = api.ui;
    const scope = api.develop.useParamScope();
    const t = api.i18n.useT();
    const choices = readChoices(scope.getParam);
    const status = c.status;
    const reading = useDelayedFlag(status.reading);
    const commit = (label: string, detail?: string) => scope.commit(label, { detail });
    const write = (patch: Partial<Choices>, label?: string, detail?: string) => {
      scope.setParams(c.withMirrors(choicePatch(patch)));
      if (label) commit(label, detail);
    };
    const onOff = (on: boolean) => (on ? "On" : "Off");
    const pickedLabel = (kind: "dark" | "flat", pick: string) =>
      masterOptions(kind, c.masters, kind === "dark" ? status.dark : status.flat, english).find((o) => o.value === pick)?.label;
    const note = (text: string | null) => (text ? <Text tone="muted" size="xs">{text}</Text> : null);

    return (
      <Stack gap={6} style={{ padding: 12 }}>
        {note(c.notice)}
        {note(status.blocked)}
        {reading ? (
          <Text tone="muted" size="xs" role="status">
            <LoadingDots label={t("Reading the photo's sensor details")} />
          </Text>
        ) : null}
        <Section title={t("Dark frame")} enabled={choices.dark} onEnabledChange={(dark) => write({ dark }, dark ? "Dark frame on" : "Dark frame off", onOff(dark))}>
          <Stack gap={6}>
            <Select
              value={choices.darkPick}
              ariaLabel={t("Dark frame master")}
              title={masterTip(choices.darkPick, c.masters, status.dark, t)}
              options={masterOptions("dark", c.masters, status.dark, t)}
              onChange={(darkPick) => write({ darkPick }, "Dark frame master", pickedLabel("dark", darkPick))}
            />
            {note(matchedText(status.dark, t))}
          </Stack>
        </Section>
        <Section title={t("Flat field")} enabled={choices.flat} onEnabledChange={(flat) => write({ flat }, flat ? "Flat field on" : "Flat field off", onOff(flat))}>
          <Stack gap={6}>
            <Select
              value={choices.flatPick}
              ariaLabel={t("Flat field master")}
              title={masterTip(choices.flatPick, c.masters, status.flat, t)}
              options={masterOptions("flat", c.masters, status.flat, t)}
              onChange={(flatPick) => write({ flatPick }, "Flat field master", pickedLabel("flat", flatPick))}
            />
            {note(matchedText(status.flat, t))}
            <Field label={t("Blur")}>
              <Select
                value={choices.blur}
                ariaLabel={t("Blur type")}
                options={BLUR_TYPES.map((type) => ({ value: type, label: t(BLUR_LABELS[type]) }))}
                onChange={(blur) => write({ blur: blur as BlurType }, "Flat field blur", BLUR_LABELS[blur as BlurType])}
              />
            </Field>
            <Stack gap={2}>
              <Slider
                label={t("Blur radius")}
                title={t("A small radius also takes out dust spots; a large one corrects only the falloff.")}
                value={choices.radius}
                min={0}
                max={MAX_BLUR_RADIUS}
                step={1}
                defaultValue={DEFAULT_CHOICES.radius}
                onChange={(radius) => write({ radius: Math.round(radius) })}
                onCommit={() => commit("Flat field blur radius", String(readChoices((k) => scope.getParams()[k]).radius))}
              />
              <Slider
                label={t("Clip control")}
                title={t("Keeps the flat from lifting highlights past white.")}
                value={Math.round(choices.clip * 100)}
                min={0}
                max={100}
                step={1}
                defaultValue={0}
                onChange={(v) => write({ clip: Math.min(100, Math.max(0, v)) / 100 })}
                onCommit={() => commit("Flat field clip control")}
              />
            </Stack>
          </Stack>
        </Section>
        <Button size="sm" onClick={() => api.windows.open(LIBRARY_ID)}>
          {t("Calibration library…")}
        </Button>
      </Stack>
    );
  };
}
