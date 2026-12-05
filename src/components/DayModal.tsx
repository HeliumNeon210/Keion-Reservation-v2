import { useState } from "react";
import type { Reservation, SlotData } from "../types";
import { slotsForDate } from "../services/slots";
import type { SavedBand } from "../services/credentials";

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

interface Props {
  date: Date;
  reservations: Reservation[];
  slotData: SlotData;
  savedBand: SavedBand | null;
  onClose: () => void;
  // 成功したら App 側で再取得してモーダルを閉じる。失敗時は例外を投げる。
  onBook: (
    hours: number[],
    bandName: string,
    password: string,
    memberCount: number
  ) => Promise<void>;
  onDelete: (ids: string[], bandName: string, password: string) => Promise<void>;
}

export default function DayModal({
  date,
  reservations,
  slotData,
  savedBand,
  onClose,
  onBook,
  onDelete,
}: Props) {
  const slots = slotsForDate(date, reservations, slotData);
  const [selected, setSelected] = useState<number[]>([]);
  const [bandName, setBandName] = useState(savedBand?.bandName ?? "");
  const [password, setPassword] = useState(savedBand?.password ?? "");
  const [memberCount, setMemberCount] = useState(savedBand?.memberCount ?? 5);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // 削除パネルを開いている予約
  const [deleting, setDeleting] = useState<Reservation | null>(null);
  const [deletePassword, setDeletePassword] = useState("");

  const toggle = (h: number) =>
    setSelected((prev) =>
      prev.includes(h) ? prev.filter((x) => x !== h) : [...prev, h]
    );

  const submit = async () => {
    if (selected.length === 0 || bandName.trim() === "" || password === "") return;
    setBusy(true);
    setError("");
    try {
      await onBook(selected, bandName.trim(), password, memberCount);
    } catch (e) {
      setError(e instanceof Error ? e.message : "予約に失敗しました");
      setBusy(false);
    }
  };

  // 同じまとめ予約（groupId）の、この日の予約一覧
  const groupOf = (r: Reservation): Reservation[] =>
    r.groupId
      ? reservations.filter((x) => x.date === r.date && x.groupId === r.groupId)
      : [r];

  const doDelete = async (ids: string[]) => {
    if (!deleting) return;
    const isOwn = savedBand !== null && savedBand.bandName === deleting.bandName;
    const pw = isOwn ? savedBand.password : deletePassword;
    if (pw === "") {
      setError("パスワードを入力してください");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onDelete(ids, deleting.bandName, pw);
    } catch (e) {
      setError(e instanceof Error ? e.message : "削除に失敗しました");
      setBusy(false);
    }
  };

  const isOwnBand = (r: Reservation) =>
    savedBand !== null && savedBand.bandName === r.bandName;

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
        {slots.map((s) => {
          const r = s.reservation;
          const group = r ? groupOf(r) : [];
          return (
            <div key={s.startHour}>
              <div className="slotrow">
                <div className="left">
                  <div className="clock">◷</div>
                  <div>
                    <div className="time">
                      {s.startHour}:00〜{s.startHour + 1}:00
                    </div>
                    <div className={r ? "st full" : "st"}>
                      {r ? `${r.bandName}（${r.memberCount}人）` : "空き"}
                    </div>
                  </div>
                </div>
                {r ? (
                  <button
                    className="delbtn"
                    onClick={() => {
                      setDeleting(deleting?.id === r.id ? null : r);
                      setDeletePassword("");
                      setError("");
                    }}
                  >
                    削除
                  </button>
                ) : (
                  <div className="book">予約する</div>
                )}
              </div>

              {r && deleting?.id === r.id && (
                <div className="delpanel">
                  <div className="deltext">
                    {r.bandName} の予約（{r.startHour}:00〜{r.startHour + 1}
                    :00）を消しますか？
                  </div>
                  {group.length > 1 && (
                    <div className="deltext">
                      この予約は {group.length} 枠のまとめ予約です。
                    </div>
                  )}
                  {isOwnBand(r) ? (
                    <div className="hint">
                      この端末に保存されているバンドのため、確認だけで消せます
                    </div>
                  ) : (
                    <>
                      <label className="f">{r.bandName} のパスワード</label>
                      <input
                        type="password"
                        placeholder="パスワードを入力"
                        value={deletePassword}
                        onChange={(e) => setDeletePassword(e.target.value)}
                      />
                    </>
                  )}
                  {error && <div className="err">{error}</div>}
                  <div className="delactions">
                    <button
                      className="dangerbtn"
                      disabled={busy}
                      onClick={() => doDelete([r.id])}
                    >
                      この枠だけ消す
                    </button>
                    {group.length > 1 && (
                      <button
                        className="dangerbtn"
                        disabled={busy}
                        onClick={() => doDelete(group.map((x) => x.id))}
                      >
                        まとめて全部消す
                      </button>
                    )}
                    <button
                      className="cancelbtn"
                      disabled={busy}
                      onClick={() => setDeleting(null)}
                    >
                      やめる
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}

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
            {error && !deleting && <div className="err">{error}</div>}
            <button className="submit" onClick={submit} disabled={busy}>
              {busy && !deleting ? "送信中…" : "＋ 予約を確定する"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
