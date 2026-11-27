import { useEffect, useState } from "react";
import {
  PROVIDERS, getKeyInfo, loadModel, loadProvider, providerInfo, saveKey, saveModel, saveProvider, testConnection,
  type KeyInfo, type Provider,
} from "../lib/ai";

/** 설정 > AI 연결: 사용할 회사, 회사별 API 키(이 기기에만 저장)와 모델 */
export function AiSettings() {
  const [provider, setProvider] = useState<Provider>(loadProvider);
  const [infos, setInfos] = useState<Partial<Record<Provider, KeyInfo>>>({});
  const [input, setInput] = useState("");
  const [model, setModel] = useState(() => loadModel(provider));
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const pi = providerInfo(provider);
  const info = infos[provider];

  useEffect(() => {
    Promise.all(PROVIDERS.map((p) => getKeyInfo(p.id).then((k) => [p.id, k] as const).catch(() => [p.id, { hasKey: false, hint: "", secure: false }] as const)))
      .then((all) => setInfos(Object.fromEntries(all)));
  }, []);

  const pick = (p: Provider) => {
    setProvider(p);
    saveProvider(p);
    setModel(loadModel(p));
    setInput("");
    setMsg(null);
  };

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const k = await saveKey(provider, input);
      setInfos((v) => ({ ...v, [provider]: k }));
      setInput("");
      setMsg({ text: "키를 저장했습니다. [연결 테스트]로 확인하세요.", ok: true });
    } catch (e) {
      setMsg({ text: (e as Error).message, ok: false });
    } finally { setBusy(false); }
  };
  const remove = async () => {
    const k = await saveKey(provider, null);
    setInfos((v) => ({ ...v, [provider]: k }));
    setMsg({ text: "키를 지웠습니다", ok: true });
  };
  const test = async () => {
    setBusy(true);
    setMsg({ text: "연결 확인 중…", ok: true });
    try {
      await testConnection(provider, model);
      setMsg({ text: `${pi.label}에 연결되었습니다`, ok: true });
    } catch (e) {
      setMsg({ text: (e as Error).message, ok: false });
    } finally { setBusy(false); }
  };

  return (
    <div className="set-group">
      <h3>AI 연결 <span className="muted">· 사주 리포트용</span></h3>
      <div className="set-row">
        <span className="set-text" id="lbl-prov"><b>사용할 AI</b><small>리포트는 여기서 고른 회사의 AI로 만듭니다</small></span>
        <div className="seg" role="group" aria-labelledby="lbl-prov">
          {PROVIDERS.map((p) => (
            <button key={p.id} type="button" style={{ padding: "0 10px" }} aria-pressed={provider === p.id} onClick={() => pick(p.id)}>
              {p.label}{p.id === "anthropic" ? " (추천)" : ""}{infos[p.id]?.hasKey ? " ✓" : ""}
            </button>
          ))}
        </div>
      </div>
      <div className="set-row" style={{ alignItems: "flex-start", flexDirection: "column", gap: 8, paddingBottom: 8 }}>
        <span className="set-text">
          <b>{pi.label} API 키 {info?.hasKey && <span className="muted" style={{ fontWeight: 400 }}>· 저장됨 {info.hint}</span>}</b>
          <small>
            <a href={pi.keyUrl} target="_blank" rel="noreferrer">{pi.keyUrl.replace(/^https:\/\//, "")}</a>에서 발급한 키를 붙여 넣으세요.
            키는 이 기기에만 {info?.secure ? "암호화해 " : ""}저장되고 백업 파일에는 들어가지 않습니다. 콘솔에서 월 사용 한도를 정해 두면 안전합니다.
          </small>
        </span>
        <div className="row" style={{ width: "100%" }}>
          <input className="input" style={{ flex: 1, minWidth: 0 }} type="password" autoComplete="off" spellCheck={false}
            placeholder={info?.hasKey ? "새 키로 바꾸려면 입력" : pi.keyHint} aria-label={`${pi.label} API 키`}
            value={input} onChange={(e) => setInput(e.target.value)} />
          <button type="button" className="btn" disabled={!input.trim() || busy} onClick={save}>저장</button>
          {info?.hasKey && <button type="button" className="btn" disabled={busy} onClick={remove}>지우기</button>}
        </div>
      </div>
      <div className="set-row">
        <span className="set-text" id="lbl-model"><b>모델</b><small>{pi.models.find((m) => m.id === model)?.name} · 품질이 높을수록 비용이 늘어납니다</small></span>
        <div className="seg" role="group" aria-labelledby="lbl-model">
          {pi.models.map((m) => (
            <button key={m.id} type="button" style={{ padding: "0 10px" }} aria-pressed={model === m.id} title={m.name}
              onClick={() => { setModel(m.id); saveModel(provider, m.id); }}>{m.label}</button>
          ))}
        </div>
      </div>
      <div className="set-row">
        <span className={`set-text ${msg && !msg.ok ? "sheet-error" : "muted"}`} role="status" style={{ fontSize: 13 }}>
          {msg?.text ?? (info?.hasKey ? "키가 저장되어 있습니다" : "키가 없으면 AI 해석 없이 명식표·운 표만 만들 수 있습니다")}
        </span>
        <button type="button" className="btn" disabled={!info?.hasKey || busy} onClick={test}>연결 테스트</button>
      </div>
    </div>
  );
}
