// 궁합(2인)·가족(4인) 화면용 순수 함수 — 기준 연도 맞춤과 개인별 선택
import { BRANCHES, STEMS } from "../../engine";
import type { HistoryInput } from "./history";
import {
  analyze, daeunIndexOfYear, daeunStartYear, formFromHistory, seunYearsOf, validateForm, wolunItems,
  type AgeMode, type Analysis,
} from "./viewModel";

export interface PersonSel { daeun: number; year: number; month: number }

export const YEAR_MIN = 1900;
export const YEAR_MAX = 2100;

/** year의 기본 월운 인덱스: 지금이 그 해 안이면 이번 달, 아니면 첫 달(입춘) */
export function defaultMonth(a: Analysis, year: number, now: number): number {
  return Math.max(0, wolunItems(a, year, now).findIndex((m) => m.current));
}

/** 기준 연도를 그대로 따를 때의 선택: 그 해가 속한 대운 / 그 해 / 기본 월 */
export function followSelection(a: Analysis, year: number, now: number, mode: AgeMode): PersonSel {
  let daeun = daeunIndexOfYear(a, year, mode);
  if (daeun < 0) daeun = year < daeunStartYear(a, 0, mode) ? 0 : a.luck.daeun.length - 1; // 첫 대운 전·마지막 대운 후
  return { daeun, year, month: defaultMonth(a, year, now) };
}

/** 대운을 직접 골랐을 때: 기준 연도가 그 대운 안이면 그 해, 아니면 대운 첫 해 */
export function pickDaeun(a: Analysis, daeun: number, globalYear: number, now: number, mode: AgeMode): PersonSel {
  const years = seunYearsOf(a, daeun, mode);
  const year = years.includes(globalYear) ? globalYear : years[0];
  return { daeun, year, month: defaultMonth(a, year, now) };
}

export function pickYear(a: Analysis, sel: PersonSel, year: number, now: number): PersonSel {
  return { daeun: sel.daeun, year, month: defaultMonth(a, year, now) };
}

/** 개인 선택이 기준 연도에서 벗어났는지 (되돌리기 버튼 표시용) */
export function isCustom(a: Analysis, sel: PersonSel | undefined, globalYear: number, now: number, mode: AgeMode): boolean {
  if (!sel) return false;
  return sel.year !== globalYear || sel.daeun !== followSelection(a, globalYear, now, mode).daeun;
}

/** 원국 글자의 오행 개수 [木, 火, 土, 金, 水] (지지는 본래 오행) */
export function elementCounts(a: Analysis): number[] {
  const n = [0, 0, 0, 0, 0];
  for (const p of a.chart.pillars) {
    n[STEMS[p.stem].element]++;
    n[BRANCHES[p.branch].element]++;
  }
  return n;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** "남 · 음력 1975.01.03 · 08:00" */
export function personMeta(h: HistoryInput): string {
  const cal = h.calendar === "LUNAR" ? (h.isLeapMonth ? "음력(윤)" : "음력") : "양력";
  return `${h.gender === "M" ? "남" : "여"} · ${cal} ${h.year}.${pad2(h.month)}.${pad2(h.day)} · ${h.time ?? "시간 모름"}`;
}

/** 저장된 사람 정보 → 분석. 잘못된 데이터면 null */
export function analyzeEntry(h: HistoryInput): Analysis | null {
  const v = validateForm(formFromHistory(h));
  if (!v.ok) return null;
  try { return analyze(v.history.name, v.birth); } catch { return null; }
}

/** 화면별 자리 구성 저장(브라우저 저장소). 사용할 수 없으면 빈 자리 */
export type SlotKind = "pair" | "family";
export const SLOT_COUNT: Record<SlotKind, number> = { pair: 2, family: 4 };
const slotKey = (k: SlotKind) => `saju.slots.${k}`;

const isEntry = (x: unknown): x is HistoryInput => {
  const h = x as HistoryInput;
  return !!h && typeof h.name === "string" && (h.gender === "M" || h.gender === "F") &&
    (h.calendar === "SOLAR" || h.calendar === "LUNAR") && typeof h.year === "number" &&
    typeof h.month === "number" && typeof h.day === "number" && (h.time === null || typeof h.time === "string");
};

export function loadSlots(k: SlotKind): (HistoryInput | null)[] {
  const out: (HistoryInput | null)[] = Array(SLOT_COUNT[k]).fill(null);
  try {
    const raw = JSON.parse(localStorage.getItem(slotKey(k)) ?? "[]");
    if (Array.isArray(raw)) raw.slice(0, out.length).forEach((x, i) => { if (isEntry(x)) out[i] = x; });
  } catch { /* 무시 */ }
  return out;
}

export function saveSlots(k: SlotKind, slots: (HistoryInput | null)[]): void {
  const plain = slots.map((h) => (h ? {
    name: h.name, gender: h.gender, calendar: h.calendar, isLeapMonth: h.isLeapMonth,
    year: h.year, month: h.month, day: h.day, time: h.time,
  } : null));
  try { localStorage.setItem(slotKey(k), JSON.stringify(plain)); } catch { /* 무시 */ }
}
