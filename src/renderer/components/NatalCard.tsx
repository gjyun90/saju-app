import type { NatalView } from "../lib/viewModel";
import { NatalTable } from "./NatalTable";

const EL = ["木", "火", "土", "金", "水"];

interface Props {
  view: NatalView | null;
  reading: boolean;
  onOpenMap(): void;
}

/** 사주 원국: 천간 십성 / 글자 / 지지 십성 / 지장간 / 12운성 / 12신살 / 귀인·살 */
export function NatalCard({ view, reading, onOpenMap }: Props) {
  return (
    <section className="card natal detail" aria-labelledby="h-natal">
      <div className="natal-head">
        <h2 id="h-natal">사주 원국</h2>
        {view && (
          <span className="dm-mini">일간 <b>{view.dayMaster.hanja}</b> {EL[view.dayMaster.element]} · {view.dayMaster.yinYang}</span>
        )}
      </div>
      {!view ? (
        <div className="empty">생년월일시를 입력하고<br />지도 생성을 누르세요</div>
      ) : (
        <>
          <NatalTable columns={view.columns} reading={reading} />
          <div className="natal-note">
            <span>운성 (괄호) = 그 기둥 천간 기준<br />지장간 진하게 = 정기 · 12신살 = 년지/일지/시지 기준</span>
            <button type="button" className="btn map-open" onClick={onOpenMap}>십성 관계 지도</button>
          </div>
        </>
      )}
    </section>
  );
}
