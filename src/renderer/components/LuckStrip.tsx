import { useEffect, useRef } from "react";
import { useHScroll } from "../hooks/useHScroll";
import type { LuckItem } from "../lib/viewModel";
import { CharTile } from "./CharTile";
import { HiddenStems } from "./HiddenStems";
import { IconNext, IconPrev } from "./Icons";

interface Props {
  title: string;
  sub: string;
  items: LuckItem[] | null;
  selectedKey: number | null;
  onSelect(key: number): void;
  reading: boolean;
  /** 상세: 지장간 · 12운성(일간 기준) · 12신살 년/일/시 (귀인·살은 원국에서만) */
  detail: boolean;
}

export function LuckStrip({ title, sub, items, selectedKey, onSelect, reading, detail }: Props) {
  const { ref, edges, page, scrollToKey, handlers, guard } = useHScroll();
  const first = useRef(true);
  const signature = items?.map((i) => i.key).join(",") ?? "";

  // 선택 항목(또는 목록)이 바뀌면 가운데로 이동. 처음 한 번은 애니메이션 없이
  useEffect(() => {
    if (selectedKey === null) return;
    scrollToKey(selectedKey, !first.current);
    first.current = false;
  }, [selectedKey, signature, scrollToKey]);

  // 상세/기본 전환으로 항목 크기가 바뀌면 선택 항목을 다시 가운데로
  useEffect(() => {
    if (selectedKey !== null) scrollToKey(selectedKey, false);
  }, [detail]);

  return (
    <section className={`card strip${detail ? " detail" : ""}`} aria-label={title}>
      <div className="strip-head">
        <div className="strip-title"><h2>{title}</h2><span>{sub}</span></div>
        <div className="arrows">
          <button type="button" className="arrow" aria-label={`${title} 이전`} disabled={!items || edges.atStart} onClick={() => page(-1)}><IconPrev /></button>
          <button type="button" className="arrow" aria-label={`${title} 다음`} disabled={!items || edges.atEnd} onClick={() => page(1)}><IconNext /></button>
        </div>
      </div>
      <div ref={ref} className="hs" tabIndex={0} aria-label={`${title} 목록, 좌우로 스크롤`} {...handlers}>
        {!items ? (
          <div className="empty" style={{ padding: "40px 0" }}>명식을 만들면 표시됩니다</div>
        ) : (
          items.map((it) => (
            <button
              key={it.key} type="button" className="luck" data-key={it.key}
              aria-pressed={it.key === selectedKey}
              onClick={guard(() => onSelect(it.key))}
            >
              <span className="top">{it.top}</span>
              <span className="tg">{it.pillar.stemLabel}</span>
              <CharTile cell={it.pillar.stem} pos="top" reading={reading} />
              <CharTile cell={it.pillar.branch} pos="bottom" reading={reading} />
              <span className="tg">{it.pillar.branchLabel}</span>
              <span className={`sub${it.current ? " cur" : ""}`}>{it.current && !/올해|이번/.test(it.sub) ? `현재 · ${it.sub}` : it.sub}</span>
              {detail && (
                <span className="det">
                  <span className="det-hs"><HiddenStems list={it.detail.hidden} /><b>{it.detail.stage}</b></span>
                  {it.detail.sinsal12.map((x, i) => <span key={i} className="s12"><span className="k">{"년일시"[i]}</span>{x}</span>)}
                </span>
              )}
            </button>
          ))
        )}
      </div>
    </section>
  );
}
