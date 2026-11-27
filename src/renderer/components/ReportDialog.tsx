import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AiError, callClaude, getKeyInfo, loadModel, runLimited, type KeyInfo } from "../lib/ai";
import { capturePagesJpeg } from "../lib/capture";
import type { HistoryInput } from "../lib/history";
import { imagesToPdf } from "../lib/pdf";
import { isDesktop } from "../lib/platform";
import {
  COVER_PROMPT, PERSON_ITEMS, PRESETS, dataPrompt, estimateUsd, itemDef, itemPrompt, maxTokensFor, modelInfo,
  normalizeItems, parseSection, personData, reportFileName, systemPrompt,
  type ItemDef, type ItemId, type ReportLength, type ReportOptions, type ReportTone, type Section,
} from "../lib/report";
import { shareOrDownload } from "../lib/share";
import type { AgeMode, Analysis } from "../lib/viewModel";
import { Modal } from "./Modal";
import { ReportPages, type ReportDoc, type ReportPagesHandle, type SectionState } from "./ReportPages";

interface Props {
  entry: HistoryInput;
  analysis: Analysis;
  ageMode: AgeMode;
  defaultYear: number;
  lastDoc: ReportDoc | null;
  onDoc(doc: ReportDoc): void;
  onOpenSettings(): void;
  showToast(text: string, kind?: "info" | "error"): void;
  onClose(): void;
}

const ITEMS_KEY = "saju.report.items";
const loadItems = (): ItemId[] => {
  try {
    const v = JSON.parse(localStorage.getItem(ITEMS_KEY) ?? "null");
    if (Array.isArray(v)) return normalizeItems(v.filter((x) => PERSON_ITEMS.some((d) => d.id === x)));
  } catch { /* 무시 */ }
  return PRESETS[0].items;
};
const saveItems = (v: ItemId[]) => { try { localStorage.setItem(ITEMS_KEY, JSON.stringify(v)); } catch { /* 무시 */ } };

const STATUS_TEXT: Record<string, string> = { wait: "대기", run: "작성 중", done: "완료", error: "실패", off: "" };
const KRW = 1400; // 대략 환율 (표시용)

const sameEntry = (a: HistoryInput, b: HistoryInput) =>
  a.name === b.name && a.year === b.year && a.month === b.month && a.day === b.day && a.time === b.time && a.calendar === b.calendar && a.gender === b.gender;

export function ReportDialog({ entry, analysis, ageMode, defaultYear, lastDoc, onDoc, onOpenSettings, showToast, onClose }: Props) {
  const reusable = lastDoc && sameEntry(lastDoc.entry, entry) ? lastDoc : null;
  const [phase, setPhase] = useState<"setup" | "report">(reusable ? "report" : "setup");
  const [items, setItems] = useState<ItemId[]>(reusable?.options.items ?? loadItems);
  const [year, setYear] = useState(reusable?.options.year ?? defaultYear);
  const [length, setLength] = useState<ReportLength>(reusable?.options.length ?? "detailed");
  const [tone, setTone] = useState<ReportTone>(reusable?.options.tone ?? "friendly");
  const [sendRealName, setSendRealName] = useState(reusable?.options.sendRealName ?? false);
  const [showData, setShowData] = useState(false);
  const [key, setKey] = useState<KeyInfo | null>(null);
  const model = useMemo(loadModel, []);
  const [doc, setDocState] = useState<ReportDoc | null>(reusable);
  const docRef = useRef<ReportDoc | null>(reusable);
  const abortRef = useRef<AbortController | null>(null);
  const pagesRef = useRef<ReportPagesHandle>(null);
  const [pdf, setPdf] = useState<{ blob: Blob; forDoc: ReportDoc } | null>(null);
  const [pdfProgress, setPdfProgress] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const desktop = isDesktop();

  useEffect(() => { getKeyInfo().then(setKey).catch(() => setKey({ hasKey: false, hint: "", secure: false })); }, []);
  useEffect(() => () => abortRef.current?.abort(), []);

  const setDoc = useCallback((fn: (d: ReportDoc) => ReportDoc) => {
    const cur = docRef.current;
    if (!cur) return;
    const next = fn(cur);
    docRef.current = next;
    setDocState(next);
    onDoc(next);
  }, [onDoc]);

  const options: ReportOptions = { items: normalizeItems(items), year, length, tone, sendRealName };
  const dataPreview = useMemo(
    () => JSON.stringify(personData(entry, analysis, { year, sendRealName }, Date.now(), ageMode), null, 2),
    [entry, analysis, year, sendRealName, ageMode],
  );

  // ---- AI 호출 ----
  const runSection = useCallback(async (d: ReportDoc, target: "cover" | ItemDef, signal: AbortSignal): Promise<Section> => {
    const data = dataPrompt(personData(d.entry, d.analysis, d.options, d.createdAt, d.mode));
    const req = {
      model: d.model!, system: systemPrompt(d.options.tone), data,
      instruction: target === "cover" ? COVER_PROMPT : itemPrompt(target, d.options.length),
      maxTokens: maxTokensFor(target, d.options.length),
    };
    const shape = target === "cover" ? "cover" : target.shape;
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt++) { // 형식이 틀리면 한 번 더
      const text = await callClaude(req, signal);
      try { return parseSection(text, shape); } catch (e) { lastErr = e; }
    }
    throw new AiError(`응답 형식이 올바르지 않습니다 (${(lastErr as Error).message})`, true);
  }, []);

  const setSection = useCallback((id: "cover" | ItemId, st: SectionState) => {
    setDoc((d) => (id === "cover" ? { ...d, cover: st } : { ...d, sections: { ...d.sections, [id]: st } }));
  }, [setDoc]);

  const runTargets = useCallback(async (targets: ("cover" | ItemId)[]) => {
    const d = docRef.current;
    if (!d || !d.model) return;
    const ctl = new AbortController();
    abortRef.current?.abort();
    abortRef.current = ctl;
    targets.forEach((t) => setSection(t, { status: "wait" }));
    await runLimited(targets.map((t) => async () => {
      if (ctl.signal.aborted) return;
      setSection(t, { status: "run" });
      try {
        const data = await runSection(docRef.current!, t === "cover" ? "cover" : itemDef(t), ctl.signal);
        setSection(t, { status: "done", data });
      } catch (e) {
        if (ctl.signal.aborted || (e as DOMException).name === "AbortError") { setSection(t, { status: "error", error: "취소됨" }); return; }
        setSection(t, { status: "error", error: (e as Error).message });
      }
    }), 3);
    if (abortRef.current === ctl) abortRef.current = null;
  }, [runSection, setSection]);

  const start = (useAi: boolean) => {
    const opts = { ...options };
    if (!opts.items.length && useAi && key?.hasKey) { showToast("항목을 하나 이상 고르세요", "error"); return; }
    saveItems(opts.items);
    const withAi = useAi && !!key?.hasKey;
    if (!withAi) {
      // AI 없이: 앱 계산 표가 있는 항목만 (대운 흐름, 연간 운세, 월별 운세)
      const calc = opts.items.filter((id) => id === "daeun" || id === "year" || id === "months");
      opts.items = calc.length ? calc : ["daeun", "year"];
    }
    const st: SectionState = { status: withAi ? "wait" : "off" };
    const d: ReportDoc = {
      entry, analysis, options: opts, mode: ageMode, model: withAi ? model : null, createdAt: Date.now(),
      cover: st, sections: Object.fromEntries(opts.items.map((id) => [id, st])),
    };
    docRef.current = d;
    setDocState(d);
    onDoc(d);
    setPdf(null);
    setSavedPath(null);
    setPhase("report");
    if (withAi) void runTargets(["cover", ...opts.items]);
  };

  const running = !!doc && [doc.cover, ...Object.values(doc.sections)].some((s) => s?.status === "wait" || s?.status === "run");

  // ---- iPad/브라우저: 다 만들어지면 미리 PDF로 묶어 둠 (공유 창은 누른 순간 바로 열려야 하므로) ----
  useEffect(() => {
    if (desktop || !doc || running || phase !== "report") return;
    if (pdf?.forDoc === doc) return;
    let cancelled = false;
    const t = window.setTimeout(async () => {
      const h = pagesRef.current;
      const root = h?.root();
      const pages = h?.pageElements() ?? [];
      if (!root || !pages.length) return;
      try {
        setPdfProgress(`PDF 준비 중 0/${pages.length}`);
        const jpgs = await capturePagesJpeg(root, pages, (n) => !cancelled && setPdfProgress(`PDF 준비 중 ${n}/${pages.length}`));
        if (cancelled) return;
        const bytes = imagesToPdf(jpgs, `사주 리포트 - ${doc.entry.name}`);
        setPdf({ blob: new Blob([bytes], { type: "application/pdf" }), forDoc: doc });
      } catch (e) {
        if (!cancelled) showToast(`PDF를 만들지 못했습니다: ${(e as Error).message}`, "error");
      } finally {
        if (!cancelled) setPdfProgress(null);
      }
    }, 600); // 페이지 나누기가 끝난 뒤
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [desktop, doc, running, phase, pdf, showToast]);

  const fileName = doc ? reportFileName(doc.entry, doc.options.year, doc.createdAt) : "사주리포트.pdf";

  const onShare = async () => {
    if (!pdf) return;
    const r = await shareOrDownload(pdf.blob, fileName);
    if (r === "shared") showToast("공유 창으로 보냈습니다");
    else if (r === "downloaded") showToast("PDF 파일을 내려받았습니다");
  };

  // ---- Windows: 인쇄용 페이지를 띄운 뒤 메인 프로세스가 PDF로 저장 ----
  const onSaveDesktop = async () => {
    if (!window.sajuDesktop || printing) return;
    setPrinting(true);
    await new Promise((r) => window.setTimeout(r, 300)); // 인쇄용 페이지 나누기
    try {
      const r = await window.sajuDesktop.saveReportPdf(fileName);
      if (r.saved) { setSavedPath(r.path ?? null); showToast("PDF로 저장했습니다"); }
      else if (r.error) showToast(`PDF 저장 실패: ${r.error}`, "error");
    } finally {
      setPrinting(false);
    }
  };

  // ---- 화면 ----
  if (phase === "setup") {
    const usd = estimateUsd(options.items, length, model);
    const noKey = key && !key.hasKey;
    return (
      <Modal title="사주 리포트 만들기" onClose={onClose} wide>
        <div className="rset">
          <div className="rset-target">
            <span className="slot-badge" style={{ background: "#3E63B8" }} aria-hidden="true">A</span>
            <div className="pname"><b>{entry.name}</b><span>{entry.gender === "M" ? "남" : "여"} · {entry.calendar === "LUNAR" ? "음력" : "양력"} {entry.year}.{entry.month}.{entry.day} · {entry.time ?? "시간 모름"}</span></div>
            <span className="muted">개인 리포트</span>
          </div>

          <div className="rset-cols">
            <section aria-label="항목">
              <div className="rset-presets" role="group" aria-label="프리셋">
                {PRESETS.map((p) => (
                  <button key={p.id} type="button" className="btn" aria-pressed={p.items.join() === options.items.join()} onClick={() => setItems(p.items)}>{p.label}</button>
                ))}
              </div>
              <div className="rset-fixed">항상 포함: 표지·요약, 명식표</div>
              <div className="rset-items">
                {PERSON_ITEMS.map((d) => (
                  <label key={d.id} className="rset-item">
                    <input type="checkbox" checked={items.includes(d.id)} onChange={(e) => setItems((v) => (e.target.checked ? [...v, d.id] : v.filter((x) => x !== d.id)))} />
                    <span><b>{d.title}</b><small>{d.desc}</small></span>
                  </label>
                ))}
              </div>
            </section>

            <section aria-label="옵션" className="rset-opts">
              <div className="set-row">
                <span className="set-text"><b>기준 연도</b><small>연간·월별 운세의 해</small></span>
                <div className="row">
                  <button type="button" className="arrow" aria-label="이전 해" onClick={() => setYear(year - 1)}>‹</button>
                  <b style={{ minWidth: 64, textAlign: "center" }}>{year}년</b>
                  <button type="button" className="arrow" aria-label="다음 해" onClick={() => setYear(year + 1)}>›</button>
                </div>
              </div>
              <div className="set-row">
                <span className="set-text" id="r-len"><b>분량</b></span>
                <div className="seg" role="group" aria-labelledby="r-len">
                  <button type="button" style={{ padding: "0 12px" }} aria-pressed={length === "brief"} onClick={() => setLength("brief")}>간단히</button>
                  <button type="button" style={{ padding: "0 12px" }} aria-pressed={length === "detailed"} onClick={() => setLength("detailed")}>자세히</button>
                </div>
              </div>
              <div className="set-row">
                <span className="set-text" id="r-tone"><b>말투</b></span>
                <div className="seg" role="group" aria-labelledby="r-tone">
                  <button type="button" style={{ padding: "0 10px" }} aria-pressed={tone === "friendly"} onClick={() => setTone("friendly")}>용어+쉬운 말</button>
                  <button type="button" style={{ padding: "0 10px" }} aria-pressed={tone === "plain"} onClick={() => setTone("plain")}>쉬운 말만</button>
                </div>
              </div>
              <label className="set-row">
                <span className="set-text"><b>AI에 실제 이름 보내기</b><small>끄면 'A'로 보냅니다. PDF에는 항상 실제 이름</small></span>
                <input type="checkbox" role="switch" className="switch" checked={sendRealName} onChange={(e) => setSendRealName(e.target.checked)} />
              </label>
              <div className="rset-ai">
                {key === null ? <span className="muted">AI 연결 확인 중…</span> : key.hasKey ? (
                  <span>AI: Claude {modelInfo(model).label} · 예상 비용 약 ${usd.toFixed(usd < 0.01 ? 3 : 2)} (약 {Math.max(1, Math.round(usd * KRW))}원)</span>
                ) : (
                  <span className="sheet-error">AI 연결이 설정되지 않았습니다</span>
                )}
                <button type="button" className="linkish" onClick={() => setShowData((v) => !v)}>{showData ? "보내는 정보 닫기" : "AI로 보내는 정보 보기"}</button>
              </div>
              {showData && <pre className="rset-data" tabIndex={0}>{dataPreview}</pre>}
            </section>
          </div>

          <div className="dialog-foot">
            {noKey ? (
              <>
                <button type="button" className="btn" onClick={() => start(false)}>AI 없이 만들기 (명식표·운 표만)</button>
                <button type="button" className="btn primary-btn" onClick={onOpenSettings}>AI 연결 설정</button>
              </>
            ) : (
              <>
                <span className="muted">항목 {options.items.length}개 · 1인 기준 30~60초</span>
                <button type="button" className="btn primary-btn" disabled={!key} onClick={() => start(true)}>리포트 만들기</button>
              </>
            )}
          </div>
        </div>
      </Modal>
    );
  }

  const d = doc!;
  const list: { id: "cover" | ItemId; title: string; st: SectionState | undefined }[] = [
    { id: "cover", title: "표지 요약", st: d.cover },
    ...d.options.items.map((id) => ({ id, title: itemDef(id).title, st: d.sections[id] })),
  ];
  const doneCount = list.filter((x) => x.st?.status === "done").length;
  return (
    <Modal title="사주 리포트" onClose={onClose} full>
      <div className="rrun">
        <aside className="rrun-side">
          <div className="rrun-who"><b>{d.entry.name}</b><span className="muted">{d.options.year}년 · {d.model ? `Claude ${modelInfo(d.model).label}` : "AI 없음"}</span></div>
          {d.model && (
            <ul className="rrun-list" aria-label="항목 진행">
              {list.map((x) => (
                <li key={x.id} className={`st-${x.st?.status}`}>
                  <span className="dot" aria-hidden="true" />
                  <span className="nm">{x.title}</span>
                  <span className="stt">{STATUS_TEXT[x.st?.status ?? "off"]}</span>
                  {(x.st?.status === "done" || x.st?.status === "error") && !running && (
                    <button type="button" className="btn mini" onClick={() => { setPdf(null); void runTargets([x.id]); }}>다시</button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {d.model && running && <p className="muted">{doneCount}/{list.length} 완료 · 완성된 항목부터 오른쪽에 나타납니다</p>}
          {list.some((y) => y.st?.status === "error") && !running && <p className="sheet-error">실패한 항목은 [다시]로 다시 만들 수 있습니다.</p>}
          <div className="rrun-actions">
            {running ? (
              <button type="button" className="btn" onClick={() => abortRef.current?.abort()}>멈추기</button>
            ) : desktop ? (
              <>
                <button type="button" className="btn primary-btn" disabled={printing} onClick={onSaveDesktop}>{printing ? "PDF 만드는 중…" : "PDF 저장"}</button>
                {savedPath && <button type="button" className="btn" onClick={() => window.sajuDesktop?.showItemInFolder(savedPath)}>폴더 열기</button>}
                {savedPath && <p className="muted small">저장한 파일을 카카오톡 PC 대화창으로 끌어다 놓으면 보낼 수 있습니다.</p>}
              </>
            ) : (
              <>
                <button type="button" className="btn primary-btn" disabled={!pdf || pdf.forDoc !== d} onClick={onShare}>{pdf && pdf.forDoc === d ? "공유 · 저장…" : pdfProgress ?? "PDF 준비 중…"}</button>
                <p className="muted small">공유 창에서 카카오톡, 메일, 'iPad에 저장'을 고를 수 있습니다.</p>
              </>
            )}
            <button type="button" className="btn" disabled={running} onClick={() => setPhase("setup")}>새로 만들기</button>
          </div>
        </aside>
        <div className="rrun-pages">
          <ReportPages ref={pagesRef} doc={d} scale={0.78} />
        </div>
      </div>
      {printing && createPortal(<div id="print-root"><ReportPages doc={d} /></div>, document.body)}
    </Modal>
  );
}

