import { useEffect, useState } from "react";
import { getKeyInfo, loadModel, saveKey, saveModel, testConnection, type KeyInfo } from "../lib/ai";
import { CLAUDE_MODELS } from "../lib/report";

/** 설정 > AI 연결: Claude API 키(이 기기에만 저장)와 모델 */
export function AiSettings() {
  const [info, setInfo] = useState<KeyInfo | null>(null);
  const [input, setInput] = useState("");
  const [model, setModel] = useState(loadModel);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { getKeyInfo().then(setInfo).catch(() => setInfo({ hasKey: false, hint: "", secure: false })); }, []);

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      setInfo(await saveKey(input));
      setInput("");
      setMsg({ text: "키를 저장했습니다. [연결 테스트]로 확인하세요.", ok: true });
    } catch (e) {
      setMsg({ text: (e as Error).message, ok: false });
    } finally { setBusy(false); }
  };
  const remove = async () => {
    setInfo(await saveKey(null));
    setMsg({ text: "키를 지웠습니다", ok: true });
  };
  const test = async () => {
    setBusy(true);
    setMsg({ text: "연결 확인 중…", ok: true });
    try {
      await testConnection(model);
      setMsg({ text: "연결되었습니다", ok: true });
    } catch (e) {
      setMsg({ text: (e as Error).message, ok: false });
    } finally { setBusy(false); }
  };

  return (
    <div className="set-group">
      <h3>AI 연결 <span className="muted">· 사주 리포트용</span></h3>
      <div className="set-row">
        <span className="set-text"><b>제공사</b><small>ChatGPT·Gemini는 다음 단계에서 추가됩니다</small></span>
        <div className="seg" role="group" aria-label="제공사">
          <button type="button" style={{ padding: "0 12px" }} aria-pressed="true">Claude (추천)</button>
        </div>
      </div>
      <div className="set-row" style={{ alignItems: "flex-start", flexDirection: "column", gap: 8, paddingBottom: 8 }}>
        <span className="set-text">
          <b>API 키 {info?.hasKey && <span className="muted" style={{ fontWeight: 400 }}>· 저장됨 {info.hint}</span>}</b>
          <small>
            Claude 콘솔(<a href="https://platform.claude.com/" target="_blank" rel="noreferrer">platform.claude.com</a>)에서 발급한 키를 붙여 넣으세요.
            키는 이 기기에만 {info?.secure ? "암호화해 " : ""}저장되고 백업 파일에는 들어가지 않습니다. 콘솔에서 월 사용 한도를 정해 두면 안전합니다.
          </small>
        </span>
        <div className="row" style={{ width: "100%" }}>
          <input className="input" style={{ flex: 1, minWidth: 0 }} type="password" autoComplete="off" spellCheck={false}
            placeholder={info?.hasKey ? "새 키로 바꾸려면 입력" : "sk-ant-…"} aria-label="Claude API 키"
            value={input} onChange={(e) => setInput(e.target.value)} />
          <button type="button" className="btn" disabled={!input.trim() || busy} onClick={save}>저장</button>
          {info?.hasKey && <button type="button" className="btn" disabled={busy} onClick={remove}>지우기</button>}
        </div>
      </div>
      <div className="set-row">
        <span className="set-text" id="lbl-model"><b>모델</b><small>품질이 높을수록 비용이 늘어납니다</small></span>
        <div className="seg" role="group" aria-labelledby="lbl-model">
          {CLAUDE_MODELS.map((m) => (
            <button key={m.id} type="button" style={{ padding: "0 10px" }} aria-pressed={model === m.id} title={m.note}
              onClick={() => { setModel(m.id); saveModel(m.id); }}>{m.label.replace(/ \(.*\)$/, "")}</button>
          ))}
        </div>
      </div>
      <div className="set-row">
        <span className={`set-text ${msg && !msg.ok ? "sheet-error" : "muted"}`} role="status" style={{ fontSize: 13 }}>
          {msg?.text ?? `현재 모델: ${CLAUDE_MODELS.find((m) => m.id === model)?.label}`}
        </span>
        <button type="button" className="btn" disabled={!info?.hasKey || busy} onClick={test}>연결 테스트</button>
      </div>
    </div>
  );
}
