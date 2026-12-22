/** A deck's full name on one line. A sub-deck keeps its own name in view: the names of its parents are cut first. */
export function DeckPath({ text }: { text: string }) {
  const cut = text.lastIndexOf(" › ");
  return (
    <span className="bk-cmd-label" data-uicheck-user>
      <span>{cut < 0 ? text : text.slice(0, cut)}</span>
      {cut >= 0 && <><span>›</span><span>{text.slice(cut + 3)}</span></>}
    </span>
  );
}
