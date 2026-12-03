import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BirthForm } from "./components/BirthForm";
import { IconInfo } from "./components/Icons";
import { ImagePreview } from "./components/ImagePreview";
import { LuckStrip } from "./components/LuckStrip";
import { NatalCard } from "./components/NatalCard";
import { Modal } from "./components/Modal";
import { MultiPage } from "./components/MultiPage";
import { NavRail, type Page } from "./components/NavRail";
import { ReportDialog } from "./components/ReportDialog";
import type { ReportKind, Subject } from "./lib/report";
import { SettingsDialog } from "./components/SettingsDialog";
import { TenGodMap } from "./components/TenGodMap";
import { captureElement } from "./lib/capture";
import { HistoryStore, makeBackup, parseBackup, type HistoryEntry, type HistoryInput } from "./lib/history";
import { isDesktop, saveScreenshotDesktop } from "./lib/platform";
import { shareOrDownload } from "./lib/share";
import {
  EMPTY_FORM, analyze, daeunItems, sajuYearAt, formFromHistory, initialSelection, natalView, selectionForDaeun, seunItems,
  tenGodGroups, validateForm, wolunItems, type AgeMode, type Analysis, type FormState,
} from "./lib/viewModel";
import { STEMS, ganzhiHanja } from "../engine";

const store = new HistoryStore();

type Toast = { text: string; kind: "info" | "error" } | null;

// 개인 설정(브라우저 저장소). 사용할 수 없는 환경이면 기본값
const READING_KEY = "saju.reading";
const loadReading = () => { try { return localStorage.getItem(READING_KEY) !== "0"; } catch { return true; } };
const saveReading = (v: boolean) => { try { localStorage.setItem(READING_KEY, v ? "1" : "0"); } catch { /* 무시 */ } };
const AGE_KEY = "saju.ageMode";
const loadAgeMode = (): AgeMode => { try { return localStorage.getItem(AGE_KEY) === "INTERNATIONAL" ? "INTERNATIONAL" : "KOREAN"; } catch { return "KOREAN"; } };
const saveAgeMode = (v: AgeMode) => { try { localStorage.setItem(AGE_KEY, v); } catch { /* 무시 */ } };

const DETAIL_KEY = "saju.detail";
const loadDetail = () => { try { return localStorage.getItem(DETAIL_KEY) !== "0"; } catch { return true; } };
const saveDetail = (v: boolean) => { try { localStorage.setItem(DETAIL_KEY, v ? "1" : "0"); } catch { /* 무시 */ } };

const dateStamp = () => {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
};

export function App() {
  const [page, setPage] = useState<Page>("single");
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [current, setCurrent] = useState<HistoryInput | null>(null); // 사주분석 화면의 현재 사람
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [sel, setSel] = useState<{ daeun: number; year: number; month: number } | null>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [reading, setReading] = useState(loadReading);
  const [ageMode, setAgeMode] = useState<AgeMode>(loadAgeMode);
  const [detail, setDetail] = useState(loadDetail); // 1인 화면: 기본 / 상세(지장간·12운성·신살)
  const [mapOpen, setMapOpen] = useState(false);
  const ageModeRef = useRef(ageMode);
  ageModeRef.current = ageMode;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [report, setReport] = useState<{ kind: ReportKind; subjects: Subject[]; year: number } | null>(null);
  const multiCtx = useRef<Record<"pair" | "family", { subjects: Subject[]; year: number }>>({ pair: { subjects: [], year: 0 }, family: { subjects: [], year: 0 } });
  const onPairCtx = useCallback((c: { subjects: Subject[]; year: number }) => { multiCtx.current.pair = c; }, []);
  const onFamilyCtx = useCallback((c: { subjects: Subject[]; year: number }) => { multiCtx.current.family = c; }, []);
  const [preview, setPreview] = useState<{ blob: Blob; filename: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const appRef = useRef<HTMLDivElement>(null);
  const toastTimer = useRef<number>();
  const now = useMemo(() => Date.now(), [analysis]);

  const showToast = useCallback((text: string, kind: "info" | "error" = "info") => {
    window.clearTimeout(toastTimer.current);
    setToast({ text, kind });
    toastTimer.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const refreshHistory = useCallback(() => store.list().then(setHistory), []);

  const run = useCallback((f: FormState, save: boolean) => {
    const v = validateForm(f);
    if (!v.ok) { showToast(v.error, "error"); return false; }
    let a: Analysis;
    try {
      a = analyze(v.history.name, v.birth);
    } catch (e) {
      showToast((e as Error).message.replace(/ \(.*\)$/, ""), "error");
      return false;
    }
    setAnalysis(a);
    setCurrent(v.history);
    setSel(initialSelection(a, Date.now(), ageModeRef.current));
    if (save) {
      store.save(v.history).then(refreshHistory)
        .catch(() => showToast("조회 이력을 저장하지 못했습니다", "error"));
    }
    return true;
  }, [showToast, refreshHistory]);

  // 시작: 이력을 불러오고 가장 최근 항목으로 명식 표시
  useEffect(() => {
    store.list().then((list) => {
      setHistory(list);
      if (list[0]) {
        const f = formFromHistory(list[0]);
        setForm(f);
        run(f, false);
      }
    }).catch(() => showToast("조회 이력을 불러오지 못했습니다", "error"));
  }, [run, showToast]);

  const onSubmit = () => {
    if (run(form, true)) showToast("명식을 만들고 조회 이력에 저장했습니다");
  };

  const onPickHistory = (h: HistoryEntry) => {
    const f = formFromHistory(h);
    setForm(f);
    run(f, true);
  };

  const onDeleteHistory = (h: HistoryEntry) => {
    store.remove(h.id).then(refreshHistory).catch(() => showToast("이력을 삭제하지 못했습니다", "error"));
  };

  // 궁합·가족 화면에서 고른 사람: 최근 조회로 올림
  const onSaveMultiHistory = useCallback((h: HistoryInput) => {
    store.save(h).then(refreshHistory).catch(() => showToast("조회 이력을 저장하지 못했습니다", "error"));
  }, [refreshHistory, showToast]);

  // ---- 이미지 저장 ----
  const onSaveImage = async () => {
    const prefix = page === "pair" ? "궁합" : page === "family" ? "가족" : `사주_${analysis?.name ?? "화면"}`;
    const filename = `${prefix}_${dateStamp()}`;
    if (isDesktop()) {
      const r = await saveScreenshotDesktop(filename);
      if (r.status === "saved") showToast("현재 화면을 이미지로 저장했습니다");
      else if (r.status === "error") showToast(`이미지 저장 실패: ${r.message}`, "error");
      return;
    }
    // iPad/브라우저: 캡처 → 미리보기 → (사용자가 누르면) 공유 창
    if (!appRef.current || busy) return;
    setBusy(true);
    showToast("화면을 이미지로 만드는 중입니다…");
    try {
      const blob = await captureElement(appRef.current);
      setToast(null);
      setPreview({ blob, filename: `${filename}.png` });
    } catch (e) {
      showToast(`이미지를 만들지 못했습니다: ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  };

  const onSharePreview = async () => {
    if (!preview) return;
    const r = await shareOrDownload(preview.blob, preview.filename);
    if (r === "canceled") return;
    setPreview(null);
    showToast(r === "shared" ? "공유 창으로 보냈습니다" : "이미지 파일을 내려받았습니다");
  };

  // ---- 이력 백업 ----
  const onExport = async () => {
    const json = JSON.stringify(makeBackup(history), null, 2);
    const r = await shareOrDownload(new Blob([json], { type: "application/json" }), `사주이력_${dateStamp()}.json`);
    if (r !== "canceled") showToast(`조회 이력 ${history.length}명을 내보냈습니다`);
  };

  const onImport = async (file: File) => {
    try {
      const { items, skipped } = parseBackup(await file.text());
      const { added, updated } = await store.importMany(items);
      await refreshHistory();
      showToast(`가져오기 완료: 추가 ${added}명, 갱신 ${updated}명${skipped ? `, 잘못된 항목 ${skipped}개 제외` : ""}`);
    } catch (e) {
      showToast((e as Error).message, "error");
    }
  };

  // ---- 사주 리포트 ----
  const onReport = () => {
    if (page === "single") {
      if (!analysis || !current) { showToast("먼저 생년월일시를 입력하고 지도 생성을 누르세요", "error"); return; }
      setReport({ kind: "person", subjects: [{ entry: current, analysis, label: "A" }], year: sel?.year ?? sajuYearAt(Date.now()) });
      return;
    }
    const ctx = multiCtx.current[page];
    if (page === "pair") {
      const a = ctx.subjects.find((x) => x.label === "A"), b = ctx.subjects.find((x) => x.label === "B");
      if (!a || !b) { showToast("궁합 리포트는 두 사람을 모두 선택해야 합니다", "error"); return; }
      setReport({ kind: "pair", subjects: [a, b], year: ctx.year });
    } else {
      if (ctx.subjects.length < 2) { showToast("가족 리포트는 두 사람 이상 선택해야 합니다", "error"); return; }
      setReport({ kind: "family", subjects: ctx.subjects, year: ctx.year });
    }
  };

  const onReadingChange = (v: boolean) => { setReading(v); saveReading(v); };
  const onDetailChange = (v: boolean) => { setDetail(v); saveDetail(v); };
  const onAgeModeChange = (v: AgeMode) => {
    setAgeMode(v);
    saveAgeMode(v);
    if (analysis) setSel(initialSelection(analysis, Date.now(), v)); // 기준이 바뀌면 현재 대운·올해로 다시 선택
  };

  // ---- 화면 데이터 ----
  const natal = useMemo(() => (analysis ? natalView(analysis.chart) : null), [analysis]);
  const groups = useMemo(() => (analysis ? tenGodGroups(analysis.chart) : null), [analysis]);
  const daeun = useMemo(() => (analysis ? daeunItems(analysis, now, ageMode) : null), [analysis, now, ageMode]);
  const cycle = analysis && sel ? analysis.luck.daeun[sel.daeun] : null;
  const seun = useMemo(() => (analysis && sel ? seunItems(analysis, sel.daeun, now, ageMode) : null), [analysis, sel?.daeun, now, ageMode]);
  const wolun = useMemo(() => (analysis && sel ? wolunItems(analysis, sel.year, now) : null), [analysis, sel?.year, now]);

  const selectDaeun = (i: number) => {
    if (analysis) setSel(selectionForDaeun(analysis, i, now, ageMode));
  };
  const selectYear = (year: number) => {
    if (!analysis || !sel) return;
    const months = wolunItems(analysis, year, now);
    setSel({ ...sel, year, month: Math.max(0, months.findIndex((m) => m.current)) });
  };
  const selectMonth = (month: number) => sel && setSel({ ...sel, month });

  const yearGz = analysis && sel ? ganzhiHanja((((sel.year - 4) % 60) + 60) % 60) : "";
  const dm = analysis ? STEMS[analysis.chart.dayMaster] : null;

  return (
    <div className="app" ref={appRef}>
      <NavRail
        page={page}
        onPage={setPage}
        onSaveImage={onSaveImage}
        onPdf={onReport}
        onSettings={() => setSettingsOpen(true)}
      />
      {page !== "single" ? (
        <MultiPage
          key={page} kind={page} history={history} fallbackFirst={current}
          reading={reading} ageMode={ageMode} onSaveHistory={onSaveMultiHistory}
          onReportContext={page === "pair" ? onPairCtx : onFamilyCtx}
        />
      ) : (
      <main className="main">
        <BirthForm
          form={form}
          onChange={(p) => setForm((f) => ({ ...f, ...p }))}
          onSubmit={onSubmit}
          history={history}
          onPickHistory={onPickHistory}
          onDeleteHistory={onDeleteHistory}
        />
        <div className={`body${detail ? " detail" : ""}`}>
          <div className="col-left">
            <NatalCard view={natal} reading={reading} detail={detail} onDetailChange={onDetailChange} onOpenMap={() => setMapOpen(true)} />
            {!detail && <TenGodMap groups={groups} dayMaster={dm ? { hanja: dm.hanja, hangul: dm.hangul, element: dm.element } : null} />}
          </div>
          <div className="col-right">
            <LuckStrip
              title="대운"
              sub={analysis ? `10년 단위 · ${analysis.luck.direction === "FORWARD" ? "순행" : "역행"} · 대운수 ${analysis.luck.daeunNumber} · ${ageMode === "KOREAN" ? "전통나이" : "만 나이"}` : ""}
              items={daeun} selectedKey={sel?.daeun ?? null} onSelect={selectDaeun} reading={reading} detail={detail}
            />
            <LuckStrip
              title="세운"
              sub={cycle && seun ? `${ganzhiHanja(cycle.pillar.ganzhi)} 대운 ${seun[0].key}–${seun[seun.length - 1].key}` : ""}
              items={seun} selectedKey={sel?.year ?? null} onSelect={selectYear} reading={reading} detail={detail}
            />
            <LuckStrip
              title="월운"
              sub={sel ? `${sel.year}년 ${yearGz} · 절입 기준` : ""}
              items={wolun} selectedKey={sel?.month ?? null} onSelect={selectMonth} reading={reading} detail={detail}
            />
          </div>
        </div>
      </main>
      )}

      {toast && (
        <div role="status" data-no-capture className={`toast${toast.kind === "error" ? " error" : ""}`}><IconInfo />{toast.text}</div>
      )}
      {mapOpen && detail && page === "single" && (
        <Modal title="십성 관계 지도" onClose={() => setMapOpen(false)}>
          <div className="map-modal">
            <TenGodMap groups={groups} dayMaster={dm ? { hanja: dm.hanja, hangul: dm.hangul, element: dm.element } : null} />
          </div>
        </Modal>
      )}
      {settingsOpen && (
        <SettingsDialog
          reading={reading} onReadingChange={onReadingChange}
          ageMode={ageMode} onAgeModeChange={onAgeModeChange}
          historyCount={history.length} onExport={onExport} onImport={onImport}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {report && (
        <ReportDialog
          kind={report.kind} subjects={report.subjects} ageMode={ageMode} defaultYear={report.year}
          onOpenSettings={() => { setReport(null); setSettingsOpen(true); }}
          showToast={showToast}
          onClose={() => setReport(null)}
        />
      )}
      {preview && (
        <ImagePreview blob={preview.blob} filename={preview.filename} onSave={onSharePreview} onClose={() => setPreview(null)} />
      )}
    </div>
  );
}
