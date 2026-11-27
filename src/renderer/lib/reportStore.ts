// 리포트 보관함 (IndexedDB) — 만든 리포트를 기기에 저장해 AI를 다시 부르지 않고 열고 내보냄
import type { ReportDoc, SectionState } from "../components/ReportPages";
import { isProvider } from "./ai";
import { sameBirth, type HistoryInput } from "./history";
import { analyzeEntry } from "./multiView";
import type { ItemId, ReportKind, ReportOptions } from "./report";
import type { AgeMode } from "./viewModel";

export interface ReportRecord {
  id?: number;
  createdAt: number;
  updatedAt: number;
  kind: ReportKind;
  year: number;
  names: string[];
  subjects: { entry: HistoryInput; label: string }[];
  options: ReportOptions;
  mode: AgeMode;
  provider: string | null;
  model: string | null;
  cover: SectionState;
  sections: Partial<Record<ItemId, SectionState>>;
}

const DB_NAME = "saju-reports";
const STORE = "reports";
const MAX = 200;

const plainEntry = (h: HistoryInput): HistoryInput => ({
  name: h.name, gender: h.gender, calendar: h.calendar, isLeapMonth: h.isLeapMonth, year: h.year, month: h.month, day: h.day, time: h.time,
});

/** 만드는 중인 항목은 '실패'로 바꿔 저장 (다시 열었을 때 [다시]로 만들 수 있게) */
const settle = (s: SectionState): SectionState =>
  s.status === "wait" || s.status === "run" ? { status: "error", error: "만드는 도중 멈춤" } : s;

export function toRecord(d: ReportDoc, now = Date.now()): ReportRecord {
  return {
    ...(d.id !== undefined ? { id: d.id } : {}),
    createdAt: d.createdAt, updatedAt: now, kind: d.kind, year: d.options.year,
    names: d.subjects.map((s) => s.entry.name),
    subjects: d.subjects.map((s) => ({ entry: plainEntry(s.entry), label: s.label })),
    options: d.options, mode: d.mode, provider: d.provider, model: d.model,
    cover: settle(d.cover),
    sections: Object.fromEntries(Object.entries(d.sections).map(([k, v]) => [k, v ? settle(v) : v])) as ReportRecord["sections"],
  };
}

/** 저장된 리포트 → 화면용 (사주는 저장된 생년월일시로 다시 계산) */
export function fromRecord(r: ReportRecord): ReportDoc | null {
  const subjects = r.subjects.map((s) => {
    const analysis = analyzeEntry(s.entry);
    return analysis ? { entry: s.entry, analysis, label: s.label } : null;
  });
  if (subjects.some((s) => !s)) return null;
  return {
    id: r.id, kind: r.kind, subjects: subjects as ReportDoc["subjects"], options: r.options, mode: r.mode,
    provider: isProvider(r.provider) ? r.provider : null, model: r.model, createdAt: r.createdAt,
    cover: r.cover, sections: r.sections,
  };
}

/** 같은 종류·같은 사람들(순서 포함)·같은 기준 연도의 리포트인지 */
export const sameTarget = (r: ReportRecord, kind: ReportKind, entries: HistoryInput[], year: number) =>
  r.kind === kind && r.year === year && r.subjects.length === entries.length && r.subjects.every((s, i) => sameBirth(s.entry, entries[i]));

const req = <T,>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});
const done = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
  tx.onabort = () => reject(tx.error ?? new Error("transaction aborted"));
});

export class ReportStore {
  private dbp: Promise<IDBDatabase> | null = null;
  constructor(private factory: IDBFactory = globalThis.indexedDB, private dbName = DB_NAME) {}

  private db(): Promise<IDBDatabase> {
    if (!this.dbp) {
      this.dbp = new Promise((resolve, reject) => {
        const open = this.factory.open(this.dbName, 1);
        open.onupgradeneeded = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id", autoIncrement: true }).createIndex("updatedAt", "updatedAt");
        };
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
    }
    return this.dbp;
  }

  /** 최근 순 */
  async list(): Promise<ReportRecord[]> {
    const db = await this.db();
    const all = await req(db.transaction(STORE, "readonly").objectStore(STORE).getAll() as IDBRequest<ReportRecord[]>);
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** 저장 (id가 있으면 덮어씀). 저장된 id를 돌려줌 */
  async save(r: ReportRecord): Promise<number> {
    const db = await this.db();
    const tx = db.transaction(STORE, "readwrite");
    const id = await req(tx.objectStore(STORE).put(r) as IDBRequest<IDBValidKey>);
    await done(tx);
    const all = await this.list();
    if (all.length > MAX) {
      const t2 = db.transaction(STORE, "readwrite");
      all.slice(MAX).forEach((x) => t2.objectStore(STORE).delete(x.id!));
      await done(t2);
    }
    return Number(id);
  }

  async remove(id: number): Promise<void> {
    const db = await this.db();
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    await done(tx);
  }
}
