import { useEffect, useMemo, useRef, useState } from "react";
import { ELEMENT_HANJA, STEMS, compatChips, ganzhiHanja, type CompatTone } from "../../engine";
import type { HistoryEntry, HistoryInput } from "../lib/history";
import {
  YEAR_MAX, YEAR_MIN, analyzeEntry, elementCounts, followSelection, isCustom, loadSlots, personMeta,
  pickDaeun, pickYear, saveSlots, type PersonSel, type SlotKind,
} from "../lib/multiView";
import {
  analyze, daeunItems, natalView, sajuYearAt, seunItems, validateForm, wolunItems,
  type AgeMode, type Analysis, type FormState,
} from "../lib/viewModel";
import { CharTile } from "./CharTile";
import { IconClock, IconNext, IconPrev } from "./Icons";
import type { Subject } from "../lib/report";
import { MiniStrip } from "./MiniStrip";
import { NatalTable } from "./NatalTable";
import { PersonSheet } from "./PersonSheet";

interface Props {
  kind: SlotKind;
  history: HistoryEntry[];
  /** A 자리가 비어 있을 때 채울 사람 (사주분석 화면의 현재 사람) */
  fallbackFirst: HistoryInput | null;
  reading: boolean;
  ageMode: AgeMode;
  onSaveHistory(h: HistoryInput): void;
  /** 사주 리포트용: 채워진 자리의 사람들과 기준 연도 */
  onReportContext?(ctx: { subjects: Subject[]; year: number }): void;
}

const SLOTS = [
  { slot: "A", color: "#3E63B8", side: "왼쪽" },
  { slot: "B", color: "#B4487A", side: "오른쪽" },
  { slot: "C", color: "#1F7A8C", side: "" },
  { slot: "D", color: "#7A4FA3", side: "" },
];
const EL_COLOR = ["var(--wood)", "var(--fire)", "var(--earth)", "#B7AF9F", "var(--water)"];
const TONE_CLASS: Record<CompatTone, string> = { hap: "hap", chung: "chung", hyung: "hyung", neutral: "" };

// 화면을 오가도 기준 연도와 개인 선택이 유지되도록 (앱 실행 중에만)
const memory: Record<SlotKind, { year: number | null; sels: Record<number, PersonSel> }> = {
  pair: { year: null, sels: {} },
  family: { year: null, sels: {} },
};

export function MultiPage({ kind, history, fallbackFirst, reading, ageMode, onSaveHistory, onReportContext }: Props) {
  const now = useMemo(() => Date.now(), []);
  const thisYear = useMemo(() => sajuYearAt(now), [now]);
  const [slots, setSlots] = useState<(HistoryInput | null)[]>(() => {
    const s = loadSlots(kind);
    if (!s[0] && fallbackFirst) s[0] = fallbackFirst;
    return s;
  });
  const [year, setYearState] = useState<number>(memory[kind].year ?? thisYear);
  const [sels, setSelsState] = useState<Record<number, PersonSel>>(memory[kind].sels);
  const [sheet, setSheet] = useState<number | null>(null);

  const setSels = (n: Record<number, PersonSel>) => { memory[kind].sels = n; setSelsState(n); };
  const setYear = (y: number) => {
    const v = Math.min(YEAR_MAX, Math.max(YEAR_MIN, y));
    memory[kind].year = v;
    setYearState(v);
    setSels({}); // 기준 연도를 바꾸면 모두 그 해로
  };

  useEffect(() => { saveSlots(kind, slots); }, [kind, slots]);
  // 나이 기준이 바뀌면 대운 인덱스가 달라지므로 개인 선택 초기화
  const prevMode = useRef(ageMode);
  useEffect(() => {
    if (prevMode.current !== ageMode) { prevMode.current = ageMode; setSels({}); }
  }, [ageMode]); // eslint-disable-line react-hooks/exhaustive-deps

  const analyses = useMemo(() => slots.map((h) => (h ? analyzeEntry(h) : null)), [slots]);
  useEffect(() => {
    const subjects: Subject[] = [];
    slots.forEach((h, i) => { const a = analyses[i]; if (h && a) subjects.push({ entry: h, analysis: a, label: SLOTS[i].slot }); });
    onReportContext?.({ subjects, year });
  }, [slots, analyses, year, onReportContext]);

  const chips = useMemo(
    () => (kind === "pair" && analyses[0] && analyses[1] ? compatChips(analyses[0].chart, analyses[1].chart) : []),
    [kind, analyses],
  );

  const setSlot = (i: number, h: HistoryInput | null) => {
    setSlots((s) => s.map((x, k) => (k === i ? h : x)));
    const n = { ...sels };
    delete n[i];
    setSels(n);
  };

  const sheetPick = (i: number, h: HistoryInput) => {
    setSlot(i, h);
    onSaveHistory(h); // 최근 조회로 올림
    setSheet(null);
  };
  const sheetCreate = (i: number, f: FormState): string | null => {
    const v = validateForm(f);
    if (!v.ok) return v.error;
    try { analyze(v.history.name, v.birth); } catch (e) { return (e as Error).message.replace(/ \(.*\)$/, ""); }
    sheetPick(i, v.history);
    return null;
  };

  const yGz = ganzhiHanja((((year - 4) % 60) + 60) % 60);
  const yearControl = (
    <div className="year-ctl" role="group" aria-label="기준 연도">
      <span className="muted">기준 연도</span>
      <button type="button" className="arrow" aria-label="이전 해" disabled={year <= YEAR_MIN} onClick={() => setYear(year - 1)}><IconPrev /></button>
      <button type="button" className="year-label" title="올해로" onClick={() => setYear(thisYear)}>{year}년 {yGz}</button>
      <button type="button" className="arrow" aria-label="다음 해" disabled={year >= YEAR_MAX} onClick={() => setYear(year + 1)}><IconNext /></button>
    </div>
  );

  const people = slots.map((h, i) => {
    const a = analyses[i];
    return h && a ? personView(i, h, a) : null;
  });

  function personView(i: number, h: HistoryInput, a: Analysis) {
    const sel = sels[i] ?? followSelection(a, year, now, ageMode);
    const setSel = (v: PersonSel) => setSels({ ...sels, [i]: v });
    const seun = seunItems(a, sel.daeun, now, ageMode);
    const dm = STEMS[a.chart.dayMaster];
    const cycle = a.luck.daeun[sel.daeun];
    return {
      h, a, sel,
      custom: isCustom(a, sels[i], year, now, ageMode),
      reset: () => { const n = { ...sels }; delete n[i]; setSels(n); },
      natal: natalView(a.chart),
      dmText: `${dm.hanja}${ELEMENT_HANJA[dm.element]}`,
      daeunSub: `${a.luck.direction === "FORWARD" ? "순행" : "역행"} · 대운수 ${a.luck.daeunNumber}`,
      seunSub: `${ganzhiHanja(cycle.pillar.ganzhi)} 대운 ${seun[0].key}–${seun[seun.length - 1].key}`,
      wolunSub: `${sel.year}년 ${ganzhiHanja((((sel.year - 4) % 60) + 60) % 60)}`,
      daeun: <MiniStrip label="대운" items={daeunItems(a, now, ageMode)} selectedKey={sel.daeun} reading={reading}
        onSelect={(k) => setSel(pickDaeun(a, k, year, now, ageMode))} detail={kind === "pair"} />,
      seun: <MiniStrip label="세운" items={seun} selectedKey={seun.some((s) => s.key === sel.year) ? sel.year : null} reading={reading}
        onSelect={(y) => setSel(pickYear(a, sel, y, now))} detail={kind === "pair"} />,
      wolun: <MiniStrip label="월운" items={wolunItems(a, sel.year, now)} selectedKey={sel.month} reading={reading}
        onSelect={(m) => setSel({ ...sel, month: m })} detail={kind === "pair"} />,
    };
  }
  type PV = NonNullable<ReturnType<typeof personView>>;

  const badge = (i: number) => <span className="slot-badge" style={{ background: SLOTS[i].color }} aria-hidden="true">{SLOTS[i].slot}</span>;
  const resetBtn = (p: PV) => p.custom && (
    <button type="button" className="custom-btn" onClick={p.reset} aria-label={`${p.h.name} 기준 연도로 되돌리기`}>{p.sel.year}년 ↺</button>
  );
  const natalMini = (p: PV) => (
    <div className="np-row">
      {p.natal.columns.map((c) => (
        <div key={c.label} className={`np${c.isDay ? " day" : ""}`}>
          <div className="lb">{c.label}</div>
          <div className="tg">{c.stemLabel}</div>
          <CharTile cell={c.stem} pos="top" reading={reading} />
          <CharTile cell={c.branch} pos="bottom" reading={reading} />
          <div className="tg">{c.branchLabel}</div>
        </div>
      ))}
    </div>
  );
  const sheetTitle = (i: number) => (kind === "pair" ? `${SLOTS[i].side}(${SLOTS[i].slot}) 사람 선택` : `${SLOTS[i].slot} 자리 사람 선택`);

  return (
    <main className={`main multi ${kind}`}>
      <header className="mhead">
        <h1>{kind === "pair" ? "궁합" : "가족"} <span>· {kind === "pair" ? "2인" : "4인"}</span></h1>
        {kind === "pair" ? (
          <div className="chips" aria-label="두 사람의 관계">
            {chips.map((c) => (
              <span key={c.label} className={`chip ${TONE_CLASS[c.tone]}`}>{c.label} <b>{c.chars}</b> {c.text}</span>
            ))}
            {!chips.length && <span className="muted hint">두 사람을 고르면 관계가 표시됩니다</span>}
          </div>
        ) : (
          <span className="muted hint">기준 연도를 바꾸면 모두 그 해로 이동 · 각자 운은 옆으로 밀어 개별 확인</span>
        )}
        {yearControl}
      </header>

      {kind === "pair" ? (
        // 2열 × 4행 격자: 같은 행(원국·대운·세운·월운)은 좌우 카드 높이가 같음 (큰 쪽에 맞추고, 작은 쪽은 아래가 빈칸)
        <div className="pair-grid">
          {[0, 1].map((i) => {
            const p = people[i];
            return !p ? (
              <div key={`n${i}`} className="card empty-slot" style={{ gridColumn: i + 1, gridRow: 1 }}>
                {badge(i)}
                <span className="muted">{slots[i] ? "저장된 정보로 사주를 계산할 수 없습니다" : `${SLOTS[i].side} 사람을 선택하세요`}</span>
                <button type="button" className="primary" style={{ marginLeft: 0 }} onClick={() => setSheet(i)}><IconClock />사람 선택</button>
              </div>
            ) : (
              <section key={`n${i}`} className="card pcard" aria-label={`${p.h.name} 사주 원국`} style={{ gridColumn: i + 1, gridRow: 1 }}>
                <div className="phead">
                  {badge(i)}
                  <div className="pname"><b>{p.h.name}</b><span>{personMeta(p.h)}</span></div>
                  {resetBtn(p)}
                  <button type="button" className="chg" onClick={() => setSheet(i)}><IconClock />이력 · 변경</button>
                </div>
                <div className="pbody">
                  <NatalTable columns={p.natal.columns} reading={reading} compact />
                  <div className="pels">
                    <div className="pdm">일간 <b>{p.dmText}</b><br /><span className="muted">{p.natal.dayMaster.yinYang} · {p.daeunSub}</span></div>
                    {elementCounts(p.a).map((n, e, all) => (
                      <div key={e} className="elrow">
                        <span className="eh">{ELEMENT_HANJA[e]}</span>
                        <span className="bar"><span style={{ width: `${(n / all.reduce((x, y) => x + y, 0)) * 100}%`, background: EL_COLOR[e] }} /></span>
                        <span className="en">{n}</span>
                      </div>
                    ))}
                    <div className="pnote">운성 (괄호) = 그 기둥 천간 기준<br />지장간 진하게 = 정기<br />12신살 = 본인 년지/일지/시지 기준</div>
                  </div>
                </div>
              </section>
            );
          })}
          {(["대운", "세운", "월운"] as const).map((title, r) => [0, 1].map((i) => {
            const p = people[i];
            if (!p) return null;
            const sub = r === 0 ? p.daeunSub : r === 1 ? p.seunSub : p.wolunSub;
            const strip = r === 0 ? p.daeun : r === 1 ? p.seun : p.wolun;
            return (
              <div key={`${title}${i}`} className="card pstrip" aria-label={`${p.h.name} ${title}`} style={{ gridColumn: i + 1, gridRow: r + 2 }}>
                <div className="sh"><h2>{title}</h2><span>{sub}</span></div>{strip}
              </div>
            );
          }))}
        </div>
      ) : (
        <div className="family">
          <div className="fgrid fhead" aria-hidden="true">
            <div className="colh">사주 원국</div>
            <div className="colh">대운 <span>각자 현재 대운</span></div>
            <div className="colh">세운 <span>{year}년 기준 정렬</span></div>
            <div className="colh">월운 <span>{year}년</span></div>
          </div>
          {people.map((p, i) => (
            <section key={i} className="card fgrid frow" aria-label={p ? p.h.name : `${SLOTS[i].slot} 자리`}>
              {!p ? (
                <div className="fempty">
                  {badge(i)}
                  <span className="muted">{slots[i] ? "저장된 정보로 사주를 계산할 수 없습니다" : "비어 있는 자리"}</span>
                  <button type="button" className="btn" onClick={() => setSheet(i)}>사람 선택</button>
                </div>
              ) : (
                <>
                  <div className="fperson">
                    <div className="fhead-row">
                      {badge(i)}
                      <div className="pname"><b>{p.h.name} <small>{p.dmText}</small></b><span>{personMeta(p.h)}</span></div>
                      {resetBtn(p)}
                      <button type="button" className="chg icon" aria-label={`${p.h.name} 변경`} onClick={() => setSheet(i)}><IconClock /></button>
                    </div>
                    {natalMini(p)}
                  </div>
                  {p.daeun}{p.seun}{p.wolun}
                </>
              )}
            </section>
          ))}
        </div>
      )}

      {sheet !== null && (
        <PersonSheet
          slot={SLOTS[sheet].slot} color={SLOTS[sheet].color} title={sheetTitle(sheet)}
          history={history} current={slots[sheet]}
          onPick={(h) => sheetPick(sheet, h)}
          onCreate={(f) => sheetCreate(sheet, f)}
          onClear={() => { setSlot(sheet, null); setSheet(null); }}
          onClose={() => setSheet(null)}
        />
      )}
    </main>
  );
}
