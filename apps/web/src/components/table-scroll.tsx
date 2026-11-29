/** Wide tables scroll sideways inside this box. `relative` keeps screen-reader-only labels (absolutely positioned) inside it, so they cannot widen the page on phones. */
export function TableScroll({ children }: { children: React.ReactNode }) {
  return <div className="pc-scroll relative">{children}</div>;
}
