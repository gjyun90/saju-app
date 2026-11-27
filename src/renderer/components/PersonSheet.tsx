import { useMemo, useState, type FormEvent } from "react";
import { sameBirth, type HistoryEntry, type HistoryInput } from "../lib/history";
import { personMeta } from "../lib/multiView";
import { EMPTY_FORM, type FormState } from "../lib/viewModel";
import { IconCompass } from "./Icons";
import { Modal } from "./Modal";

interface Props {
  slot: string;          // "A" ~ "D"
  color: string;
  title: string;
  history: HistoryEntry[];
  current: HistoryInput | null;
  onPick(h: HistoryInput): void;
  /** 새로 입력: 성공하면 null, 실패하면 오류 문구 */
  onCreate(f: FormState): string | null;
  onClear?(): void;
  onClose(): void;
}

const digits = (v: string) => v.replace(/\D/g, "");

/** 자리(A~D)에 넣을 사람 선택: 조회 이력 또는 새로 입력. 현재 화면 위에 열림 */
export function PersonSheet({ slot, color, title, history, current, onPick, onCreate, onClear, onClose }: Props) {
  const [q, setQ] = useState("");
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);
  const set = (p: Partial<FormState>) => { setForm((f) => ({ ...f, ...p })); setError(null); };
  const list = useMemo(() => history.filter((h) => !q.trim() || h.name.includes(q.trim())), [history, q]);
  const lunar = form.calendar === "LUNAR";
  const [hh = "", mm = ""] = form.time.split(":");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(onCreate(form));
  };

  return (
    <Modal title={title} onClose={onClose} wide>
      <div className="sheet">
        <section className="sheet-hist" aria-label="조회 이력에서 선택">
          <div className="sheet-sub">
            <span className="slot-badge" style={{ background: color }} aria-hidden="true">{slot}</span>
            <b>조회 이력에서 선택</b><span className="muted">{history.length}명</span>
          </div>
          <input className="input" type="search" placeholder="이름 검색" aria-label="이름 검색" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="sheet-list">
            {list.map((h) => {
              const on = !!current && sameBirth(h, current);
              return (
                <button key={h.id} type="button" className={`hist-pick sheet-row${on ? " on" : ""}`} aria-pressed={on} onClick={() => onPick(h)}>
                  <span className="avatar">{h.name.charAt(0)}</span>
                  <span className="hist-text">
                    <span className="hist-name">{h.name}</span>
                    <span className="hist-meta">{personMeta(h)}</span>
                  </span>
                </button>
              );
            })}
            {list.length === 0 && <div className="hist-empty">{history.length === 0 ? "아직 조회 이력이 없습니다" : "일치하는 이력이 없습니다"}</div>}
          </div>
          <div className="sheet-foot">
            <span>누르면 바로 {slot} 자리에 적용됩니다</span>
            {current && onClear && <button type="button" className="btn" onClick={onClear}>자리 비우기</button>}
          </div>
        </section>

        <form className="sheet-form" aria-label="새로 입력" onSubmit={submit}>
          <b className="sheet-title">새로 입력</b>
          <div className="field">
            <label className="label" htmlFor="ps-name">이름</label>
            <input id="ps-name" className="input" style={{ width: 220 }} autoComplete="off" value={form.name} onChange={(e) => set({ name: e.target.value })} />
          </div>
          <div className="row" style={{ gap: 16, flexWrap: "wrap", alignItems: "flex-end" }}>
            <div className="field">
              <span className="label" id="ps-g">성별</span>
              <div className="seg" role="group" aria-labelledby="ps-g">
                <button type="button" style={{ width: 52 }} aria-pressed={form.gender === "M"} onClick={() => set({ gender: "M" })}>남</button>
                <button type="button" style={{ width: 52 }} aria-pressed={form.gender === "F"} onClick={() => set({ gender: "F" })}>여</button>
              </div>
            </div>
            <div className="field">
              <span className="label" id="ps-c">음력 / 양력</span>
              <div className="row" style={{ gap: 8 }}>
                <div className="seg" role="group" aria-labelledby="ps-c">
                  <button type="button" style={{ width: 56 }} aria-pressed={!lunar} onClick={() => set({ calendar: "SOLAR", isLeapMonth: false })}>양력</button>
                  <button type="button" style={{ width: 56 }} aria-pressed={lunar} onClick={() => set({ calendar: "LUNAR" })}>음력</button>
                </div>
                <label className={`check${lunar ? "" : " off"}`}>
                  <input type="checkbox" checked={form.isLeapMonth} disabled={!lunar} onChange={(e) => set({ isLeapMonth: e.target.checked })} />윤달
                </label>
              </div>
            </div>
          </div>
          <fieldset className="field">
            <legend>생년월일 ({lunar ? "음력" : "양력"})</legend>
            <div className="row" style={{ gap: 4 }}>
              <input aria-label="년" className="input num" style={{ width: 72 }} inputMode="numeric" maxLength={4} value={form.year} onChange={(e) => set({ year: digits(e.target.value) })} />
              <span className="unit">년</span>
              <input aria-label="월" className="input num" style={{ width: 48 }} inputMode="numeric" maxLength={2} value={form.month} onChange={(e) => set({ month: digits(e.target.value) })} />
              <span className="unit">월</span>
              <input aria-label="일" className="input num" style={{ width: 48 }} inputMode="numeric" maxLength={2} value={form.day} onChange={(e) => set({ day: digits(e.target.value) })} />
              <span className="unit">일</span>
            </div>
          </fieldset>
          <fieldset className="field">
            <legend>태어난 시간</legend>
            <div className="row" style={{ gap: 4 }}>
              <input aria-label="시 (0~23)" className="input num" style={{ width: 48 }} inputMode="numeric" maxLength={2} placeholder="시"
                value={hh} disabled={form.timeUnknown} onChange={(e) => set({ time: `${digits(e.target.value)}:${mm}` })} />
              <span className="unit" style={{ margin: 0 }}>:</span>
              <input aria-label="분" className="input num" style={{ width: 48 }} inputMode="numeric" maxLength={2} placeholder="분"
                value={mm} disabled={form.timeUnknown} onChange={(e) => set({ time: `${hh}:${digits(e.target.value)}` })} />
              <label className="check" style={{ fontSize: 14, marginLeft: 4 }}>
                <input type="checkbox" checked={form.timeUnknown} onChange={(e) => set({ timeUnknown: e.target.checked })} />모름
              </label>
            </div>
          </fieldset>
          <div className="sheet-submit">
            <span className={error ? "sheet-error" : "muted"} role={error ? "alert" : undefined}>{error ?? "입력한 사람은 조회 이력에도 저장됩니다"}</span>
            <button type="submit" className="primary" style={{ marginLeft: 0 }}><IconCompass />지도 생성</button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
