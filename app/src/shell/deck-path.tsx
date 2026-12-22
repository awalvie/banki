/**
 * A deck's full name, on two lines at most. A sub-deck keeps its own name in view: a long name of its parents is
 * cut first.
 */
export function DeckPath({ text }: { text: string }) {
  const cut = text.lastIndexOf(" › ");
  return (
    <span className="bk-cmd-label" data-uicheck-user>
      {cut >= 0 && <><span className="bk-cmd-parent">{text.slice(0, cut)}</span> › </>}
      {cut < 0 ? text : text.slice(cut + 3)}
    </span>
  );
}
