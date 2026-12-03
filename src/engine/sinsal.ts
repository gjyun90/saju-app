// 신살(神殺): 12신살과 자주 쓰는 귀인·살 — 테이블은 한국 만세력에서 흔히 쓰는 기준
import { BRANCHES, STEMS } from "./constants";
import { twelveStage } from "./tengod";

const b = (ch: string) => BRANCHES.findIndex((x) => x.hanja === ch);
const s = (ch: string) => STEMS.findIndex((x) => x.hanja === ch);
/** 일간별 지지 표: "甲巳 乙午 …" → [천간 인덱스] = 지지 인덱스 목록 */
const byStem = (spec: string): number[][] => {
  const out: number[][] = Array.from({ length: 10 }, () => []);
  for (const tok of spec.split(/\s+/)) out[s(tok[0])].push(...[...tok.slice(1)].map(b));
  return out;
};

// ---- 12신살 ----
export const TWELVE_SINSAL = ["겁살", "재살", "천살", "지살", "년살", "월살", "망신살", "장성살", "반안살", "역마살", "육해살", "화개살"] as const;
export type TwelveSinsal = (typeof TWELVE_SINSAL)[number];

/** 기준 지지(삼합 그룹)에 대한 대상 지지의 12신살. 지살 = 그룹의 생지(申·亥·寅·巳), 겁살은 지살 3칸 앞 */
export function twelveSinsal(base: number, target: number): TwelveSinsal {
  const SAENGJI = [8, 5, 2, 11]; // base % 4 → 申子辰:申, 巳酉丑:巳, 寅午戌:寅, 亥卯未:亥
  const jisal = SAENGJI[base % 4];
  return TWELVE_SINSAL[(target - (jisal - 3) + 24) % 12];
}

// ---- 귀인·살 (일간 기준, 지지에 붙음) ----
const CHEONEUL = byStem("甲丑未 乙子申 丙亥酉 丁亥酉 戊丑未 己子申 庚丑未 辛寅午 壬巳卯 癸巳卯");
const MUNCHANG = byStem("甲巳 乙午 丙申 丁酉 戊申 己酉 庚亥 辛子 壬寅 癸卯");
const CHEONJU = byStem("甲巳 乙午 丙巳 丁午 戊申 己酉 庚亥 辛子 壬寅 癸卯");
const BOKSEONG = byStem("甲寅 乙丑 丙子 丁酉 戊申 己未 庚午 辛巳 壬辰 癸卯");
const CHEONBOK = byStem("甲酉 乙申 丙子 丁亥 戊卯 己寅 庚午 辛巳 壬午 癸巳");
const YANGIN = byStem("甲卯 乙辰 丙午 丁未 戊午 己未 庚酉 辛戌 壬子 癸丑");
const GEONROK = byStem("甲寅 乙卯 丙巳 丁午 戊巳 己午 庚申 辛酉 壬亥 癸子");
const HONGYEOM = byStem("甲午 乙午 丙寅 丁未 戊辰 己辰 庚戌 辛酉 壬子 癸申");
const HYEONCHIM = new Set(["甲", "辛", "卯", "午", "申"]);
/** 도화: 삼합 그룹의 '년살' 자리 (寅午戌→卯, 申子辰→酉, 巳酉丑→午, 亥卯未→子) */
const dohwaOf = (base: number) => [9, 6, 3, 0][base % 4];
const BAEKHO = new Set(["甲辰", "乙未", "丙戌", "丁丑", "戊辰", "壬戌", "癸丑"]);
const GOEGANG = new Set(["庚辰", "庚戌", "壬辰", "壬戌", "戊戌"]);

/** 한 기둥(천간·지지)에 붙는 귀인·살. 일간과 비교 (도화는 년지·일지 기준, 둘 중 하나라도 해당하면) */
export function pillarSinsal(dayStem: number, stem: number, branch: number, yearBranch?: number, dayBranch?: number): string[] {
  const out: string[] = [];
  const has = (t: number[][]) => t[dayStem].includes(branch);
  if (has(CHEONEUL)) out.push("천을귀인");
  if (has(MUNCHANG)) out.push("문창귀인");
  if (has(CHEONJU)) out.push("천주귀인");
  if (twelveStage(dayStem, branch) === 0) out.push("학당귀인"); // 일간의 장생지
  if (has(BOKSEONG)) out.push("복성귀인");
  if (has(CHEONBOK)) out.push("천복귀인");
  if (has(YANGIN)) out.push("양인살");
  if ([yearBranch, dayBranch].some((x) => x !== undefined && dohwaOf(x) === branch)) out.push("도화살");
  if (has(HONGYEOM)) out.push("홍염살");
  const rok = GEONROK[dayStem][0];
  if (branch === (rok + 1) % 12 || branch === (rok + 11) % 12) out.push("협록");
  if (HYEONCHIM.has(STEMS[stem].hanja) || HYEONCHIM.has(BRANCHES[branch].hanja)) out.push("현침살");
  const gz = STEMS[stem].hanja + BRANCHES[branch].hanja;
  if (BAEKHO.has(gz)) out.push("백호살");
  if (GOEGANG.has(gz)) out.push("괴강살");
  return out;
}
