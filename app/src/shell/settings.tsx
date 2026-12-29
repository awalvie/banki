import { useEffect, useState, type ReactNode } from "react";
import { Button as RACButton, Input, Label, ListBox, ListBoxItem, NumberField, Popover, Radio, RadioGroup, Select, SelectValue, Text } from "react-aria-components";
import { Button } from "../components/Button";
import { Switch } from "../components/Switch";
import { AIMS, DAY_START_HOURS, type Settings } from "../engine";
import { Band } from "./Band";
import { useEngine } from "./engine-context";
import { IconCaret } from "./icons";
import { defineKeys, useKeys } from "./keys";
import { useNarrow } from "./media";
import type { NavDialog } from "./nav";
import { go } from "./route";
import { AIM_NOTE, hourName, THEMES } from "./settings-words";
import type { Theme, ThemePref } from "./theme";
import { useSync } from "./sync-context";
import { useWrite } from "./use-write";
import "./settings.css";

export const SETTINGS_KEYS = defineKeys("Settings", [["Escape", ["Esc", "Back to decks"]]]);

function Panel({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="bk-set" aria-labelledby={id}>
      <h2 id={id} className="bk-h2">{title}</h2>
      {children}
    </section>
  );
}

type Choices = { saved: Settings; save: (change: Partial<Settings>) => void };

/** The choices that hold for every deck. Each one is saved as soon as it is picked. */
function Study({ saved, save }: Choices) {
  return (
    <Panel id="set-study" title="Study">
      <RadioGroup className="bk-field" value={String(saved.aim)} onChange={(v) => save({ aim: AIMS.find((a) => String(a) === v) })} orientation="horizontal">
        <Label className="bk-field-label">How well to remember</Label>
        <div className="bk-set-choices">
          {AIMS.map((aim) => <Radio key={aim} value={String(aim)} className="bk-chip">{aim}%</Radio>)}
        </div>
        <Text slot="description" className="bk-set-note">{AIM_NOTE}</Text>
      </RadioGroup>
      <Select className="bk-field bk-set-hour" selectedKey={saved.dayStartsAt} onSelectionChange={(key) => save({ dayStartsAt: Number(key) })}>
        <Label className="bk-label">Day starts at</Label>
        <RACButton className="bk-select">
          <SelectValue />
          <IconCaret />
        </RACButton>
        <Popover className="bk-pop is-select bk-pick-pop">
          <ListBox className="bk-menu bk-decks">
            {DAY_START_HOURS.map((hour) => <ListBoxItem key={hour} id={hour} className="bk-item">{hourName(hour)}</ListBoxItem>)}
          </ListBox>
        </Popover>
      </Select>
    </Panel>
  );
}

/** How a new deck starts. A deck that is there keeps its own choices. */
function NewDecks({ saved, save }: Choices) {
  return (
    <Panel id="set-new-decks" title="New decks">
      <NumberField
        className="bk-field is-narrow"
        value={saved.newPerDay}
        onChange={(n) => { if (!Number.isNaN(n)) save({ newPerDay: n }); }}
        minValue={0}
        formatOptions={{ maximumFractionDigits: 0 }}
      >
        <Label>New cards a day</Label>
        <Input />
      </NumberField>
      <Switch isSelected={saved.speakAuto} onChange={(speakAuto) => save({ speakAuto })}>Play sound automatically</Switch>
    </Panel>
  );
}

export function SettingsScreen({ theme, onDialog }: { theme: Theme; onDialog: (d: NavDialog) => void }) {
  const { engine, status, changes } = useEngine();
  const write = useWrite();
  const narrow = useNarrow();
  const { available, login, timer, open } = useSync();
  const [saved, setSaved] = useState<Settings | null>(null);

  // Read again after every write: a restore brings other choices.
  useEffect(() => {
    if (!engine) return;
    let live = true;
    engine.getSettings().then((settings) => live && setSaved(settings), (e) => console.error(e));
    return () => { live = false; };
  }, [engine, changes]);

  useKeys(SETTINGS_KEYS, { Escape: () => go({ name: "decks" }) });

  if (status === "loading") return null;

  const save = (change: Partial<Settings>) => {
    // Shown at once, so the control does not jump back while the write runs.
    setSaved((now) => now && { ...now, ...change });
    // A write that failed shows what is saved again.
    void write(() => engine!.setSettings(change), "banki couldn't save that.").then(async (done) => setSaved(done ?? (await engine!.getSettings())));
  };

  return (
    <>
      <Band cover="mist">
        <h1 className="bk-h1">Settings</h1>
      </Band>
      <main className="bk-page">
        <Panel id="set-theme" title="Theme">
          <RadioGroup aria-labelledby="set-theme" value={theme.pref} onChange={(v) => theme.set(v as ThemePref)} orientation="horizontal">
            <div className="bk-set-choices">
              {THEMES.map(([pref, name]) => <Radio key={pref} value={pref} className="bk-chip">{name}</Radio>)}
            </div>
          </RadioGroup>
        </Panel>
        {/* With no store (another tab has the decks, or an error) theme and About still work. Decks says why. */}
        {status === "ready" && saved && <><Study saved={saved} save={save} /><NewDecks saved={saved} save={save} /></>}
        <div className="bk-actions">
          {available && <Button variant="secondary" onPress={open}>{!login ? "Sign in" : timer.problem === "signed-out" ? "Sign in again" : "Sync"}</Button>}
          <Button variant="secondary" onPress={() => onDialog("backup")}>Backup</Button>
          <Button variant="secondary" onPress={() => onDialog("about")}>About banki</Button>
          {!narrow && <Button variant="secondary" onPress={() => onDialog("shortcuts")}>Keyboard shortcuts</Button>}
        </div>
      </main>
    </>
  );
}
