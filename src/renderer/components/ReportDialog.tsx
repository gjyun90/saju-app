import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  callAi, getKeyInfo, loadModel, loadProvider, modelInfo, modelText, providerInfo, runLimited,
  type KeyInfo, type Provider,
} from "../lib/ai";
import { capturePagesJpeg } from "../lib/capture";
import { personMeta } from "../lib/multiView";
import { imagesToPdf } from "../lib/pdf";
import { isDesktop } from "../lib/platform";
import {
  KIND_LABEL, PROMPT_VERSION, coverPrompt, dataPrompt, estimateUsd, itemDef, itemPrompt, itemsFor, maxTokensFor, normalizeItems,
  parseSection, presetsFor, reportData, reportFileName, systemPrompt,
  type ItemDef, type ItemId, type ReportKind, type ReportLength, type ReportOptions, type ReportTone, type Section, type Subject,
} from "../lib/report";
import { GenError, diagnosticText, generateSection, type GenAttempt } from "../lib/reportGen";
import { ReportStore, fromRecord, sameTarget, toRecord, type ReportRecord } from "../lib/reportStore";
import { shareOrDownload } from "../lib/share";
import type { AgeMode } from "../lib/viewModel";
import { Modal } from "./Modal";
import { ReportPages, SLOT_COLOR, type ReportDoc, type ReportPagesHandle, type SectionState } from "./ReportPages";

const reports = new ReportStore();

interface Props {
  kind: ReportKind;
  subjects: Subject[];        // 화면에 있는 사람 (가족은 이 중에서 고름)
  ageMode: AgeMode;
  defaultYear: number;
  onOpenSettings(): void;
  showToast(text: string, kind?: "info" | "error"): void;
  onClose(): void;
}

const itemsKey = (k: ReportKind) => (k === "person" ? "saju.report.items" : `saju.report.items.${k}`);
const loadItems = (k: ReportKind): ItemId[] => {
  try {
    const v = JSON.parse(localStorage.getItem(itemsKey(k)) ?? "null");
    if (Array.isArray(v)) return normalizeItems(v, k);
  } catch { /* 무시 */ }
  return presetsFor(k)[0].items;
};
const saveItems = (k: ReportKind, v: ItemId[]) => { try { localStorage.setItem(itemsKey(k), JSON.stringify(v)); } catch { /* 무시 */ } };

const STATUS_TEXT: Record<string, string> = { wait: "대기", run: "작성 중", done: "완료", error: "실패", off: "" };
const KRW = 1400; // 대략 환율 (표시용)
const kstDateTime = (ms: number) => {
  const d = new Date(ms + 9 * 3600_000);
  return `${d.getUTCFullYear()}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${String(d.getUTCDate()).padStart(2, "0")} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
};

export function ReportDialog({ kind, subjects, ageMode, defaultYear, onOpenSettings, showToast, onClose }: Props) {
  const [phase, setPhase] = useState<"setup" | "report">("setup");
  const [tab, setTab] = useState<"new" | "archive">("new");
  const [included, setIncluded] = useState<string[]>(() => subjects.map((s) => s.label));
  const [items, setItems] = useState<ItemId[]>(() => loadItems(kind));
  const [year, setYear] = useState(defaultYear);
  const [length, setLength] = useState<ReportLength>("detailed");
  const [tone, setTone] = useState<ReportTone>("friendly");
  const [sendRealName, setSendRealName] = useState(false);
  const [showData, setShowData] = useState(false);
  const provider = useMemo<Provider>(loadProvider, []);
  const model = useMemo(() => loadModel(provider), [provider]);
  const [key, setKey] = useState<KeyInfo | null>(null);
  const [archive, setArchive] = useState<ReportRecord[] | null>(null);
  const [doc, setDocState] = useState<ReportDoc | null>(null);
  const docRef = useRef<ReportDoc | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pagesRef = useRef<ReportPagesHandle>(null);
  const [pdf, setPdf] = useState<{ blob: Blob; forDoc: ReportDoc } | null>(null);
  const [pdfProgress, setPdfProgress] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const desktop = isDesktop();
  const pi = providerInfo(provider);

  const refreshArchive = useCallback(() => reports.list().then(setArchive).catch(() => setArchive([])), []);
  useEffect(() => { getKeyInfo(provider).then(setKey).catch(() => setKey({ hasKey: false, hint: "", secure: false })); }, [provider]);
  useEffect(() => { void refreshArchive(); }, [refreshArchive]);
  useEffect(() => () => abortRef.current?.abort(), []);

  const chosen = subjects.filter((s) => included.includes(s.label));
  const minPeople = kind === "family" ? 2 : kind === "pair" ? 2 : 1;
  const options: ReportOptions = { items: normalizeItems(items, kind), year, length, tone, sendRealName };
  const dataPreview = useMemo(
    () => (showData ? JSON.stringify(reportData(kind, chosen, { year, sendRealName }, Date.now(), ageMode), null, 2) : ""),
    [showData, kind, chosen, year, sendRealName, ageMode], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const match = archive?.find((r) => sameTarget(r, kind, chosen.map((s) => s.entry), year)) ?? null;

  const setDoc = useCallback((fn: (d: ReportDoc) => ReportDoc) => {
    const cur = docRef.current;
    if (!cur) return;
    const next = fn(cur);
    docRef.current = next;
    setDocState(next);
  }, []);

  const persist = useCallback(async () => {
    const d = docRef.current;
    if (!d || !d.model) return;
    try {
      const id = await reports.save(toRecord(d));
      if (docRef.current === d) setDoc((x) => ({ ...x, id }));
      else if (docRef.current) docRef.current = { ...docRef.current, id };
      void refreshArchive();
    } catch {
      showToast("리포트를 보관함에 저장하지 못했습니다", "error");
    }
  }, [setDoc, refreshArchive, showToast]);

  // ---- AI 호출 ----
  const runSection = useCallback(async (d: ReportDoc, target: "cover" | ItemDef, signal: AbortSignal, onRetry: (a: GenAttempt) => void): Promise<Section> => {
    const people = d.subjects.length;
    const req = {
      system: systemPrompt(d.options.tone),
      data: dataPrompt(reportData(d.kind, d.subjects, d.options, d.createdAt, d.mode)),
      instruction: target === "cover" ? coverPrompt(d.kind) : itemPrompt(target, d.options.length, people, d.options.items),
      maxTokens: maxTokensFor(target, d.options.length, people),
    };
    const shape = target === "cover" ? "cover" : target.shape;
    return generateSection((r, sg) => callAi(d.provider!, d.model!, r, sg), req, shape, signal, { onRetry });
  }, []);

  const setSection = useCallback((id: "cover" | ItemId, st: SectionState) => {
    setDoc((d) => (id === "cover" ? { ...d, cover: st } : { ...d, sections: { ...d.sections, [id]: st } }));
  }, [setDoc]);

  const runTargets = useCallback(async (targets: ("cover" | ItemId)[]) => {
    const d = docRef.current;
    if (!d || !d.model || !d.provider) return;
    const ctl = new AbortController();
    abortRef.current?.abort();
    abortRef.current = ctl;
    let fatal: string | null = null; // 키·잔액·모델 오류면 나머지도 멈춤
    targets.forEach((t) => setSection(t, { status: "wait" }));
    await runLimited(targets.map((t) => async () => {
      if (ctl.signal.aborted) { setSection(t, { status: "error", error: fatal ?? "취소됨" }); return; }
      setSection(t, { status: "run" });
      try {
        const data = await runSection(docRef.current!, t === "cover" ? "cover" : itemDef(t), ctl.signal,
          (a) => setSection(t, { status: "run", note: `다시 시도 중 (${a.attempt + 1}회차)` }));
        setSection(t, { status: "done", data });
      } catch (e) {
        if (e instanceof GenError) {
          setSection(t, { status: "error", error: e.message, attempts: e.attempts });
          if (e.fatal && !fatal) { fatal = `멈춤: ${e.message}`; ctl.abort(); }
          return;
        }
        if (ctl.signal.aborted || (e as DOMException).name === "AbortError") { setSection(t, { status: "error", error: fatal ?? "취소됨" }); return; }
        setSection(t, { status: "error", error: (e as Error).message });
      }
    }), 2); // 동시 요청 2개 (요청 한도 초과를 줄임)
    if (abortRef.current === ctl) abortRef.current = null;
    await persist(); // 보관함에 자동 저장
  }, [runSection, setSection, persist]);

  const copyDiagnostics = async (title: string, st: SectionState | undefined) => {
    const d = docRef.current;
    const text = diagnosticText({
      provider: d?.provider ?? "-", model: d?.model ?? "-", item: title, prompt: PROMPT_VERSION,
      attempts: st?.attempts ?? [{ attempt: 1, code: "other", message: st?.error ?? "", detail: "" }],
    });
    try { await navigator.clipboard.writeText(text); showToast("오류 내용을 복사했습니다. 대화창에 붙여 넣어 보내 주세요"); }
    catch { showToast("복사하지 못했습니다", "error"); }
  };

  const openDoc = (d: ReportDoc) => {
    docRef.current = d;
    setDocState(d);
    setPdf(null);
    setSavedPath(null);
    setPhase("report");
  };

  const start = (useAi: boolean) => {
    if (chosen.length < minPeople) { showToast(`${KIND_LABEL[kind]} 리포트는 ${minPeople}명 이상 필요합니다`, "error"); return; }
    const opts = { ...options };
    const withAi = useAi && !!key?.hasKey;
    if (withAi && !opts.items.length) { showToast("항목을 하나 이상 고르세요", "error"); return; }
    saveItems(kind, opts.items);
    if (!withAi) {
      // AI 없이: 앱 계산 표가 있는 항목만
      const calc = opts.items.filter((id) => itemDef(id).calc);
      opts.items = calc.length ? calc : itemsFor(kind).filter((d) => d.calc && d.kinds[kind] === "basic").map((d) => d.id);
    }
    const st: SectionState = { status: withAi ? "wait" : "off" };
    openDoc({
      kind, subjects: chosen, options: opts, mode: ageMode,
      provider: withAi ? provider : null, model: withAi ? model : null, createdAt: Date.now(),
      cover: st, sections: Object.fromEntries(opts.items.map((id) => [id, st])),
    });
    if (withAi) void runTargets(["cover", ...opts.items]);
  };

  const openRecord = (r: ReportRecord) => {
    const d = fromRecord(r);
    if (!d) { showToast("이 리포트의 사주를 다시 계산하지 못했습니다", "error"); return; }
    openDoc(d);
  };

  const removeRecord = async (r: ReportRecord) => {
    await reports.remove(r.id!);
    void refreshArchive();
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
        const bytes = imagesToPdf(jpgs, `사주 리포트 - ${doc.subjects.map((s) => s.entry.name).join(", ")}`);
        setPdf({ blob: new Blob([bytes], { type: "application/pdf" }), forDoc: doc });
      } catch (e) {
        if (!cancelled) showToast(`PDF를 만들지 못했습니다: ${(e as Error).message}`, "error");
      } finally {
        if (!cancelled) setPdfProgress(null);
      }
    }, 600); // 페이지 나누기가 끝난 뒤
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [desktop, doc, running, phase, pdf, showToast]);

  const fileName = doc ? reportFileName(doc.subjects.map((s) => s.entry), doc.options.year, doc.createdAt, doc.kind) : "사주리포트.pdf";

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

  // ---- 설정 화면 ----
  if (phase === "setup") {
    const usd = estimateUsd(options.items, length, modelInfo(provider, model), chosen.length);
    const noKey = key && !key.hasKey;
    const presets = presetsFor(kind);
    return (
      <Modal title={`사주 리포트 만들기 · ${KIND_LABEL[kind]}`} onClose={onClose} wide>
        <div className="rset">
          <div className="seg rset-tabs" role="tablist" aria-label="리포트">
            <button type="button" role="tab" aria-selected={tab === "new"} aria-pressed={tab === "new"} onClick={() => setTab("new")}>새 리포트</button>
            <button type="button" role="tab" aria-selected={tab === "archive"} aria-pressed={tab === "archive"} onClick={() => setTab("archive")}>보관함{archive ? ` (${archive.length})` : ""}</button>
          </div>

          {tab === "archive" ? (
            <div className="rarch" role="tabpanel">
              {!archive ? <p className="muted">불러오는 중…</p> : archive.length === 0 ? (
                <p className="muted">아직 보관된 리포트가 없습니다. AI로 만든 리포트는 자동으로 여기에 저장됩니다.</p>
              ) : archive.map((r) => (
                <div key={r.id} className="rarch-row">
                  <span className="kind">{KIND_LABEL[r.kind]}</span>
                  <span className="who"><b>{r.names.join(" · ")}</b><small>{r.year}년 · {kstDateTime(r.createdAt)} · {r.provider === "anthropic" && r.model ? modelText(r.provider, r.model) : r.model ?? "AI 없음"}</small></span>
                  <button type="button" className="btn" onClick={() => openRecord(r)}>열기</button>
                  <button type="button" className="btn" aria-label={`${r.names.join(", ")} 리포트 삭제`} onClick={() => removeRecord(r)}>삭제</button>
                </div>
              ))}
              <p className="muted small">보관함의 리포트는 AI를 다시 부르지 않고 열어서 PDF로 저장·공유할 수 있습니다. 이 기기에만 저장됩니다.</p>
            </div>
          ) : (
            <>
              <div className="rset-target">
                {subjects.map((s) => (
                  <label key={s.label} className={`rset-person${kind === "family" ? " pick" : ""}`}>
                    {kind === "family" && (
                      <input type="checkbox" checked={included.includes(s.label)}
                        onChange={(e) => setIncluded((v) => (e.target.checked ? [...v, s.label] : v.filter((x) => x !== s.label)).sort())} />
                    )}
                    <span className="slot-badge" style={{ background: SLOT_COLOR[s.label] }} aria-hidden="true">{s.label}</span>
                    <span className="pname"><b>{s.entry.name}</b><span>{personMeta(s.entry)}</span></span>
                  </label>
                ))}
                <span className="muted kindtag">{KIND_LABEL[kind]} 리포트</span>
              </div>
              {match && (
                <div className="rset-match">
                  <span>같은 사람·같은 해의 리포트가 보관함에 있습니다 ({kstDateTime(match.createdAt)})</span>
                  <button type="button" className="btn" onClick={() => openRecord(match)}>열기</button>
                </div>
              )}

              <div className="rset-cols">
                <section aria-label="항목">
                  <div className="rset-presets" role="group" aria-label="프리셋">
                    {presets.map((p) => (
                      <button key={p.id} type="button" className="btn" aria-pressed={p.items.join() === options.items.join()} onClick={() => setItems(p.items)}>{p.label}</button>
                    ))}
                  </div>
                  <div className="rset-fixed">항상 포함: 표지·요약, 명식표</div>
                  <div className="rset-items">
                    {itemsFor(kind).map((d) => (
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
                    <span className="set-text"><b>AI에 실제 이름 보내기</b><small>끄면 A·B·C·D로 보냅니다. PDF에는 항상 실제 이름</small></span>
                    <input type="checkbox" role="switch" className="switch" checked={sendRealName} onChange={(e) => setSendRealName(e.target.checked)} />
                  </label>
                  <div className="rset-ai">
                    {key === null ? <span className="muted">AI 연결 확인 중…</span> : key.hasKey ? (
                      <span>AI: {modelText(provider, model)} · {usd === null ? "비용은 각 회사 콘솔에서 확인" : `예상 비용 약 $${usd.toFixed(usd < 0.01 ? 3 : 2)} (약 ${Math.max(1, Math.round(usd * KRW))}원)`}</span>
                    ) : (
                      <span className="sheet-error">{pi.label} 연결이 설정되지 않았습니다</span>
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
                    <span className="muted">항목 {options.items.length}개 · {chosen.length}명 · 약 {chosen.length > 1 ? "1~2분" : "30~60초"}</span>
                    <button type="button" className="btn primary-btn" disabled={!key || chosen.length < minPeople} onClick={() => start(true)}>리포트 만들기</button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </Modal>
    );
  }

  // ---- 생성 중 · 미리보기 ----
  const d = doc!;
  const list: { id: "cover" | ItemId; title: string; st: SectionState | undefined }[] = [
    { id: "cover", title: "표지 요약", st: d.cover },
    ...d.options.items.map((id) => ({ id, title: itemDef(id).title, st: d.sections[id] })),
  ];
  const doneCount = list.filter((x) => x.st?.status === "done").length;
  const canRetry = !!d.model && !!d.provider && !!key?.hasKey && d.provider === provider;
  return (
    <Modal title={`사주 리포트 · ${KIND_LABEL[d.kind]}`} onClose={onClose} full>
      <div className="rrun">
        <aside className="rrun-side">
          <div className="rrun-who">
            <b>{d.subjects.map((s) => s.entry.name).join(" · ")}</b>
            <span className="muted">{d.options.year}년 · {d.provider && d.model ? modelText(d.provider, d.model) : "AI 없음"}{d.id !== undefined ? " · 보관함에 저장됨" : ""}</span>
          </div>
          {d.model && (
            <ul className="rrun-list" aria-label="항목 진행">
              {list.map((x) => (
                <li key={x.id} className={`st-${x.st?.status}`}>
                  <span className="dot" aria-hidden="true" />
                  <span className="nm">{x.title}{x.st?.status === "run" && x.st.note && <small>{x.st.note}</small>}{x.st?.status === "error" && <small className="err">{x.st.error}</small>}</span>
                  <span className="stt">{STATUS_TEXT[x.st?.status ?? "off"]}</span>
                  {x.st?.status === "error" && (
                    <button type="button" className="btn mini" title="오류 내용 복사" aria-label={`${x.title} 오류 내용 복사`} onClick={() => copyDiagnostics(x.title, x.st)}>복사</button>
                  )}
                  {(x.st?.status === "done" || x.st?.status === "error") && !running && canRetry && (
                    <button type="button" className="btn mini" onClick={() => { setPdf(null); void runTargets([x.id]); }}>다시</button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {d.model && running && <p className="muted">{doneCount}/{list.length} 완료 · 완성된 항목부터 오른쪽에 나타납니다</p>}
          {list.some((y) => y.st?.status === "error") && !running && <p className="sheet-error">{canRetry ? "실패한 항목은 [다시]로 다시 만들 수 있습니다." : "실패한 항목을 다시 만들려면 이 리포트를 만든 AI의 연결이 필요합니다."}</p>}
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
            <button type="button" className="btn" disabled={running} onClick={() => { setPhase("setup"); void refreshArchive(); }}>목록 · 새로 만들기</button>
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
