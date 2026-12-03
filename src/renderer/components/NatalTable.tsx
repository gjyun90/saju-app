import type { NatalView } from "../lib/viewModel";
import { isGuin } from "../lib/viewModel";
import { CharTile } from "./CharTile";
import { HiddenStems } from "./HiddenStems";

interface Props {
  columns: NatalView["columns"];
  reading: boolean;
  /** 궁합 화면용 작은 크기 */
  compact?: boolean;
}

/** 원국 상세 표: 천간 십성 / 글자 / 지지 십성 / 지장간 / 12운성 / 12신살 / 귀인·살 (1인·궁합 공용) */
export function NatalTable({ columns, reading, compact }: Props) {
  return (
    <div className={`ntable${compact ? " compact" : ""}`} role="table" aria-label="사주 원국 표">
      <div className="ng" />
      {columns.map((c) => (
        <div key={c.label} className={`nh${c.isDay ? " day" : ""}`} role="columnheader">
          {c.label}{c.isDay && <span className="me">나</span>}{c.unknown && <span className="muted" style={{ fontWeight: 500 }}>(모름)</span>}
        </div>
      ))}

      <div className="ng">천간<br />십성</div>
      {columns.map((c) => <div key={c.label} className={`nc tg${c.isDay ? " day dm" : ""}${c.unknown ? " unknown" : ""}`}>{c.stemLabel}</div>)}

      <div className="ng" />
      {columns.map((c) => (
        <div key={c.label} className={`nc tiles${c.isDay ? " day" : ""}`}>
          <CharTile cell={c.stem} pos="top" reading={reading} />
          <CharTile cell={c.branch} pos="bottom" reading={reading} />
        </div>
      ))}

      <div className="ng">지지<br />십성</div>
      {columns.map((c) => <div key={c.label} className={`nc tg bt-pad${c.isDay ? " day" : ""}${c.unknown ? " unknown" : ""}`}>{c.branchLabel}</div>)}

      <div className="ng line">지장간</div>
      {columns.map((c) => (
        <div key={c.label} className="nc line hid">{c.detail ? <HiddenStems list={c.detail.hidden} /> : <span className="none">–</span>}</div>
      ))}

      <div className="ng line">12<br />운성</div>
      {columns.map((c) => (
        <div key={c.label} className="nc line stage">
          {c.detail ? <><b>{c.detail.stage}</b><small>({c.detail.selfStage})</small></> : <span className="none">–</span>}
        </div>
      ))}

      <div className="ng line">12신살<br /><span>년·일·시</span></div>
      {columns.map((c) => (
        <div key={c.label} className="nc line s12">
          {c.detail ? c.detail.sinsal12.map((x, i) => <span key={i}>{x}</span>) : <span className="none">–</span>}
        </div>
      ))}

      <div className="ng line">귀인<br />·살</div>
      {columns.map((c) => (
        <div key={c.label} className="nc line gs">
          {c.detail && c.detail.sinsal.length
            ? c.detail.sinsal.map((x) => <span key={x} className={`ss ${isGuin(x) ? "g" : "s"}`}>{x}</span>)
            : <span className="none">–</span>}
        </div>
      ))}
    </div>
  );
}
