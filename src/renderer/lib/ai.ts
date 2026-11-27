// AI 연결 (Claude Messages API)
// - Windows(Electron): 키는 OS 암호화 저장소에, 호출은 메인 프로세스에서 (화면 코드에 키가 남지 않음)
// - iPad/브라우저: 키는 이 기기 브라우저 저장소에, 호출은 브라우저에서 직접 (Anthropic CORS 허용 헤더 사용)
import { DEFAULT_MODEL, modelInfo } from "./report";

export const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
export const ANTHROPIC_VERSION = "2023-06-01";

const KEY_STORE = "saju.ai.key";
const MODEL_STORE = "saju.ai.model";

export interface KeyInfo { hasKey: boolean; hint: string; secure: boolean }

export interface ClaudeRequest {
  model: string;
  system: string;
  data: string;        // 항목마다 같은 사주 데이터 (프롬프트 캐시 대상)
  instruction: string; // 항목별 요청
  maxTokens: number;
}

/** Messages API 요청 본문. system과 사주 데이터는 캐시해 항목별 호출 비용을 줄임 */
export function claudeBody(r: ClaudeRequest) {
  return {
    model: r.model,
    max_tokens: r.maxTokens,
    system: [{ type: "text", text: r.system, cache_control: { type: "ephemeral" } }],
    messages: [{
      role: "user",
      content: [
        { type: "text", text: r.data, cache_control: { type: "ephemeral" } },
        { type: "text", text: r.instruction },
      ],
    }],
  };
}

export const keyHint = (k: string) => (k.length > 10 ? `${k.slice(0, 7)}…${k.slice(-4)}` : "저장됨");

// ---------------- 모델 선택 ----------------
export function loadModel(): string {
  try { return modelInfo(localStorage.getItem(MODEL_STORE) ?? DEFAULT_MODEL).id; } catch { return DEFAULT_MODEL; }
}
export function saveModel(id: string): void {
  try { localStorage.setItem(MODEL_STORE, id); } catch { /* 무시 */ }
}

// ---------------- 키 보관 ----------------
const webKey = (): string | null => { try { return localStorage.getItem(KEY_STORE); } catch { return null; } };

export async function getKeyInfo(): Promise<KeyInfo> {
  const d = window.sajuDesktop;
  if (d) return d.aiKeyInfo();
  const k = webKey();
  return { hasKey: !!k, hint: k ? keyHint(k) : "", secure: false };
}

export async function saveKey(key: string | null): Promise<KeyInfo> {
  const v = key?.trim() || null;
  const d = window.sajuDesktop;
  if (d) return d.aiSetKey(v);
  try {
    if (v) localStorage.setItem(KEY_STORE, v);
    else localStorage.removeItem(KEY_STORE);
  } catch {
    throw new Error("이 브라우저에서는 키를 저장할 수 없습니다 (개인정보 보호 모드 등)");
  }
  return getKeyInfo();
}

// ---------------- 호출 ----------------
export class AiError extends Error {
  constructor(message: string, readonly retryable: boolean) { super(message); }
}

/** HTTP 상태 → 사용자에게 보일 문구 */
export function aiErrorMessage(status: number, body: string): AiError {
  let detail = "";
  try { detail = (JSON.parse(body) as { error?: { message?: string } }).error?.message ?? ""; } catch { /* 무시 */ }
  if (status === 401) return new AiError("API 키가 올바르지 않습니다. 설정 > AI 연결에서 키를 확인하세요", false);
  if (status === 403) return new AiError("이 키로는 요청할 권한이 없습니다", false);
  if (status === 404) return new AiError("선택한 모델을 찾을 수 없습니다. 설정에서 다른 모델을 고르세요", false);
  if (status === 400 && /credit|balance/i.test(detail)) return new AiError("크레딧(잔액)이 부족합니다. Claude 콘솔에서 결제 상태를 확인하세요", false);
  if (status === 400) return new AiError(`요청 오류: ${detail || "형식이 올바르지 않습니다"}`, false);
  if (status === 429) return new AiError("요청이 너무 많거나 사용 한도에 도달했습니다. 잠시 후 다시 시도하세요", true);
  if (status === 529 || status >= 500) return new AiError("AI 서버가 바쁩니다. 잠시 후 다시 시도하세요", true);
  return new AiError(`AI 요청 실패 (${status})`, true);
}

interface MessagesResponse { content?: { type: string; text?: string }[]; stop_reason?: string }

function textOf(json: string): string {
  const r = JSON.parse(json) as MessagesResponse;
  const text = (r.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
  if (!text) throw new AiError("AI 응답이 비어 있습니다", true);
  return text;
}

let seq = 0;

/** Claude에 한 번 요청하고 응답 글을 돌려줌 */
export async function callClaude(r: ClaudeRequest, signal?: AbortSignal): Promise<string> {
  const body = claudeBody(r);
  const d = window.sajuDesktop;
  if (d) {
    const id = `r${Date.now()}-${++seq}`;
    const onAbort = () => { void d.aiAbort(id); };
    signal?.addEventListener("abort", onAbort);
    try {
      const res = await d.aiMessages(id, body);
      if (signal?.aborted) throw new DOMException("취소됨", "AbortError");
      if (res.error) throw new AiError(res.error, true);
      if (res.status !== 200) throw aiErrorMessage(res.status, res.body);
      return textOf(res.body);
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }
  }
  const key = webKey();
  if (!key) throw new AiError("AI 연결이 설정되지 않았습니다. 설정 > AI 연결에서 API 키를 입력하세요", false);
  let res: Response;
  try {
    res = await fetch(ANTHROPIC_URL, {
      method: "POST",
      signal,
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": ANTHROPIC_VERSION,
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify(body),
    });
  } catch (e) {
    if ((e as DOMException).name === "AbortError") throw e;
    throw new AiError("AI 서버에 연결하지 못했습니다. 인터넷 연결을 확인하세요", true);
  }
  const text = await res.text();
  if (!res.ok) throw aiErrorMessage(res.status, text);
  return textOf(text);
}

/** 연결 테스트: 짧은 요청 하나 */
export async function testConnection(model: string): Promise<void> {
  await callClaude({ model, system: "짧게 답하세요.", data: "연결 테스트", instruction: "OK라고만 답하세요.", maxTokens: 10 });
}

/** 작업 목록을 동시에 limit개씩 실행 */
export async function runLimited<T>(tasks: (() => Promise<T>)[], limit: number): Promise<PromiseSettledResult<T>[]> {
  const out: PromiseSettledResult<T>[] = new Array(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      try { out[i] = { status: "fulfilled", value: await tasks[i]() }; } catch (e) { out[i] = { status: "rejected", reason: e }; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return out;
}
