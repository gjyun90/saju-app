// 두 사람(원국 두 개) 사이의 관계 요약 — 궁합 화면 상단 칩
import { BRANCHES, STEMS, TEN_GOD_HANGUL } from "./constants";
import { branchPairRelations, stemPairRelation, type BranchPairType } from "./relations";
import { tenGodOfStem } from "./tengod";
import type { NatalChart, Position } from "./types";

export type CompatTone = "hap" | "chung" | "hyung" | "neutral";

export interface CompatChip {
  /** 비교 자리: 일간, 일지, 띠, 연간 등 */
  label: string;
  /** 두 글자: "庚 · 庚", "寅 ↔ 申" */
  chars: string;
  /** 관계: "합", "충", "합·형·파", "상대가 비견" */
  text: string;
  tone: CompatTone;
}

const BRANCH_KO: Record<BranchPairType, string> = {
  YUKHAP: "합", CHUNG: "충", HYUNG: "형", BANHAP: "반합", PA: "파", HAE: "해", WONJIN: "원진",
};

const toneOf = (types: string[]): CompatTone =>
  types.includes("CHUNG") || types.includes("STEM_CHUNG") ? "chung"
    : types.includes("HYUNG") ? "hyung"
    : types.some((t) => t === "YUKHAP" || t === "BANHAP" || t === "STEM_HAP") ? "hap"
    : "neutral";

const pillar = (c: NatalChart, pos: Position) => c.pillars.find((p) => p.ref.position === pos);

const POS_STEM_KO: Record<Position, string> = { YEAR: "연간", MONTH: "월간", DAY: "일간", HOUR: "시간" };

/**
 * A(왼쪽)와 B(오른쪽) 원국 비교.
 * 1) 일간끼리 합·충, 없으면 A 기준으로 본 B 일간의 십성
 * 2) 일지끼리 지지 관계
 * 3) 연지(띠)끼리 지지 관계 — 관계가 있을 때만
 * 4) 한 사람의 연·월·시간과 상대 일간의 천간합 — 처음 찾은 하나만
 */
export function compatChips(a: NatalChart, b: NatalChart): CompatChip[] {
  const chips: CompatChip[] = [];
  const dA = a.dayMaster, dB = b.dayMaster;

  const sr = stemPairRelation(dA, dB);
  chips.push({
    label: "일간",
    chars: `${STEMS[dA].hanja} · ${STEMS[dB].hanja}`,
    text: sr === "STEM_HAP" ? "합" : sr === "STEM_CHUNG" ? "충" : `상대가 ${TEN_GOD_HANGUL[tenGodOfStem(dA, dB)]}`,
    tone: sr ? toneOf([sr]) : "neutral",
  });

  const branchChip = (label: string, x: number, y: number, always: boolean) => {
    const rel = branchPairRelations(x, y);
    if (!rel.length && !always) return;
    chips.push({
      label,
      chars: `${BRANCHES[x].hanja} ↔ ${BRANCHES[y].hanja}`,
      text: rel.length ? rel.map((t) => BRANCH_KO[t]).join("·") : "관계 없음",
      tone: toneOf(rel),
    });
  };
  branchChip("일지", pillar(a, "DAY")!.branch, pillar(b, "DAY")!.branch, true);
  branchChip("띠", pillar(a, "YEAR")!.branch, pillar(b, "YEAR")!.branch, false);

  const cross = (from: NatalChart, otherDm: number, mine: boolean): CompatChip | null => {
    for (const pos of ["HOUR", "MONTH", "YEAR"] as const) {
      const p = pillar(from, pos);
      if (p && stemPairRelation(p.stem, otherDm) === "STEM_HAP") {
        return {
          label: mine ? POS_STEM_KO[pos] : `상대 ${POS_STEM_KO[pos]}`,
          chars: `${STEMS[p.stem].hanja} ↔ ${STEMS[otherDm].hanja}`,
          text: mine ? "(상대 일간) 합" : "(일간) 합",
          tone: "hap",
        };
      }
    }
    return null;
  };
  const c = cross(a, dB, true) ?? cross(b, dA, false);
  if (c) chips.push(c);
  return chips;
}
