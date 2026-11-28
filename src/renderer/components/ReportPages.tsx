// 사주 리포트 A4 페이지: 블록을 재서 페이지로 나눈 뒤 그린다 (미리보기·Electron 인쇄·iPad 이미지 PDF 공통)
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ELEMENT_HANJA, STEMS, compatChips, ganzhiHanja, seunFor, type CompatTone } from "../../engine";
import { modelText, type Provider } from "../lib/ai";
import type { GenAttempt } from "../lib/reportGen";
import { elementCounts, personMeta } from "../lib/multiView";
import {
  DISCLAIMER, DISCLAIMER_CALC, EL_NAME, KIND_LABEL, PROMPT_VERSION, crossRelations, itemDef, personData,
  type ItemId, type ReportKind, type ReportOptions, type Section, type Subject,
} from "../lib/report";
import {
  ageInYear, daeunIndexOfYear, daeunItems, luckTenGodText, natalView, pillarView, tenGodGroups, wolunItems,
  type AgeMode, type PillarView,
} from "../lib/viewModel";
import { CharTile } from "./CharTile";

export type SectionStatus = "wait" | "run" | "done" | "error" | "off";
export interface SectionState { status: SectionStatus; data?: Section; error?: string; note?: string; attempts?: GenAttempt[] }

export interface ReportDoc {
  id?: number;               // 보관함 번호
  kind: ReportKind;
  subjects: Subject[];
  options: ReportOptions;
  mode: AgeMode;
  provider: Provider | null; // null = AI 없이 계산 항목만
  model: string | null;
  createdAt: number;
  cover: SectionState;
  sections: Partial<Record<ItemId, SectionState>>;
}

export const SLOT_COLOR: Record<string, string> = { A: "#3E63B8", B: "#B4487A", C: "#1F7A8C", D: "#7A4FA3" };

export const PAGE_W = 794;   // A4 @96dpi
export const PAGE_H = 1123;
const CONTENT_H = PAGE_H - 48 - 40 - 28 - 24 - 24; // 위·아래 여백, 머리말, 꼬리말, 간격
const GAP = 14;

interface Block { key: string; node: ReactNode; keepWithNext?: boolean }

const EL_COLOR = ["var(--wood)", "var(--fire)", "var(--earth)", "#B7AF9F", "var(--water)"];
const TONE: Record<CompatTone, string> = { hap: "hap", chung: "chung", hyung: "hyung", neutral: "" };
const kstDate = (ms: number) => {
  const d = new Date(ms + 9 * 3600_000);
  return `${d.getUTCFullYear()}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${String(d.getUTCDate()).padStart(2, "0")}`;
};
const yearGz = (y: number) => ganzhiHanja((((y - 4) % 60) + 60) % 60);

function Tiles({ p }: { p: PillarView }) {
  return (
    <span className="r-tiles">
      <CharTile cell={p.stem} pos="top" reading />
      <CharTile cell={p.branch} pos="bottom" reading />
    </span>
  );
}

const Badge = ({ s }: { s: Subject }) => <span className="r-badge" style={{ background: SLOT_COLOR[s.label] ?? "#3E63B8" }}>{s.label}</span>;

function pending(st: SectionState | undefined): ReactNode {
  if (!st || st.status === "off") return null;
  if (st.status === "error") return <p className="r-error">이 항목을 만들지 못했습니다: {st.error}</p>;
  if (st.status !== "done") return <p className="r-wait">{st.status === "run" ? "AI가 작성하고 있습니다…" : "작성 대기 중"}</p>;
  return null;
}

function chartBlock(s: Subject, compact: boolean): ReactNode {
  const a = s.analysis;
  const nv = natalView(a.chart);
  const dm = STEMS[a.chart.dayMaster];
  const counts = elementCounts(a);
  const total = counts.reduce((x, y) => x + y, 0);
  return (
    <div className={`r-chart${compact ? " compact" : ""}`}>
      <div className="r-natal">
        {nv.columns.map((c) => (
          <div key={c.label} className={`r-col${c.isDay ? " day" : ""}`}>
            <div className="lb">{c.label}{c.unknown && " (모름)"}</div>
            <Tiles p={c} />
            <div className="tg"><span>{c.stemLabel}</span><span>{c.branchLabel}</span></div>
          </div>
        ))}
      </div>
      <div className="r-side">
        <div className="r-dm">{compact && <><Badge s={s} /> <b className="r-who">{s.entry.name}</b> · </>}일간 <b>{dm.hanja}{ELEMENT_HANJA[dm.element]}</b> · {nv.dayMaster.yinYang} · 12운성 {nv.dayMaster.stage}</div>
        {counts.map((n, e) => (
          <div key={e} className="elrow">
            <span className="eh">{ELEMENT_HANJA[e]}</span>
            <span className="bar"><span style={{ width: `${(n / total) * 100}%`, background: EL_COLOR[e] }} /></span>
            <span className="en">{n}</span>
          </div>
        ))}
        <div className="r-groups">{tenGodGroups(a.chart).map((g) => <span key={g.group}>{g.name} {g.chars.length}</span>)}</div>
      </div>
    </div>
  );
}

/** 리포트 내용을 블록 목록으로 (블록 단위로 페이지가 나뉨) */
function buildBlocks(doc: ReportDoc): Block[] {
  const { subjects, options: o, mode, kind } = doc;
  const multi = subjects.length > 1;
  const blocks: Block[] = [];
  const now = doc.createdAt;
  const cover = doc.cover.data?.kind === "cover" ? doc.cover.data : null;
  const solarText = (s: Subject) => {
    const so = s.analysis.chart.birth.solarDate;
    return s.entry.calendar === "LUNAR" ? ` (양력 ${so.y}.${String(so.m).padStart(2, "0")}.${String(so.d).padStart(2, "0")})` : "";
  };

  // 표지
  blocks.push({
    key: "cover",
    node: (
      <div className="r-cover">
        <div className="r-kind">사주 리포트 · {KIND_LABEL[kind]}</div>
        <div className={`r-name${multi ? " multi" : ""}`}>{subjects.map((x) => x.entry.name).join(" · ")}</div>
        {multi ? (
          <div className="r-people">
            {subjects.map((x) => (
              <div key={x.label} className="r-meta"><Badge s={x} /> <b>{x.entry.name}</b> {personMeta(x.entry)}{solarText(x)} · {ageInYear(x.analysis, o.year, mode)}세</div>
            ))}
          </div>
        ) : (
          <div className="r-meta">{personMeta(subjects[0].entry)}{solarText(subjects[0])}</div>
        )}
        <div className="r-meta">기준 연도 {o.year}년 {yearGz(o.year)}{multi ? "" : ` · ${ageInYear(subjects[0].analysis, o.year, mode)}세`} ({mode === "KOREAN" ? "전통나이" : "만 나이"}) · 만든 날 {kstDate(doc.createdAt)}</div>
        {cover ? (
          <div className="r-headline">
            <p>“{cover.headline}”</p>
            {cover.keywords.length > 0 && <div className="r-keys">{cover.keywords.map((k) => <span key={k}>{k}</span>)}</div>}
          </div>
        ) : doc.model ? pending(doc.cover) : null}
      </div>
    ),
  });

  // 명식표 (계산)
  blocks.push({ key: "chart-h", keepWithNext: true, node: <h2 className="r-h"><span>명식표</span><small>앱 계산</small></h2> });
  const datas = subjects.map((x) => personData(x.entry, x.analysis, { year: o.year, sendRealName: true }, now, mode, x.label));
  subjects.forEach((x, i) => {
    blocks.push({ key: `chart-${x.label}`, node: chartBlock(x, multi) });
    if (!multi && datas[i].natal.relations.length) {
      blocks.push({ key: "chart-rel", node: <p className="r-rel"><b>원국 안의 관계</b> {datas[i].natal.relations.join(" · ")}</p> });
    }
  });

  // 선택 항목
  o.items.forEach((id, idx) => {
    const def = itemDef(id);
    const st = doc.sections[id];
    const sec = st?.data;
    blocks.push({
      key: `${id}-h`, keepWithNext: true,
      node: (
        <div className="r-sec-h">
          <h2 className="r-h"><span>{idx + 1}. {def.title}</span></h2>
          {sec && sec.kind !== "cover" && <p className="r-sum">{sec.summary}</p>}
        </div>
      ),
    });

    if (id === "daeun") {
      subjects.forEach((x) => {
        const items = daeunItems(x.analysis, now, mode);
        blocks.push({
          key: `daeun-${x.label}`,
          node: (
            <div>
              {multi && <div className="r-sub"><Badge s={x} /> {x.entry.name} · {x.analysis.luck.direction === "FORWARD" ? "순행" : "역행"} · 대운수 {x.analysis.luck.daeunNumber}</div>}
              <div className="r-luck">
                {items.map((d) => (
                  <div key={d.key} className={`r-luck-it${d.current ? " cur" : ""}`}>
                    <span className="t">{d.top}</span><Tiles p={d.pillar} /><span className="g">{luckTenGodText(d.pillar)}</span><span className="s">{d.current ? "현재" : d.sub}</span>
                  </div>
                ))}
              </div>
            </div>
          ),
        });
      });
    }

    if (id === "year") {
      if (!multi) {
        const a = subjects[0].analysis;
        const di = daeunIndexOfYear(a, o.year, mode);
        const seun = pillarView(seunFor(a.chart, o.year).pillar);
        const cyc = di >= 0 ? a.luck.daeun[di] : null;
        blocks.push({
          key: "year-tbl",
          node: (
            <div className="r-year">
              <div className="r-luck-it"><span className="t">{o.year}년 세운</span><Tiles p={seun} /><span className="g">{luckTenGodText(seun)}</span></div>
              {cyc && <div className="r-luck-it"><span className="t">대운 {cyc.startAge}–{cyc.startAge + 9}세</span><Tiles p={pillarView(cyc.pillar)} /><span className="g">{luckTenGodText(pillarView(cyc.pillar))}</span></div>}
              <div className="r-year-rel">
                <b>{o.year}년의 관계</b>
                {datas[0].year.relations.length ? <ul>{datas[0].year.relations.slice(0, 8).map((r) => <li key={r}>{r}</li>)}</ul> : <p>원국·대운과 뚜렷한 합충이 없습니다.</p>}
              </div>
            </div>
          ),
        });
      } else {
        blocks.push({
          key: "year-multi",
          node: (
            <div className="r-year-grid">
              {subjects.map((x, i) => {
                const a = x.analysis;
                const di = daeunIndexOfYear(a, o.year, mode);
                const seun = pillarView(seunFor(a.chart, o.year).pillar);
                const cyc = di >= 0 ? a.luck.daeun[di] : null;
                return (
                  <div key={x.label} className="r-year-card">
                    <div className="r-sub"><Badge s={x} /> {x.entry.name} · {ageInYear(a, o.year, mode)}세</div>
                    <div className="r-year-tiles">
                      <div className="r-luck-it"><span className="t">세운</span><Tiles p={seun} /><span className="g">{luckTenGodText(seun)}</span></div>
                      {cyc && <div className="r-luck-it"><span className="t">대운</span><Tiles p={pillarView(cyc.pillar)} /><span className="g">{luckTenGodText(pillarView(cyc.pillar))}</span></div>}
                      <ul className="r-mini-rel">{datas[i].year.relations.slice(0, 4).map((r) => <li key={r}>{r}</li>)}{!datas[i].year.relations.length && <li>뚜렷한 합충 없음</li>}</ul>
                    </div>
                  </div>
                );
              })}
            </div>
          ),
        });
      }
    }

    if (id === "relation" && subjects.length >= 2) {
      const [a, b] = subjects;
      const chips = compatChips(a.analysis.chart, b.analysis.chart);
      const cross = crossRelations(a, b, a.entry.name, b.entry.name);
      blocks.push({
        key: "rel-chips",
        node: (
          <div className="r-rel-box">
            <div className="r-chips">{chips.map((c) => <span key={c.label} className={`chip ${TONE[c.tone]}`}>{c.label} <b>{c.chars}</b> {c.text}</span>)}</div>
            {cross.length > 0 && <ul className="r-cross">{cross.slice(0, 16).map((r) => <li key={r}>{r}</li>)}</ul>}
          </div>
        ),
      });
    }

    if (id === "family") {
      const rows: { a: Subject; b: Subject }[] = [];
      for (let i = 0; i < subjects.length; i++) for (let j = i + 1; j < subjects.length; j++) rows.push({ a: subjects[i], b: subjects[j] });
      const total = [0, 0, 0, 0, 0];
      subjects.forEach((x) => elementCounts(x.analysis).forEach((n, e) => { total[e] += n; }));
      const sum = total.reduce((x, y) => x + y, 0);
      blocks.push({
        key: "fam-tbl",
        node: (
          <div className="r-fam">
            {rows.map(({ a, b }) => (
              <div key={a.label + b.label} className="r-fam-row">
                <span className="who"><Badge s={a} /><Badge s={b} /> {a.entry.name} – {b.entry.name}</span>
                <span className="r-chips">{compatChips(a.analysis.chart, b.analysis.chart).map((c) => <span key={c.label} className={`chip ${TONE[c.tone]}`}>{c.label} <b>{c.chars}</b> {c.text}</span>)}</span>
              </div>
            ))}
            <div className="r-fam-el">
              <b>가족 전체 오행</b>
              {total.map((n, e) => (
                <div key={e} className="elrow">
                  <span className="eh">{ELEMENT_HANJA[e]}</span>
                  <span className="bar"><span style={{ width: `${(n / sum) * 100}%`, background: EL_COLOR[e] }} /></span>
                  <span className="en">{n}</span>
                </div>
              ))}
            </div>
          </div>
        ),
      });
    }

    const waiting = pending(st);
    if (id === "months") {
      const ms = subjects.map((x) => wolunItems(x.analysis, o.year, 0));
      const texts = sec?.kind === "months" ? sec.months : [];
      ms[0].forEach((m, k) => blocks.push({
        key: `m-${k}`,
        node: (
          <div className={`r-month${multi ? " multi" : ""}`}>
            <span className="mm">{m.top}<small>{m.sub}</small></span>
            <Tiles p={m.pillar} />
            <span className="g">{multi ? subjects.map((x, i) => <span key={x.label} className="gl">{x.label} {luckTenGodText(ms[i][k].pillar)}</span>) : luckTenGodText(m.pillar)}</span>
            <span className="tx">{texts.find((t) => t.month === m.top)?.text ?? texts[k]?.text ?? ""}</span>
          </div>
        ),
      }));
    }
    if (waiting) blocks.push({ key: `${id}-wait`, node: waiting });
    if (sec?.kind === "text") sec.paragraphs.forEach((p, k) => blocks.push({ key: `${id}-p${k}`, node: <p className="r-p">{p}</p> }));
    if (sec && sec.kind !== "cover" && sec.points.length) {
      blocks.push({ key: `${id}-pts`, node: <ul className="r-points">{sec.points.map((p) => <li key={p}>{p}</li>)}</ul> });
    }
  });

  blocks.push({
    key: "end",
    node: (
      <div className="r-end">
        <p>{doc.model ? DISCLAIMER : DISCLAIMER_CALC}</p>
        <p>계산: 사주 분석 지도 엔진(진태양시·절입 기준, 출생지 서울){doc.provider && doc.model ? ` · 해석: ${modelText(doc.provider, doc.model)} · 프롬프트 ${PROMPT_VERSION}` : " · AI 해석 없음"}</p>
      </div>
    ),
  });
  return blocks;
}

/** 블록 높이로 페이지 나누기 (keepWithNext 제목은 다음 블록과 함께) */
export function paginate(heights: number[], keep: boolean[], limit = CONTENT_H): number[][] {
  const pages: number[][] = [[]];
  let used = 0;
  for (let i = 0; i < heights.length; i++) {
    const h = heights[i] + GAP;
    const cur = pages[pages.length - 1];
    const need = keep[i] && i + 1 < heights.length ? h + heights[i + 1] + GAP : h;
    if (cur.length && used + Math.min(need, limit) > limit) {
      pages.push([i]);
      used = h;
    } else {
      cur.push(i);
      used += h;
    }
  }
  return pages;
}

export interface ReportPagesHandle { pageElements(): HTMLElement[]; root(): HTMLElement | null }

interface Props { doc: ReportDoc; scale?: number }

export const ReportPages = forwardRef<ReportPagesHandle, Props>(function ReportPages({ doc, scale = 1 }, ref) {
  const blocks = useMemo(() => buildBlocks(doc), [doc]);
  const measureRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<number[][]>([blocks.map((_, i) => i)]);
  const [fontsReady, setFontsReady] = useState(false);

  useEffect(() => { document.fonts?.ready.then(() => setFontsReady(true)).catch(() => setFontsReady(true)); }, []);

  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    const kids = Array.from(el.children) as HTMLElement[];
    const next = paginate(kids.map((k) => k.offsetHeight), blocks.map((b) => !!b.keepWithNext));
    setPages((p) => (JSON.stringify(p) === JSON.stringify(next) ? p : next));
  }, [blocks, fontsReady]);

  useImperativeHandle(ref, () => ({
    pageElements: () => Array.from(rootRef.current?.querySelectorAll<HTMLElement>(".rpage") ?? []),
    root: () => rootRef.current,
  }));

  const head = `${doc.subjects.map((x) => x.entry.name).join(" · ")} · ${doc.options.year}년`;
  return (
    <div className="report" ref={rootRef}>
      <div className="rpage-measure" ref={measureRef} aria-hidden="true">
        {blocks.map((b) => <div key={b.key} className="rblock">{b.node}</div>)}
      </div>
      {pages.map((idx, pi) => (
        <div key={pi} className="rpage-wrap" style={{ width: PAGE_W * scale, height: PAGE_H * scale }}>
          <section className="rpage" style={scale !== 1 ? { transform: `scale(${scale})` } : undefined} aria-label={`${pi + 1}쪽`}>
            <header className="rpage-head"><span>사주 분석 지도 · 사주 리포트</span><span>{head}</span></header>
            <div className="rpage-body">
              {idx.map((i) => <div key={blocks[i].key} className="rblock">{blocks[i].node}</div>)}
            </div>
            <footer className="rpage-foot"><span>{doc.model ? DISCLAIMER : DISCLAIMER_CALC}</span><span>{pi + 1} / {pages.length}</span></footer>
          </section>
        </div>
      ))}
    </div>
  );
});

export { EL_NAME };
