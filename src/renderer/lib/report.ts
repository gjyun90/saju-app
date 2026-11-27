// 사주 리포트: 항목 정의, AI에 보낼 데이터, 프롬프트, 응답 검사 (React와 무관한 순수 함수)
import {
  ELEMENT_HANJA, STEMS, TEN_GOD_GROUP_HANGUL, TWELVE_STAGE_HANGUL,
  describeRelation, findRelations, ganzhiHanja, ganzhiHangul, seunFor,
  type LayeredChart, type Relation,
} from "../../engine";
import type { HistoryInput } from "./history";
import { elementCounts, personMeta } from "./multiView";
import {
  ageInYear, daeunIndexOfYear, daeunItems, natalView, pillarView, tenGodGroups, wolunItems,
  type AgeMode, type Analysis, type PillarView,
} from "./viewModel";

// ---------------- 항목 ----------------
export type ItemId =
  | "nature" | "personality" | "career" | "study" | "wealth" | "health"
  | "daeun" | "year" | "months" | "advice";

export interface ItemDef {
  id: ItemId;
  title: string;
  desc: string;
  basic: boolean;          // '기본' 프리셋에 포함
  guide: string;           // AI에게 주는 요청
  shape: "text" | "months";
}

/** 개인 리포트 항목 (표지·요약과 명식표는 항상 포함) */
export const PERSON_ITEMS: ItemDef[] = [
  { id: "nature", title: "타고난 기질", desc: "일간과 월령, 오행 균형, 신강·신약", basic: true, shape: "text",
    guide: "일간과 월지(월령)를 중심으로 타고난 기질을 해석하세요. 오행 개수와 십성 분포를 근거로 신강·신약 경향과 필요한 오행(용신 방향)을 쉬운 말로 설명하세요." },
  { id: "personality", title: "성격·대인관계", desc: "강점, 약점, 소통 방식", basic: true, shape: "text",
    guide: "십성 분포와 원국 안의 합·충을 근거로 성격의 강점과 약점, 사람을 대하는 방식, 소통할 때 도움이 되는 점을 설명하세요." },
  { id: "career", title: "적성·직업", desc: "맞는 일의 방식, 분야", basic: false, shape: "text",
    guide: "식상·재성·관성·인성의 상태를 근거로 잘 맞는 일의 방식과 분야, 조직 안에서의 역할을 설명하세요. 특정 회사나 직업을 단정하지 말고 방향을 제시하세요." },
  { id: "study", title: "학업", desc: "공부 방식, 집중이 잘 되는 조건", basic: false, shape: "text",
    guide: "인성(배움·이해)과 식상(표현·응용)의 상태, 현재 대운과 기준 연도의 흐름을 근거로 맞는 공부 방식, 집중이 잘 되는 환경과 시간, 시험·자격 준비에 도움이 되는 점을 설명하세요." },
  { id: "wealth", title: "재물", desc: "재성의 상태와 돈을 다루는 경향", basic: false, shape: "text",
    guide: "재성과 비겁의 관계를 근거로 돈을 벌고 쓰고 모으는 경향을 설명하세요. 투자 종목이나 금액 같은 재무 조언은 하지 마세요." },
  { id: "health", title: "건강", desc: "오행 과다·부족에 따른 생활 주의점", basic: false, shape: "text",
    guide: "오행의 과다·부족을 근거로 생활 습관에서 신경 쓰면 좋은 점(수면, 식사, 운동, 휴식)을 설명하세요. 질병을 단정하거나 진단·치료를 말하지 마세요." },
  { id: "daeun", title: "대운 흐름", desc: "현재 대운과 다음 대운", basic: true, shape: "text",
    guide: "대운 목록에서 현재 대운(current: true)과 다음 대운을 중심으로, 지나온 대운은 짧게 언급하며 인생 구간별 흐름을 설명하세요. 나이와 연도는 데이터에 있는 값만 쓰세요." },
  { id: "year", title: "연간 운세", desc: "기준 연도 세운과 원국·대운의 관계", basic: true, shape: "text",
    guide: "기준 연도의 세운이 원국·현재 대운과 맺는 관계(year.relations)를 근거로 그해의 흐름을 일·관계·재물·건강 순서로 짚어 주세요." },
  { id: "months", title: "월별 운세", desc: "기준 연도 12개월", basic: false, shape: "months",
    guide: "기준 연도의 월운 12개를 순서대로 한두 문장씩 풀어 주세요. 각 달의 월은 데이터의 month 값을 그대로 쓰세요." },
  { id: "advice", title: "조언", desc: "올해 실천할 일 3가지, 도움이 되는 오행", basic: false, shape: "text",
    guide: "기준 연도에 실천하면 좋은 일 3가지를 구체적으로 제안하고, 도움이 되는 오행과 그에 맞는 색·방향·습관을 알려 주세요." },
];

export const itemDef = (id: ItemId) => PERSON_ITEMS.find((d) => d.id === id)!;

export type PresetId = "basic" | "year" | "all";
export const PRESETS: { id: PresetId; label: string; items: ItemId[] }[] = [
  { id: "basic", label: "기본", items: PERSON_ITEMS.filter((d) => d.basic).map((d) => d.id) },
  { id: "year", label: "올해 운세", items: ["year", "months", "advice"] },
  { id: "all", label: "전체", items: PERSON_ITEMS.map((d) => d.id) },
];

// ---------------- 옵션 ----------------
export type ReportLength = "brief" | "detailed";
export type ReportTone = "friendly" | "plain";

export interface ReportOptions {
  items: ItemId[];
  year: number;
  length: ReportLength;
  tone: ReportTone;
  sendRealName: boolean;   // 기본 false: AI에는 'A'로
}

export const TONE_TEXT: Record<ReportTone, string> = {
  friendly: "명리 용어를 포함하되 친절하고 쉬운 말투. 용어는 처음 나올 때 괄호로 쉬운 풀이를 붙임",
  plain: "명리 용어를 거의 쓰지 않는 쉬운 일상어 말투",
};

/** 항목을 화면 순서(정의 순서)로 정렬하고 중복 제거 */
export const normalizeItems = (ids: ItemId[]): ItemId[] => PERSON_ITEMS.map((d) => d.id).filter((id) => ids.includes(id));

// ---------------- AI에 보낼 데이터 ----------------
const EL_KO = ["목", "화", "토", "금", "수"];

const pillarJson = (v: PillarView) => ({
  ganzhi: v.stem.hanja + v.branch.hanja,
  stem: `${v.stem.hanja}(${v.stem.hangul}, ${ELEMENT_HANJA[v.stem.element]})`,
  branch: `${v.branch.hanja}(${v.branch.hangul}, ${ELEMENT_HANJA[v.branch.element]})`,
  tenGods: `${v.stemLabel} / ${v.branchLabel}`,
});

const uniq = <T,>(xs: T[]) => [...new Set(xs)];
const describeAll = (rels: Relation[]) => uniq(rels.map(describeRelation));

export interface PersonData {
  name: string;
  gender: "남" | "여";
  birth: string;
  natal: {
    pillars: (ReturnType<typeof pillarJson> & { position: string; twelveStage?: string })[];
    hourUnknown: boolean;
    dayMaster: string;
    monthBranch: string;
    elements: Record<string, number>;
    tenGodGroups: Record<string, number>;
    relations: string[];
  };
  luck: {
    direction: string;
    daeunNumber: number;
    ageRule: string;
    daeun: { ages: string; fromYear: string; ganzhi: string; tenGods: string; current: boolean }[];
  };
  year: {
    year: number;
    ganzhi: string;
    tenGods: string;
    age: number;
    daeun: string | null;
    relations: string[];
  };
  months: { month: string; start: string; ganzhi: string; tenGods: string }[];
}

/** 엔진 계산 결과 → AI 입력 데이터 (사주를 다시 계산할 필요가 없도록 필요한 값을 모두 담음) */
export function personData(entry: HistoryInput, a: Analysis, opts: Pick<ReportOptions, "year" | "sendRealName">, now: number, mode: AgeMode, label = "A"): PersonData {
  const n = natalView(a.chart);
  const POS = { 시주: "HOUR", 일주: "DAY", 월주: "MONTH", 연주: "YEAR" } as const;
  const counts = elementCounts(a);
  const groups = tenGodGroups(a.chart);
  const dm = STEMS[a.chart.dayMaster];
  const solar = a.chart.birth.solarDate;
  const birthText = personMeta(entry).replace(/^[남여] · /, "") +
    (entry.calendar === "LUNAR" ? ` (양력 ${solar.y}.${String(solar.m).padStart(2, "0")}.${String(solar.d).padStart(2, "0")})` : "");

  const pillars = n.columns.filter((c) => !c.unknown).map((c) => {
    const p = a.chart.pillars.find((x) => x.ref.position === POS[c.label as keyof typeof POS])!;
    return { position: c.label, ...pillarJson(c), twelveStage: TWELVE_STAGE_HANGUL[p.twelveStage] };
  });

  const di = daeunIndexOfYear(a, opts.year, mode);
  const cycle = di >= 0 ? a.luck.daeun[di] : undefined;
  const seun = seunFor(a.chart, opts.year).pillar;
  const lc: LayeredChart = { natal: a.chart, daeun: cycle?.pillar, seun };
  const rels = findRelations(lc);
  const natalRels = rels.filter((r) => r.layers.every((l) => l === "NATAL"));
  const yearRels = rels.filter((r) => r.layers.includes("SEUN") || r.layers.includes("DAEUN"));

  return {
    name: opts.sendRealName ? entry.name : label,
    gender: entry.gender === "M" ? "남" : "여",
    birth: birthText,
    natal: {
      pillars,
      hourUnknown: n.columns[0].unknown,
      dayMaster: `${dm.hanja}(${dm.hangul}) ${ELEMENT_HANJA[dm.element]} · ${n.dayMaster.yinYang}`,
      monthBranch: n.columns[2].branch.hanja,
      elements: Object.fromEntries(counts.map((c, i) => [`${ELEMENT_HANJA[i]}(${EL_KO[i]})`, c])),
      tenGodGroups: Object.fromEntries(groups.map((g) => [TEN_GOD_GROUP_HANGUL[g.group], g.chars.length])),
      relations: describeAll(natalRels),
    },
    luck: {
      direction: a.luck.direction === "FORWARD" ? "순행" : "역행",
      daeunNumber: a.luck.daeunNumber,
      ageRule: mode === "KOREAN" ? "전통나이(태어난 해 1세)" : "만 나이",
      daeun: daeunItems(a, now, mode).map((d) => ({
        ages: d.top, fromYear: d.sub, ganzhi: d.pillar.stem.hanja + d.pillar.branch.hanja,
        tenGods: `${d.pillar.stemLabel} / ${d.pillar.branchLabel}`, current: d.current,
      })),
    },
    year: {
      year: opts.year,
      ganzhi: `${ganzhiHanja(seun.ganzhi)}(${ganzhiHangul(seun.ganzhi)})`,
      tenGods: `${pillarView(seun).stemLabel} / ${pillarView(seun).branchLabel}`,
      age: ageInYear(a, opts.year, mode),
      daeun: cycle ? `${ganzhiHanja(cycle.pillar.ganzhi)} 대운 (${cycle.startAge}–${cycle.startAge + 9}세)` : null,
      relations: describeAll(yearRels),
    },
    months: wolunItems(a, opts.year, 0).map((m) => ({
      month: m.top, start: m.sub, ganzhi: m.pillar.stem.hanja + m.pillar.branch.hanja,
      tenGods: `${m.pillar.stemLabel} / ${m.pillar.branchLabel}`,
    })),
  };
}

// ---------------- 프롬프트 ----------------
export const PROMPT_VERSION = "p1-2026-11-27";

export function systemPrompt(tone: ReportTone): string {
  return [
    "당신은 한국 명리학(사주) 해석가입니다. 사용자는 사주 앱이 계산한 데이터(JSON)를 줍니다.",
    "규칙:",
    "1. 기둥·십성·12운성·대운·세운·월운·합충 등은 주어진 데이터만 사용하세요. 생년월일로 사주를 다시 계산하거나 값을 바꾸지 마세요.",
    `2. 말투: ${TONE_TEXT[tone]}. 존댓말(~합니다/~해요)로 씁니다.`,
    "3. 단정적인 예언이나 불안을 키우는 표현(죽음, 사고, 이혼, 큰 병 등)은 쓰지 말고, 경향과 가능성, 대처 방법 중심으로 씁니다.",
    "4. 의료·법률·투자 판단을 내리지 않습니다. 건강은 생활 습관 수준으로만 말합니다.",
    "5. 사람은 데이터의 name 값으로만 부릅니다.",
    "6. 응답은 요청한 형식의 JSON 객체 하나만 출력합니다. 코드 블록, 머리말, 맺음말 없이.",
  ].join("\n");
}

export function dataPrompt(d: PersonData): string {
  return `[사주 데이터]\n${JSON.stringify(d)}`;
}

const LENGTH_TEXT: Record<ReportLength, string> = {
  brief: "paragraphs는 1개(3~4문장)",
  detailed: "paragraphs는 2~3개(각 3~5문장)",
};

export function itemPrompt(def: ItemDef, len: ReportLength): string {
  const shape = def.shape === "months"
    ? '{"summary": "한 해 흐름 한 문장", "months": [{"month": "2월", "text": "한두 문장"}, … 12개], "points": ["핵심 1", "핵심 2", "핵심 3"]}'
    : `{"summary": "한 문장 요약", "paragraphs": ["문단", …], "points": ["핵심 1", "핵심 2", "핵심 3"]} — ${LENGTH_TEXT[len]}`;
  return `[요청 항목] ${def.title}\n${def.guide}\n\n출력 JSON 형식: ${shape}`;
}

export const COVER_PROMPT =
  '[요청 항목] 표지 요약\n이 사람의 사주 전체와 기준 연도의 흐름을 한 줄로 요약하세요.\n\n출력 JSON 형식: {"headline": "40자 이내 한 줄 요약", "keywords": ["키워드", … 3~5개]}';

export const maxTokensFor = (def: ItemDef | "cover", len: ReportLength) =>
  def === "cover" ? 400 : def.shape === "months" ? 3000 : len === "brief" ? 1200 : 2600;

// ---------------- 응답 검사 ----------------
export interface TextSection { kind: "text"; summary: string; paragraphs: string[]; points: string[] }
export interface MonthsSection { kind: "months"; summary: string; months: { month: string; text: string }[]; points: string[] }
export interface CoverSection { kind: "cover"; headline: string; keywords: string[] }
export type Section = TextSection | MonthsSection | CoverSection;

/** 응답 문자열에서 JSON 객체를 꺼냄 (앞뒤 문장이나 ``` 코드 블록이 섞여도 허용) */
export function extractJson(text: string): unknown {
  const s = text.indexOf("{"), e = text.lastIndexOf("}");
  if (s < 0 || e <= s) throw new Error("응답에 JSON이 없습니다");
  return JSON.parse(text.slice(s, e + 1));
}

const str = (v: unknown, max = 4000): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const strList = (v: unknown, maxItems: number): string[] =>
  Array.isArray(v) ? v.map((x) => str(x, 2000)).filter((x): x is string => !!x).slice(0, maxItems) : [];

export function parseSection(text: string, shape: "text" | "months" | "cover"): Section {
  const o = extractJson(text) as Record<string, unknown>;
  if (!o || typeof o !== "object") throw new Error("JSON 객체가 아닙니다");
  if (shape === "cover") {
    const headline = str(o.headline, 120);
    if (!headline) throw new Error("headline이 없습니다");
    return { kind: "cover", headline, keywords: strList(o.keywords, 6) };
  }
  const summary = str(o.summary, 400);
  if (!summary) throw new Error("summary가 없습니다");
  const points = strList(o.points, 5);
  if (shape === "months") {
    const months = Array.isArray(o.months)
      ? o.months.map((m) => ({ month: str((m as Record<string, unknown>)?.month, 20), text: str((m as Record<string, unknown>)?.text, 600) }))
        .filter((m): m is { month: string; text: string } => !!m.month && !!m.text).slice(0, 12)
      : [];
    if (months.length < 6) throw new Error("months가 부족합니다");
    return { kind: "months", summary, months, points };
  }
  const paragraphs = strList(o.paragraphs, 6);
  if (!paragraphs.length) throw new Error("paragraphs가 없습니다");
  return { kind: "text", summary, paragraphs, points };
}

// ---------------- 비용 추정 ----------------
export interface ModelInfo { id: string; label: string; note: string; inUsd: number; outUsd: number }
/** 100만 토큰당 가격(USD), 2026-11 기준 Claude 가격 페이지 */
export const CLAUDE_MODELS: ModelInfo[] = [
  { id: "claude-haiku-5-5", label: "빠름 (Haiku 5.5)", note: "가장 저렴", inUsd: 0.1, outUsd: 0.5 },
  { id: "claude-sonnet-5-5", label: "균형 (Sonnet 5.5)", note: "추천", inUsd: 2, outUsd: 10 },
  { id: "claude-opus-5-5", label: "고품질 (Opus 5.5)", note: "가장 자세함", inUsd: 4, outUsd: 20 },
];
export const DEFAULT_MODEL = "claude-sonnet-5-5";
export const modelInfo = (id: string) => CLAUDE_MODELS.find((m) => m.id === id) ?? CLAUDE_MODELS[1];

/** 대략의 비용(USD): 호출당 입력 약 3,000토큰, 출력은 분량에 따라 */
export function estimateUsd(items: ItemId[], len: ReportLength, model: string): number {
  const m = modelInfo(model);
  const calls = items.length + 1; // + 표지 요약
  const out = items.reduce((s, id) => s + (itemDef(id).shape === "months" ? 1500 : len === "brief" ? 500 : 1200), 120);
  return (calls * 3000 * m.inUsd + out * m.outUsd) / 1e6;
}

export function reportFileName(entry: HistoryInput, year: number, now: number): string {
  const d = new Date(now + 9 * 3600_000);
  const stamp = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
  const name = entry.name.replace(/[\\/:*?"<>|\s]/g, "_").slice(0, 30) || "사주";
  return `사주리포트_${name}_${year}_${stamp}.pdf`;
}

export const DISCLAIMER = "이 리포트는 AI가 사주 데이터를 바탕으로 쓴 참고용 해석이며, 의료·법률·재무 판단의 근거가 아닙니다.";
export const DISCLAIMER_CALC = "이 리포트는 사주 계산 결과를 정리한 참고 자료이며, 의료·법률·재무 판단의 근거가 아닙니다.";
export const EL_NAME = EL_KO;
