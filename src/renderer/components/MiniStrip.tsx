import { useEffect, useRef } from "react";
import { useHScroll } from "../hooks/useHScroll";
import type { LuckItem } from "../lib/viewModel";
import { CharTile } from "./CharTile";
import { HiddenStems } from "./HiddenStems";

interface Props {
  label: string;
  items: LuckItem[];
  selectedKey: number | null;
  onSelect(key: number): void;
  reading: boolean;
  /** 궁합 화면: 지장간 · 12운성 · 12신살 년/일/시 추가 */
  detail?: boolean;
}

/** 궁합·가족 화면의 작은 가로 스크롤 목록 (좌우 버튼 없음: 밀기, 마우스 끌기, 휠) */
export function MiniStrip({ label, items, selectedKey, onSelect, reading, detail }: Props) {
  const { ref, scrollToKey, handlers, guard } = useHScroll();
  const first = useRef(true);
  const signature = items.map((i) => i.key).join(",");

  useEffect(() => {
    if (selectedKey === null) return;
    scrollToKey(selectedKey, !first.current);
    first.current = false;
  }, [selectedKey, signature, scrollToKey]);

  // 마우스 휠(세로)을 가로 이동으로 — 윈도우 마우스 사용자용
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [ref]);

  return (
    <div ref={ref} className={`hs mini${detail ? " detail" : ""}`} tabIndex={0} aria-label={`${label} 목록, 좌우로 스크롤`} {...handlers}>
      {items.map((it) => (
        <button
          key={it.key} type="button" className="luck" data-key={it.key}
          aria-pressed={it.key === selectedKey} aria-label={`${label} ${it.top}`}
          onClick={guard(() => onSelect(it.key))}
        >
          <span className="top">{it.top}</span>
          <span className="tg">{it.pillar.stemLabel}</span>
          <CharTile cell={it.pillar.stem} pos="top" reading={reading} />
          <CharTile cell={it.pillar.branch} pos="bottom" reading={reading} />
          <span className="tg">{it.pillar.branchLabel}</span>
          <span className={`sub${it.current ? " cur" : ""}`}>{it.current && !/올해|이번/.test(it.sub) ? "현재" : it.sub.replace(/^올해 · /, "올해·")}</span>
          {detail && (
            <span className="det">
              <span className="det-hs"><HiddenStems list={it.detail.hidden} /><b>{it.detail.stage}</b></span>
              {it.detail.sinsal12.map((x, i) => <span key={i} className="s12"><span className="k">{"년일시"[i]}</span>{x}</span>)}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
