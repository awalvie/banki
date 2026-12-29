import type { ReactNode } from "react";
import { Button as RACButton } from "react-aria-components";
import type { Card } from "../engine";
import { HistoryList, useCardHistory, type useStartAgain } from "./card-history";
import type { useDelete, usePause, useStarCard } from "./editor";
import { IconHistory, IconPause, IconPlay, IconRestart, IconStar, IconTrash } from "./icons";
import "./action-bar.css";

/** The quiet actions of a sheet, at its foot: one bar, an icon over a word. */
export function ActionBar({ label, children }: { label: string; children: ReactNode }) {
  return <div className="bk-actionbar" role="group" aria-label={label}>{children}</div>;
}

export function Action({ icon, children, onPress, isDisabled, isDanger, expanded }: {
  icon: ReactNode;
  children: string;
  onPress: () => void;
  isDisabled?: boolean;
  isDanger?: boolean;
  /** The action opens a part under the bar. */
  expanded?: boolean;
}) {
  return <RACButton className={`bk-action${isDanger ? " is-danger" : ""}`} isDisabled={isDisabled} aria-expanded={expanded} onPress={onPress}>{icon}<span>{children}</span></RACButton>;
}

/** What you can do with a card, at the foot of its editor. A card that banki cannot edit has no `remove`. */
export function CardActions({ card, star, pause, restart, remove }: {
  card: Card;
  star: ReturnType<typeof useStarCard>;
  pause: ReturnType<typeof usePause>;
  restart: ReturnType<typeof useStartAgain>;
  remove?: ReturnType<typeof useDelete>;
}) {
  const history = useCardHistory(card.id);
  return (
    <div className="bk-card-actions">
      <ActionBar label="Card">
        <Action icon={<IconStar filled={star.starred} />} onPress={star.toggle}>{star.starred ? "Unstar" : "Star"}</Action>
        <Action icon={pause.paused ? <IconPlay /> : <IconPause />} isDisabled={pause.busy} onPress={() => void pause.toggle()}>{pause.paused ? "Unpause" : "Pause"}</Action>
        {history.entries.length > 0 && <Action icon={<IconHistory />} expanded={history.open} onPress={history.toggle}>History</Action>}
        {!restart.isNew && <Action icon={<IconRestart />} isDisabled={restart.busy} onPress={() => void restart.start()}>Start again</Action>}
        {remove && <Action icon={<IconTrash />} isDanger isDisabled={remove.busy} onPress={() => void remove.remove()}>Delete</Action>}
      </ActionBar>
      {history.open && <HistoryList entries={history.entries} />}
    </div>
  );
}
