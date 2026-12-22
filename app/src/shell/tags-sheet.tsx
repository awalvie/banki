import { useEffect, useState } from "react";
import { Button as RACButton } from "react-aria-components";
import { Button } from "../components/Button";
import { parseTags } from "../engine";
import { useEngine } from "./engine-context";
import { cardCount } from "./format";
import { IconClose } from "./icons";
import { Sheet } from "./Sheet";
import { TagsField } from "./tags-field";

/** Add tags to the selected cards, or take off one that they have. */
export function TagsSheet({ cardIds, onAdd, onRemove, onClose }: { cardIds: number[]; onAdd: (tags: string[]) => void; onRemove: (tag: string) => void; onClose: () => void }) {
  const { engine } = useEngine();
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ tags: string[]; others: number } | null>(null);
  const tags = parseTags(text);

  useEffect(() => {
    let live = true;
    engine?.tagsOf(cardIds).then((t) => live && setFound(t), (e) => console.error(e));
    return () => { live = false; };
    // The selection does not change while the sheet is open.
  }, [engine]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = () => {
    if (tags.length > 0) onAdd(tags);
  };

  return (
    <Sheet isOpen title={`Tags for ${cardCount(cardIds.length)}`} onClose={onClose}>
      <form className="bk-form" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <TagsField label="Add tags" value={text} onChange={setText} />
        {found && found.tags.length > 0 && (
          <ul className="bk-tag-list" aria-label="Tags on these cards">
            {found.tags.map((tag) => (
              <li key={tag}>
                <RACButton className="bk-chip bk-chip-tag" aria-label={`Remove ${tag}`} onPress={() => onRemove(tag)}>
                  <span className="bk-tag-name" data-uicheck-user>{tag}</span>
                  <IconClose />
                </RACButton>
              </li>
            ))}
          </ul>
        )}
        {!!found?.others && <p className="bk-note">Cards from the same note change too.</p>}
        <div className="bk-dialog-actions">
          <Button variant="secondary" onPress={onClose}>Cancel</Button>
          <Button type="submit" isDisabled={tags.length === 0}>Add</Button>
        </div>
      </form>
    </Sheet>
  );
}
