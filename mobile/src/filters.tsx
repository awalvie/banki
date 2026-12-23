import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { CardFilter, DeckFilters } from "../../app/src/engine";
import { CHIPS } from "../../app/src/shell/filter-words";
import { formatCount, pathLabel } from "../../app/src/shell/format";
import { Field } from "./field";
import { IconChevron, IconClose } from "./icons";
import { Sheet, SheetText } from "./sheet";
import { font, useTheme } from "./theme";
import { Chip } from "./ui";

// The filter chips of the deck screen (app/src/shell/card-filters.tsx).

/** With more tags than this, the list has a search field. */
const SEARCH_FROM = 8;

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function TagSheet({ tags, onPick, onClose }: { tags: DeckFilters["tags"]; onPick: (tag: string) => void; onClose: () => void }) {
  const { c, s } = useTheme();
  const [query, setQuery] = useState("");
  const found = tags.filter((t) => plain(pathLabel(t.name)).includes(plain(query.trim())));
  return (
    <Sheet open title="Tags" onClose={onClose}>
      {tags.length > SEARCH_FROM && <Field label="Search tags" value={query} onChangeText={setQuery} autoCorrect={false} autoCapitalize="none" />}
      <View>
        {found.map((t) => (
          <Pressable key={t.name} accessibilityRole="button" accessibilityLabel={`${pathLabel(t.name)}, ${formatCount(t.cards)}`} onPress={() => onPick(t.name)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: s.space4, minHeight: 52, paddingHorizontal: s.space3, borderRadius: s.radiusSm, backgroundColor: pressed ? c.bgSunk : "transparent" })}>
            <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: font.ui, fontSize: s.textMd, color: c.text }}>{pathLabel(t.name)}</Text>
            <Text style={{ fontFamily: font.ui, fontSize: s.textSm, color: c.textMutedStrong }}>{formatCount(t.cards)}</Text>
          </Pressable>
        ))}
      </View>
      {found.length === 0 && <SheetText>Nothing found.</SheetText>}
    </Sheet>
  );
}

/** A chip shows only when it finds something. */
export function FilterChips({ found, filter, onChange }: { found: DeckFilters; filter: CardFilter; onChange: (filter: CardFilter) => void }) {
  const { c } = useTheme();
  const [picking, setPicking] = useState(false);
  const { tag, ...without } = filter;
  return (
    <>
      {CHIPS.map(([key, label]) => found[key] > 0 && (
        <Chip key={key} label={`${label} · ${formatCount(found[key])}`} on={filter[key] === true} onPress={() => {
          const { [key]: was, ...rest } = filter;
          onChange(was ? rest : { ...rest, [key]: true });
        }} />
      ))}
      {found.tags.length > 0 && (tag === undefined ? (
        <Chip role="button" label="Tags" on={false} onPress={() => setPicking(true)}><IconChevron color={c.text} /></Chip>
      ) : (
        <Chip role="button" label={pathLabel(tag)} name={`Clear tag ${tag}`} on onPress={() => onChange(without)}><IconClose color={c.bg} size={14} /></Chip>
      ))}
      {picking && <TagSheet tags={found.tags} onClose={() => setPicking(false)} onPick={(picked) => { setPicking(false); onChange({ ...filter, tag: picked }); }} />}
    </>
  );
}
