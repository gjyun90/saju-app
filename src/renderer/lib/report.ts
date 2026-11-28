// 사주 리포트: 항목 정의, AI에 보낼 데이터, 프롬프트, 응답 검사 (React와 무관한 순수 함수)
// 리포트 종류: 개인(1인) · 궁합(2인) · 가족(최대 4인)
import {
  BRANCHES, ELEMENT_HANJA, STEMS, TEN_GOD_GROUP_HANGUL, TWELVE_STAGE_HANGUL,
  branchPairRelations, compatChips, describeRelation, findRelations, ganzhiHanja, ganzhiHangul, seunFor, stemPairRelation,
  type LayeredChart, type Relation,
} from "../../engine";
import type { ModelInfo } from "./ai";
import type { HistoryInput } from "./history";
import { elementCounts, personMeta } from "./multiView";
import {
  ageInYear, daeunIndexOfYear, daeunItems, natalView, pillarView, tenGodGroups, wolunItems,
  type AgeMode, type Analysis, type PillarView,
} from "./viewModel";

export type ReportKind = "person" | "pair" | "family";
export const KIND_LABEL: Record<ReportKind, string> = { person: "개인", pair: "궁합", family: "가족" };

/** 리포트에 들어가는 사람 */
export interface Subject { entry: HistoryInput; analysis: Analysis; label: string } // label: A~D

// ---------------- 항목 ----------------
export type ItemId =
  | "nature" | "personality" | "career" | "study" | "wealth" | "health"
  | "daeun" | "year" | "months" | "relation" | "family" | "advice";

type Use = "basic" | "opt";

export interface ItemDef {
  id: ItemId;
  title: string;
  desc: string;
  kinds: Partial<Record<ReportKind, Use>>;
  calc: boolean;           // 앱 계산 표가 있어 AI 없이도 의미가 있는 항목
  guide: string;           // AI에게 주는 요청
  shape: "text" | "months";
}

export const ITEMS: ItemDef[] = [
  { id: "nature", title: "타고난 기질", desc: "일간과 월령, 오행 균형, 신강·신약", calc: false, shape: "text",
    kinds: { person: "basic", pair: "opt", family: "opt" },
    guide: "일간과 월지(월령)를 중심으로 타고난 기질을 해석하세요. natal.strength(득령·통근·돕는/빼는 글자 수)를 근거로 신강·신약 경향을, 오행 개수로 넘치거나 부족한 기운과 보완 방향(용신 방향)을 설명하세요." },
  { id: "personality", title: "성격·대인관계", desc: "강점, 약점, 소통 방식", calc: false, shape: "text",
    kinds: { person: "basic", pair: "opt", family: "opt" },
    guide: "십성 분포와 원국 안의 합·충을 근거로 성격의 강점과 약점, 사람을 대하는 방식, 소통할 때 도움이 되는 점을 설명하세요." },
  { id: "career", title: "적성·직업", desc: "맞는 일의 방식, 분야", calc: false, shape: "text",
    kinds: { person: "opt", family: "opt" },
    guide: "식상·재성·관성·인성의 상태를 근거로 잘 맞는 일의 방식과 분야, 조직 안에서의 역할을 설명하세요. 특정 회사나 직업을 단정하지 말고 방향을 제시하세요." },
  { id: "study", title: "학업", desc: "공부 방식, 집중이 잘 되는 조건", calc: false, shape: "text",
    kinds: { person: "opt", family: "opt" },
    guide: "인성(배움·이해)과 식상(표현·응용)의 상태, 현재 대운과 기준 연도의 흐름을 근거로 맞는 공부 방식, 집중이 잘 되는 환경과 시간, 시험·자격 준비에 도움이 되는 점을 설명하세요." },
  { id: "wealth", title: "재물", desc: "재성의 상태와 돈을 다루는 경향", calc: false, shape: "text",
    kinds: { person: "opt" },
    guide: "재성과 비겁의 관계를 근거로 돈을 벌고 쓰고 모으는 경향을 설명하세요. 투자 종목이나 금액 같은 재무 조언은 하지 마세요." },
  { id: "health", title: "건강", desc: "오행 과다·부족에 따른 생활 주의점", calc: false, shape: "text",
    kinds: { person: "opt" },
    guide: "오행의 과다·부족을 근거로 생활 습관에서 신경 쓰면 좋은 점(수면, 식사, 운동, 휴식)을 설명하세요. 질병을 단정하거나 진단·치료를 말하지 마세요." },
  { id: "daeun", title: "대운 흐름", desc: "현재 대운과 다음 대운", calc: true, shape: "text",
    kinds: { person: "basic", pair: "opt", family: "opt" },
    guide: "대운 목록에서 현재 대운(current: true)과 다음 대운을 중심으로, 지나온 대운은 짧게 언급하며 인생 구간별 흐름을 설명하세요. 나이와 연도는 데이터에 있는 값만 쓰세요." },
  { id: "year", title: "연간 운세", desc: "기준 연도 세운과 원국·대운의 관계", calc: true, shape: "text",
    kinds: { person: "basic", pair: "basic", family: "basic" },
    guide: "기준 연도의 세운이 원국·현재 대운과 맺는 관계(year.relations)를 근거로 그해의 흐름을 일·관계·재물·건강 순서로 짚어 주세요." },
  { id: "months", title: "월별 운세", desc: "기준 연도 12개월", calc: true, shape: "months",
    kinds: { person: "opt", pair: "opt" },
    guide: "기준 연도의 월운 12개를 순서대로 한두 문장씩 풀어 주세요. 각 달의 월은 데이터의 month 값을 그대로 쓰세요." },
  { id: "relation", title: "두 사람 관계", desc: "궁합 칩 해석, 보완하는 점과 부딪히는 점", calc: true, shape: "text",
    kinds: { pair: "basic" },
    guide: "relations.chips(일간·일지·띠·교차 합)와 relations.cross(두 원국 사이의 합충형파해)를 근거로 두 사람이 서로 보완하는 점, 부딪히기 쉬운 점, 관계를 좋게 하는 구체적인 방법을 설명하세요. 관계를 좋다/나쁘다로 판정하지 마세요." },
  { id: "family", title: "가족 관계", desc: "구성원 쌍별 관계와 가족 전체의 오행 균형", calc: true, shape: "text",
    kinds: { family: "basic" },
    guide: "relations.pairs(구성원 쌍별 관계)와 relations.elementsTotal(가족 전체 오행 합계)를 근거로 가족 전체의 기운 균형, 서로 힘이 되어 주는 관계, 마음을 더 써야 할 관계, 가족이 함께 하면 좋은 활동을 설명하세요. 누구의 탓으로 돌리는 표현은 쓰지 마세요." },
  { id: "advice", title: "조언", desc: "올해 실천할 일 3가지, 도움이 되는 오행", calc: false, shape: "text",
    kinds: { person: "opt", pair: "opt", family: "opt" },
    guide: "기준 연도에 실천하면 좋은 일 3가지를 구체적으로 제안하고, 도움이 되는 오행과 그에 맞는 색·방향·습관을 알려 주세요." },
];

export const itemDef = (id: ItemId) => ITEMS.find((d) => d.id === id)!;
export const itemsFor = (kind: ReportKind) => ITEMS.filter((d) => d.kinds[kind]);
/** 1단계 이름 유지 (개인 항목) */
export const PERSON_ITEMS = itemsFor("person");

export type PresetId = "basic" | "year" | "all";
export function presetsFor(kind: ReportKind): { id: PresetId; label: string; items: ItemId[] }[] {
  const all = itemsFor(kind).map((d) => d.id);
  return [
    { id: "basic", label: "기본", items: itemsFor(kind).filter((d) => d.kinds[kind] === "basic").map((d) => d.id) },
    { id: "year", label: "올해 운세", items: all.filter((id) => id === "year" || id === "months" || id === "advice") },
    { id: "all", label: "전체", items: all },
  ];
}
export const PRESETS = presetsFor("person");

// ---------------- 옵션 ----------------
export type ReportLength = "brief" | "detailed";
export type ReportTone = "friendly" | "plain";

export interface ReportOptions {
  items: ItemId[];
  year: number;
  length: ReportLength;
  tone: ReportTone;
  sendRealName: boolean;   // 기본 false: AI에는 A·B·C·D로
}

export const TONE_TEXT: Record<ReportTone, string> = {
  friendly: "명리 용어를 포함하되 친절하고 쉬운 말투. 용어는 처음 나올 때 괄호로 쉬운 풀이를 붙임 (예: 편재(활동적인 재물·현실 감각))",
  plain: "명리 용어를 거의 쓰지 않는 쉬운 일상어 말투. 꼭 필요한 용어만 괄호로 풀이",
};

/** 그 종류에서 쓸 수 있는 항목만, 정의 순서로, 중복 없이 */
export const normalizeItems = (ids: ItemId[], kind: ReportKind = "person"): ItemId[] =>
  itemsFor(kind).map((d) => d.id).filter((id) => ids.includes(id));

// ---------------- AI에 보낼 데이터 ----------------
const EL_KO = ["목", "화", "토", "금", "수"];
const elName = (e: number) => `${ELEMENT_HANJA[e]}(${EL_KO[e]})`;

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
    pillars: (ReturnType<typeof pillarJson> & { position: string; hidden: string; twelveStage: string })[];
    hourUnknown: boolean;
    dayMaster: string;
    monthBranch: string;
    elements: Record<string, number>;
    tenGodGroups: Record<string, number>;
    strength: { deukryeong: boolean; roots: string[]; helpers: number; drainers: number; note: string };
    relations: string[];
  };
  luck: {
    direction: string;
    daeunNumber: number;
    ageRule: string;
    daeun: { ages: string; fromYear: string; ganzhi: string; tenGods: string; current: boolean }[];
  };
  year: { year: number; ganzhi: string; tenGods: string; age: number; daeun: string | null; relations: string[] };
  months: { month: string; start: string; ganzhi: string; tenGods: string }[];
}

const POS = { 시주: "HOUR", 일주: "DAY", 월주: "MONTH", 연주: "YEAR" } as const;

/** 엔진 계산 결과 → 한 사람의 AI 입력 데이터 (사주를 다시 계산할 필요가 없도록 필요한 값을 모두 담음) */
export function personData(entry: HistoryInput, a: Analysis, opts: Pick<ReportOptions, "year" | "sendRealName">, now: number, mode: AgeMode, label = "A"): PersonData {
  const n = natalView(a.chart);
  const counts = elementCounts(a);
  const groups = tenGodGroups(a.chart);
  const dm = STEMS[a.chart.dayMaster];
  const solar = a.chart.birth.solarDate;
  const birthText = personMeta(entry).replace(/^[남여] · /, "") +
    (entry.calendar === "LUNAR" ? ` (양력 ${solar.y}.${String(solar.m).padStart(2, "0")}.${String(solar.d).padStart(2, "0")})` : "");

  const pillars = n.columns.filter((c) => !c.unknown).map((c) => {
    const p = a.chart.pillars.find((x) => x.ref.position === POS[c.label as keyof typeof POS])!;
    return { position: c.label, ...pillarJson(c), hidden: p.hidden.map((h) => STEMS[h.stem].hanja).join(""), twelveStage: TWELVE_STAGE_HANGUL[p.twelveStage] };
  });

  // 신강·신약 판단 재료 (판정은 AI가 '경향'으로)
  const monthP = a.chart.pillars.find((p) => p.ref.position === "MONTH")!;
  const monthEl = BRANCHES[monthP.branch].element;
  const deukryeong = monthEl === dm.element || (monthEl + 1) % 5 === dm.element;
  const roots = n.columns.filter((c) => !c.unknown).filter((c) => {
    const p = a.chart.pillars.find((x) => x.ref.position === POS[c.label as keyof typeof POS])!;
    return p.hidden.some((h) => STEMS[h.stem].element === dm.element);
  }).map((c) => `${c.label.replace("주", "지")} ${c.branch.hanja}`);
  const g = groups.map((x) => x.chars.length);
  const helpers = g[0] + g[4], drainers = g[1] + g[2] + g[3];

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
      monthBranch: `${BRANCHES[monthP.branch].hanja}(${BRANCHES[monthP.branch].hangul}, ${ELEMENT_HANJA[monthEl]})`,
      elements: Object.fromEntries(counts.map((c, i) => [elName(i), c])),
      tenGodGroups: Object.fromEntries(groups.map((x) => [TEN_GOD_GROUP_HANGUL[x.group], x.chars.length])),
      strength: {
        deukryeong, roots, helpers, drainers,
        note: "deukryeong=월지가 일간과 같은 오행이거나 일간을 생함, roots=일간과 같은 오행을 지장간에 가진 지지(통근), helpers=비겁+인성 글자 수, drainers=식상+재성+관성 글자 수(일간 제외)",
      },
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

// ---- 두 원국 사이 관계 ----
const POS_KO = { YEAR: "연", MONTH: "월", DAY: "일", HOUR: "시" } as const;
const STEM_KO = { STEM_HAP: "합", STEM_CHUNG: "충" } as const;
const BRANCH_KO = { YUKHAP: "합", CHUNG: "충", HYUNG: "형", BANHAP: "반합", PA: "파", HAE: "해", WONJIN: "원진" } as const;

/** 두 사람 원국의 모든 기둥 조합에서 천간 합·충, 지지 관계 (궁합 칩보다 자세한 근거) */
export function crossRelations(a: Subject, b: Subject, nameA: string, nameB: string): string[] {
  const out: string[] = [];
  for (const p of a.analysis.chart.pillars) {
    for (const q of b.analysis.chart.pillars) {
      const where = (n: string, pos: keyof typeof POS_KO) => `${n} ${POS_KO[pos]}`;
      const sr = stemPairRelation(p.stem, q.stem);
      if (sr) out.push(`${where(nameA, p.ref.position!)}간 ${STEMS[p.stem].hanja} ↔ ${where(nameB, q.ref.position!)}간 ${STEMS[q.stem].hanja}: ${STEM_KO[sr]}`);
      const br = branchPairRelations(p.branch, q.branch);
      if (br.length) out.push(`${where(nameA, p.ref.position!)}지 ${BRANCHES[p.branch].hanja} ↔ ${where(nameB, q.ref.position!)}지 ${BRANCHES[q.branch].hanja}: ${br.map((t) => BRANCH_KO[t]).join("·")}`);
    }
  }
  return out;
}

export const chipText = (c: { label: string; chars: string; text: string }) => `${c.label} ${c.chars} ${c.text}`;

export interface ReportData {
  kind: ReportKind;
  year: number;
  people: PersonData[];
  relations?:
    | { chips: string[]; cross: string[] }
    | { pairs: { pair: string; chips: string[] }[]; elementsTotal: Record<string, number>; missing: string[] };
}

const nameOf = (s: Subject, real: boolean) => (real ? s.entry.name : s.label);

export function reportData(kind: ReportKind, subjects: Subject[], opts: Pick<ReportOptions, "year" | "sendRealName">, now: number, mode: AgeMode): ReportData {
  const people = subjects.map((s) => personData(s.entry, s.analysis, opts, now, mode, s.label));
  const out: ReportData = { kind, year: opts.year, people };
  if (kind === "pair" && subjects.length >= 2) {
    const [a, b] = subjects;
    out.relations = {
      chips: compatChips(a.analysis.chart, b.analysis.chart).map(chipText),
      cross: crossRelations(a, b, nameOf(a, opts.sendRealName), nameOf(b, opts.sendRealName)),
    };
  }
  if (kind === "family") {
    const pairs: { pair: string; chips: string[] }[] = [];
    for (let i = 0; i < subjects.length; i++) for (let j = i + 1; j < subjects.length; j++) {
      pairs.push({
        pair: `${nameOf(subjects[i], opts.sendRealName)}–${nameOf(subjects[j], opts.sendRealName)}`,
        chips: compatChips(subjects[i].analysis.chart, subjects[j].analysis.chart).map(chipText),
      });
    }
    const total = [0, 0, 0, 0, 0];
    subjects.forEach((s) => elementCounts(s.analysis).forEach((n, e) => { total[e] += n; }));
    out.relations = {
      pairs,
      elementsTotal: Object.fromEntries(total.map((n, e) => [elName(e), n])),
      missing: total.map((n, e) => (n === 0 ? elName(e) : "")).filter(Boolean),
    };
  }
  return out;
}

// ---------------- 프롬프트 ----------------
// p3: 형식 규칙을 항목별 요청 끝으로 옮김(표지와 본문 형식이 섞이지 않게), JSON 깨짐 방지 규칙, 스키마 강제
export const PROMPT_VERSION = "p3-2026-11-28";

export function systemPrompt(tone: ReportTone): string {
  return [
    "당신은 한국 명리학(사주) 해석가입니다. 입력은 사주 앱이 계산한 데이터(JSON)이고, 당신은 해석만 합니다.",
    "",
    "[데이터 사용]",
    "1. 기둥·지장간·십성·12운성·대운·세운·월운·합충과 나이·연도는 데이터에 있는 값만 씁니다. 생년월일로 사주를 다시 계산하거나 값을 고치지 않습니다.",
    "2. 신강·신약은 natal.strength(득령, 통근, 돕는 글자 수와 빼는 글자 수)를 근거로 '경향'으로만 말합니다.",
    "3. 지지 십성에 '관성'·'재성' 같은 그룹 이름이 있으면 앱의 표 규칙이므로 그대로 따릅니다.",
    "",
    "[쓰는 방식]",
    `4. 말투: ${TONE_TEXT[tone]}. 존댓말(~해요/~합니다)로 씁니다.`,
    "5. 문단마다 근거를 먼저 짧게 밝힙니다 (예: '월지 寅木이 편재라서 …'). 근거 없는 일반론은 쓰지 않습니다.",
    "6. 강점 → 주의할 점 → 활용 방법의 순서로 균형 있게 씁니다.",
    "7. 요청한 항목의 주제만 씁니다. '이 리포트의 다른 항목'에 있는 주제는 다루지 않거나 한 문장 이내로만 언급합니다.",
    "8. 사람은 데이터의 name 값으로만 부릅니다.",
    "",
    "[안전]",
    "9. 단정적인 예언이나 불안을 키우는 표현(죽음, 사고, 이혼, 큰 병 등)은 쓰지 않고, 경향과 가능성, 대처 방법 중심으로 씁니다.",
    "10. 의료·법률·투자 판단을 내리지 않습니다. 건강은 생활 습관 수준으로만 말합니다.",
    "",
    "[출력]",
    "11. 매 요청 끝의 [출력 형식]에 적힌 키만 가진 JSON 객체 하나로 답합니다. 코드 블록(```), 머리말, 맺음말, 설명을 붙이지 않습니다.",
    "12. 문자열 안에서는 큰따옴표(\") 대신 작은따옴표(')나 「」를 쓰고, 줄바꿈을 넣지 않습니다.",
  ].join("\n");
}

export function dataPrompt(d: ReportData | PersonData): string {
  return `[사주 데이터]\n${JSON.stringify(d)}`;
}

function lengthText(len: ReportLength, people: number): string {
  if (people <= 1) return len === "brief" ? "1개(3~4문장)" : "2~3개(각 3~5문장)";
  return len === "brief"
    ? `사람마다 1개(2~3문장)와 마지막 비교 1개, 모두 ${people + 1}개`
    : `사람마다 1~2개(각 3~4문장)와 마지막 비교·어울림 1개`;
}

const MULTI_NOTE = "사람이 여럿입니다. 문단마다 한 사람씩 name으로 시작해 설명하고(예: 'A는 …'), 마지막 문단에서 서로 비교되거나 어울리는 점을 짚어 주세요.";

// ---- 응답 스키마 (회사별 형식 강제 기능에 그대로 전달) ----
const S = (description: string) => ({ type: "string", description });
const obj = (properties: Record<string, unknown>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });

export const SCHEMAS = {
  cover: obj({
    headline: S("이 리포트 전체를 40자 이내 한 문장으로 요약"),
    keywords: { type: "array", items: S("2~8자 키워드"), description: "키워드 3~5개" },
  }),
  text: obj({
    summary: S("이 항목의 60자 이내 한 문장 요약"),
    paragraphs: { type: "array", items: S("문단 하나"), description: "본문 문단들" },
    points: { type: "array", items: S("25자 이내 핵심 구절"), description: "핵심 3개" },
  }),
  months: obj({
    summary: S("한 해 흐름 60자 이내 한 문장"),
    months: { type: "array", items: obj({ month: S("데이터의 month 값 그대로 (예: 2월)"), text: S("그달의 흐름 한두 문장") }), description: "데이터 순서대로 12개" },
    points: { type: "array", items: S("25자 이내 핵심 구절"), description: "핵심 3개" },
  }),
} as const;
export type Shape = keyof typeof SCHEMAS;

const FORMAT_RULE = "키 이름과 개수를 정확히 지키고, 다른 키를 더하지 마세요.";

export function itemPrompt(def: ItemDef, len: ReportLength, people = 1, others: ItemId[] = []): string {
  const multi = people > 1 && def.id !== "relation" && def.id !== "family";
  const guide = def.shape === "months" && people > 1
    ? `${def.guide} 각 달의 text에는 사람마다 한 문장씩, name으로 시작해 함께 적으세요.`
    : multi ? `${def.guide}\n${MULTI_NOTE}` : def.guide;
  const format = def.shape === "months"
    ? [
      "{\"summary\": \"한 해 흐름 한 문장\", \"months\": [{\"month\": \"2월\", \"text\": \"한두 문장\"}, …], \"points\": [\"핵심1\", \"핵심2\", \"핵심3\"]}",
      "- months: 데이터의 months 순서대로 12개, month 값은 데이터 그대로",
    ]
    : [
      "{\"summary\": \"한 문장\", \"paragraphs\": [\"문단\", …], \"points\": [\"핵심1\", \"핵심2\", \"핵심3\"]}",
      `- paragraphs: ${lengthText(len, def.id === "relation" || def.id === "family" ? 1 : people)}`,
    ];
  const rest = others.filter((id) => id !== def.id).map((id) => itemDef(id).title);
  return [
    `[요청 항목] ${def.title}`,
    guide,
    rest.length ? `\n[이 리포트의 다른 항목] ${rest.join(", ")} — 이 주제들은 다른 항목에서 다루므로 겹치지 않게 하세요.` : "",
    "\n[출력 형식] 아래 JSON 객체 하나만",
    format[0],
    "- summary: 60자 이내 한 문장",
    format[1],
    "- points: 25자 이내 짧은 구절 3개",
    `- ${FORMAT_RULE}`,
  ].filter(Boolean).join("\n");
}

export function coverPrompt(kind: ReportKind): string {
  const what = kind === "person" ? "이 사람의 사주 전체와 기준 연도의 흐름" : kind === "pair" ? "두 사람의 관계와 기준 연도의 흐름" : "이 가족의 기운 균형과 기준 연도의 흐름";
  return [
    "[요청 항목] 표지 요약",
    `${what}을 표지에 올릴 한 줄로 요약하세요. 본문은 쓰지 않습니다.`,
    "",
    "[출력 형식] 아래 JSON 객체 하나만",
    "{\"headline\": \"한 줄 요약\", \"keywords\": [\"키워드1\", \"키워드2\", \"키워드3\"]}",
    "- headline: 40자 이내 한 문장",
    "- keywords: 2~8자 키워드 3~5개",
    "- 이 요청에는 summary, paragraphs, points 키를 쓰지 않습니다. 키는 headline과 keywords 두 개뿐입니다.",
  ].join("\n");
}
export const COVER_PROMPT = coverPrompt("person");

/** 보이는 답의 상한(토큰). 한국어는 토큰이 많이 들어 넉넉히 잡고, 잘리면 늘려서 다시 요청 */
export const maxTokensFor = (def: ItemDef | "cover", len: ReportLength, people = 1) => {
  if (def === "cover") return 1024;
  const base = def.shape === "months" ? 4500 : len === "brief" ? 1800 : 3600;
  return Math.round(base * (1 + 0.7 * (Math.max(1, people) - 1)));
};

// ---------------- 응답 검사 ----------------
export interface TextSection { kind: "text"; summary: string; paragraphs: string[]; points: string[] }
export interface MonthsSection { kind: "months"; summary: string; months: { month: string; text: string }[]; points: string[] }
export interface CoverSection { kind: "cover"; headline: string; keywords: string[] }
export type Section = TextSection | MonthsSection | CoverSection;

/** 문자열 값 안의 날 줄바꿈·탭을 이스케이프 (JSON.parse가 거부하는 흔한 실수) */
function escapeControlsInStrings(t: string): string {
  let out = "", inStr = false, esc = false;
  for (const ch of t) {
    if (inStr) {
      if (esc) { esc = false; out += ch; continue; }
      if (ch === "\\") { esc = true; out += ch; continue; }
      if (ch === "\"") { inStr = false; out += ch; continue; }
      if (ch === "\n") { out += "\\n"; continue; }
      if (ch === "\r") continue;
      if (ch === "\t") { out += " "; continue; }
      out += ch;
    } else {
      if (ch === "\"") inStr = true;
      out += ch;
    }
  }
  return out;
}

/** 처음 나오는 '{'부터 짝이 맞는 '}'까지 (문자열 안의 괄호는 무시) */
function balancedObject(t: string): string | null {
  const s = t.indexOf("{");
  if (s < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = s; i < t.length; i++) {
    const ch = t[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === "\"") inStr = false;
    } else if (ch === "\"") inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return t.slice(s, i + 1);
  }
  return null;
}

/** 응답 문자열에서 JSON 객체를 꺼냄: 코드 블록·앞뒤 설명·날 줄바꿈·끝 쉼표를 너그럽게 처리 */
export function extractJson(text: string): unknown {
  const t = text.replace(/^\uFEFF/, "").replace(/```(?:json)?/gi, "").trim();
  const candidates = [t, balancedObject(t), (() => { const s = t.indexOf("{"), e = t.lastIndexOf("}"); return s >= 0 && e > s ? t.slice(s, e + 1) : null; })()]
    .filter((x): x is string => !!x);
  let firstErr: unknown = null;
  for (const c of candidates) {
    for (const v of [c, escapeControlsInStrings(c).replace(/,\s*([}\]])/g, "$1")]) {
      try {
        const o = JSON.parse(v);
        if (o && typeof o === "object" && !Array.isArray(o)) return o;
      } catch (e) { firstErr ??= e; }
    }
  }
  if (!candidates.length) throw new Error("응답에 JSON이 없습니다");
  throw new Error(`JSON을 읽을 수 없습니다 (${(firstErr as Error)?.message ?? "형식 오류"})`);
}

const str = (v: unknown, max = 4000): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const strList = (v: unknown, maxItems: number): string[] => {
  if (typeof v === "string") v = v.split(/\n+/);
  return Array.isArray(v)
    ? v.map((x) => str(typeof x === "object" && x ? (x as Record<string, unknown>).text ?? Object.values(x as object)[0] : x, 2000))
      .filter((x): x is string => !!x).map((x) => x.replace(/^[-•·*]\s*/, "")).slice(0, maxItems)
    : [];
};
/** 같은 뜻의 다른 키 이름도 받아 줌 (모델이 키 이름을 살짝 바꾸는 경우) */
const pick = (o: Record<string, unknown>, keys: string[]) => { for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k]; return undefined; };
const firstSentence = (p: string) => (p.match(/^.+?[.!?。요다](?=\s|$)/)?.[0] ?? p).slice(0, 120);

export function parseSection(text: string, shape: Shape): Section {
  let o = extractJson(text) as Record<string, unknown>;
  // {"result": {...}} 처럼 한 겹 감싼 경우
  const keys = Object.keys(o);
  if (keys.length === 1 && o[keys[0]] && typeof o[keys[0]] === "object" && !Array.isArray(o[keys[0]])) o = o[keys[0]] as Record<string, unknown>;

  if (shape === "cover") {
    const headline = str(pick(o, ["headline", "title", "summary", "요약", "한줄요약"]), 120);
    if (!headline) throw new Error("headline이 없습니다");
    return { kind: "cover", headline, keywords: strList(pick(o, ["keywords", "tags", "keyword", "points", "키워드"]), 6) };
  }
  const points = strList(pick(o, ["points", "keyPoints", "key_points", "핵심"]), 5);
  if (shape === "months") {
    let raw = pick(o, ["months", "monthly", "월별"]);
    if (raw && typeof raw === "object" && !Array.isArray(raw)) raw = Object.entries(raw).map(([month, t]) => ({ month, text: t }));
    const months = Array.isArray(raw)
      ? raw.map((m) => {
        const r = (m ?? {}) as Record<string, unknown>;
        return { month: str(pick(r, ["month", "name", "월"]), 20), text: str(pick(r, ["text", "content", "description", "내용"]), 900) };
      }).filter((m): m is { month: string; text: string } => !!m.month && !!m.text).slice(0, 12)
      : [];
    if (months.length < 6) throw new Error(`months가 부족합니다 (${months.length}개)`);
    const summary = str(pick(o, ["summary", "요약"]), 400) ?? firstSentence(months[0].text);
    return { kind: "months", summary, months, points };
  }
  const paragraphs = strList(pick(o, ["paragraphs", "body", "content", "text", "문단", "본문"]), 10);
  if (!paragraphs.length) throw new Error("paragraphs가 없습니다");
  const summary = str(pick(o, ["summary", "요약"]), 400) ?? firstSentence(paragraphs[0]);
  return { kind: "text", summary, paragraphs, points };
}

// ---------------- 비용 추정 ----------------
/** 대략의 비용(USD). 가격을 모르는 모델이면 null */
export function estimateUsd(items: ItemId[], len: ReportLength, m: ModelInfo, people = 1): number | null {
  if (m.inUsd === null || m.outUsd === null) return null;
  const calls = items.length + 1; // + 표지 요약
  const input = calls * (2400 + 1800 * Math.max(1, people)); // 지시문 + 사람당 데이터
  const out = items.reduce((s, id) => s + (itemDef(id).shape === "months" ? 1500 : len === "brief" ? 500 : 1200) * (1 + 0.6 * (people - 1)), 120);
  return (input * m.inUsd + out * m.outUsd) / 1e6;
}

const fileSafe = (s: string) => s.replace(/[\\/:*?"<>|\s]/g, "_").slice(0, 30) || "사주";

export function reportFileName(entries: HistoryInput[] | HistoryInput, year: number, now: number, kind: ReportKind = "person"): string {
  const list = Array.isArray(entries) ? entries : [entries];
  const d = new Date(now + 9 * 3600_000);
  const stamp = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
  const prefix = kind === "person" ? "사주리포트" : kind === "pair" ? "궁합리포트" : "가족리포트";
  return `${prefix}_${list.map((e) => fileSafe(e.name)).join("-")}_${year}_${stamp}.pdf`;
}

export const DISCLAIMER = "이 리포트는 AI가 사주 데이터를 바탕으로 쓴 참고용 해석이며, 의료·법률·재무 판단의 근거가 아닙니다.";
export const DISCLAIMER_CALC = "이 리포트는 사주 계산 결과를 정리한 참고 자료이며, 의료·법률·재무 판단의 근거가 아닙니다.";
export const EL_NAME = EL_KO;
