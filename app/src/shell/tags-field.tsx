import { Input, Label, TextField } from "react-aria-components";

/** The tags of a card as text, spaces between them, as in Anki. */
export function TagsField({ value, onChange, label = "Tags" }: { value: string; onChange: (value: string) => void; label?: string }) {
  return (
    <TextField className="bk-field" value={value} onChange={onChange}>
      <Label>{label}</Label>
      <Input placeholder="Spaces between tags" autoCapitalize="off" autoCorrect="off" spellCheck="false" />
    </TextField>
  );
}
