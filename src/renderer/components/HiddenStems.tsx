import type { HiddenCell } from "../lib/viewModel";

/** 지장간: 여기·중기·정기 순, 정기는 크고 진하게. 글자색은 오행 */
export function HiddenStems({ list }: { list: HiddenCell[] }) {
  return (
    <span className="hs-chars" aria-label={`지장간 ${list.map((h) => h.hanja).join(" ")}`}>
      {list.map((h, i) => (
        <span key={i} className={`hc tx-${h.element}${h.main ? " jg" : ""}`} aria-hidden="true">{h.hanja}</span>
      ))}
    </span>
  );
}
