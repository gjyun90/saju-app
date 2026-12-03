import type { NatalView } from "../lib/viewModel";
import { isGuin } from "../lib/viewModel";
import { CharTile } from "./CharTile";
import { HiddenStems } from "./HiddenStems";

const EL = ["木", "火", "土", "金", "水"];

interface Props {
  view: NatalView | null;
  reading: boolean;
  detail: boolean;
  onDetailChange(v: boolean): void;
  onOpenMap(): void;
}

/** 사주 원국: 천간 십성 / 글자 / 지지 십성, 상세에서는 지장간 · 12운성 · 12신살 · 귀인·살 행 추가 */
export function NatalCard({ view, reading, detail, onDetailChange, onOpenMap }: Props) {
  const cols = view?.columns ?? [];
  return (
    <section className={`card natal${detail ? " detail" : ""}`} aria-labelledby="h-natal">
      <div className="natal-head">
        <h2 id="h-natal">사주 원국</h2>
        {detail && view && (
          <span className="dm-mini">일간 <b>{view.dayMaster.hanja}</b> {EL[view.dayMaster.element]} · {view.dayMaster.yinYang}</span>
        )}
        <div className="seg small" role="group" aria-label="표시 방식">
          <button type="button" aria-pressed={!detail} onClick={() => onDetailChange(false)}>기본</button>
          <button type="button" aria-pressed={detail} onClick={() => onDetailChange(true)}>상세</button>
        </div>
      </div>
      {!view ? (
        <div className="empty">생년월일시를 입력하고<br />지도 생성을 누르세요</div>
      ) : (
        <>
          <div className="ntable" role="table" aria-label="사주 원국 표">
            <div className="ng" />
            {cols.map((c) => (
              <div key={c.label} className={`nh${c.isDay ? " day" : ""}`} role="columnheader">
                {c.label}{c.isDay && <span className="me">나</span>}{c.unknown && <span className="muted" style={{ fontWeight: 500 }}>(모름)</span>}
              </div>
            ))}

            <div className="ng">천간<br />십성</div>
            {cols.map((c) => <div key={c.label} className={`nc tg${c.isDay ? " day dm" : ""}${c.unknown ? " unknown" : ""}`}>{c.stemLabel}</div>)}

            <div className="ng" />
            {cols.map((c) => (
              <div key={c.label} className={`nc tiles${c.isDay ? " day" : ""}`}>
                <CharTile cell={c.stem} pos="top" reading={reading} />
                <CharTile cell={c.branch} pos="bottom" reading={reading} />
              </div>
            ))}

            <div className="ng">지지<br />십성</div>
            {cols.map((c) => <div key={c.label} className={`nc tg bt-pad${c.isDay ? " day" : ""}${c.unknown ? " unknown" : ""}`}>{c.branchLabel}</div>)}

            {detail && (
              <>
                <div className="ng line">지장간</div>
                {cols.map((c) => (
                  <div key={c.label} className="nc line hid">{c.detail ? <HiddenStems list={c.detail.hidden} /> : <span className="none">–</span>}</div>
                ))}

                <div className="ng line">12<br />운성</div>
                {cols.map((c) => (
                  <div key={c.label} className="nc line stage">
                    {c.detail ? <><b>{c.detail.stage}</b><small>({c.detail.selfStage})</small></> : <span className="none">–</span>}
                  </div>
                ))}

                <div className="ng line">12신살<br /><span>년·일·시</span></div>
                {cols.map((c) => (
                  <div key={c.label} className="nc line s12">
                    {c.detail ? c.detail.sinsal12.map((x, i) => <span key={i}>{x}</span>) : <span className="none">–</span>}
                  </div>
                ))}

                <div className="ng line">귀인<br />·살</div>
                {cols.map((c) => (
                  <div key={c.label} className="nc line gs">
                    {c.detail && c.detail.sinsal.length
                      ? c.detail.sinsal.map((x) => <span key={x} className={`ss ${isGuin(x) ? "g" : "s"}`}>{x}</span>)
                      : <span className="none">–</span>}
                  </div>
                ))}
              </>
            )}
          </div>
          {!detail && <div className="natal-foot">
            <span><span className="muted">일간</span> <b style={{ fontFamily: "var(--serif)" }}>{view.dayMaster.hanja}</b> {EL[view.dayMaster.element]}</span>
            <span><span className="muted">음양</span> <b>{view.dayMaster.yinYang}</b></span>
            <span><span className="muted">12운성</span> <b>{view.dayMaster.stage}</b></span>
          </div>}
          {detail && (
            <div className="natal-note">
              <span>운성 (괄호) = 그 기둥 천간 기준<br />지장간 진하게 = 정기 · 12신살 = 년지/일지/시지 기준</span>
              <button type="button" className="btn map-open" onClick={onOpenMap}>십성 관계 지도</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
