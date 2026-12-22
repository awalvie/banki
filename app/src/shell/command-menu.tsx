import { Command } from "cmdk";
import { GROUP_HEADINGS, matchScore, type CommandGroup, type MenuCommand } from "./commands";
import { DeckPath } from "./deck-path";
import { Sheet } from "./Sheet";

const GROUPS = Object.keys(GROUP_HEADINGS) as CommandGroup[];

/** Ctrl+K. A centre dialog on wide windows, a sheet on phones. Type to narrow, Up and Down to move, Enter to run. */
export function CommandMenu({ isOpen, commands, onRun, onClose }: { isOpen: boolean; commands: MenuCommand[]; onRun: (c: MenuCommand) => void; onClose: () => void }) {
  return (
    <Sheet isOpen={isOpen} title="Command menu" hideTitle onClose={onClose}>
      <Command className="bk-cmd" label="Command menu" filter={(_value, search, keywords) => matchScore(search, keywords ?? [])}>
        <Command.Input className="bk-cmd-input" placeholder="Go to a deck or do something" autoFocus />
        <Command.List className="bk-cmd-list">
          <Command.Empty className="bk-cmd-empty">Nothing found.</Command.Empty>
          {GROUPS.map((group) => (
            <Command.Group key={group} heading={GROUP_HEADINGS[group]} className="bk-cmd-group">
              {commands.filter((c) => c.group === group).map((c) => (
                <Command.Item key={c.id} value={c.id} keywords={[c.label, ...(c.keywords ?? [])]} disabled={!c.action} className="bk-cmd-item" onSelect={() => onRun(c)}>
                  <DeckPath text={c.label} />
                  {c.note && <span className="bk-cmd-note">{c.note}</span>}
                </Command.Item>
              ))}
            </Command.Group>
          ))}
        </Command.List>
      </Command>
    </Sheet>
  );
}
