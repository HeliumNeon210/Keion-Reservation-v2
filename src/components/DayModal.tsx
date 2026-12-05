import { useState } from "react";
import type { Reservation } from "../types";
import { slotsForDate, toKey } from "../services/slots";

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

interface Props {
  date: Date;
  reservations: Reservation[];
  onClose: () => void;
  onBook: (hours: number[], bandName: string, memberCount: number) => void;
}

export default function DayModal({ date, reservations, onClose, onBook }: Props) {
  const slots = slotsForDate(date, reservations);
  const [selected, setSelected] = useState<number[]>([]);
  const [bandName, setBandName] = useState("");
  const [password, setPassword] = useState("");
  const [memberCount, setMemberCount] = useState(5);
  const [done, setDone] = useState(false);

  const toggle = (h: number) =>
    setSelected((prev) =>
      prev.includes(h) ? prev.filter((x) => x !== h) : [...prev, h]
    );

  const submit = () => {
    if (selected.length === 0 || bandName.trim() === "" || password === "") return;
    onBook(selected, bandName.trim(), memberCount);
    setDone(true);
  };

  return (
    <div className="stage" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="x" onClick={onClose} aria-label="閉じる">
          ×
        </button>
        <h2>
          {date.getMonth() + 1}月{date.getDate()}日 ({WEEKDAYS[date.getDay()]})
        </h2>
        <div className="msub">講堂の予約・管理</div>

        <div className="sect">予約状況</div>
        {slots.length === 0 && <div className="msub">この日の枠はありません</div>}
        {slots.map((s) => (
          <div key={s.startHour} className="slotrow">
            <div className="left">
              <div className="clock">◷</div>
              <div>
                <div className="time">
                  {s.startHour}:00〜{s.startHour + 1}:00
                </div>
                <div className={s.reservation ? "st full" : "st"}>
                  {s.reservation
                    ? `${s.reservation.bandName}（${s.reservation.memberCount}人）`
                    : "空き"}
                </div>
              </div>
            </div>
            {!s.reservation && <div className="book">予約する</div>}
          </div>
        ))}

        {slots.some((s) => !s.reservation) && (
          <>
            <div className="sect">新規予約</div>
            <label className="f">時間枠（複数えらべます）</label>
            <div className="checks">
              {slots
                .filter((s) => !s.reservation)
                .map((s) => (
                  <div
                    key={s.startHour}
                    className={"chk" + (selected.includes(s.startHour) ? " on" : "")}
                    onClick={() => toggle(s.startHour)}
                  >
                    {s.startHour}:00
                    <small>空き</small>
                  </div>
                ))}
            </div>
            <div className="row2">
              <div>
                <label className="f">人数</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={memberCount}
                  onChange={(e) => setMemberCount(Number(e.target.value))}
                />
              </div>
              <div>
                <label className="f">バンド名</label>
                <input
                  type="text"
                  placeholder="バンド名を入力"
                  value={bandName}
                  onChange={(e) => setBandName(e.target.value)}
                />
              </div>
            </div>
            <label className="f">バンドのパスワード</label>
            <input
              type="password"
              placeholder="初めてのバンド名なら、そのまま登録になります"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <div className="hint">この端末では次から入力いりません</div>
            <button className="submit" onClick={submit}>
              ＋ 予約を確定する
            </button>
            {done && (
              <div className="hint">予約しました（現在は表示確認用の仮データです）</div>
            )}
          </>
        )}
        <div className="hint">日付キー: {toKey(date)}</div>
      </div>
    </div>
  );
}
