import { useState } from "react";

// 時刻の範囲（開始〜終了）を選んで追加するフォーム。
// 追加先（毎週枠・臨時枠・ブロック）ごとに onAdd の中身が変わる。
// GAS 側で「何時ぴったり」の1時間枠に分割される。
interface Props {
  onAdd: (startHour: number, endHour: number) => Promise<void>;
}

function HourOptions() {
  return (
    <>
      {Array.from({ length: 24 }, (_, h) => (
        <option key={h} value={h}>
          {h}:00
        </option>
      ))}
    </>
  );
}

export default function RangeForm({ onAdd }: Props) {
  const [startHour, setStartHour] = useState(16);
  const [endHour, setEndHour] = useState(18);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    if (endHour <= startHour) {
      setError("終了は開始より後にしてください");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onAdd(startHour, endHour);
    } catch (e) {
      setError(e instanceof Error ? e.message : "追加に失敗しました");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rangeform">
      <select
        value={startHour}
        onChange={(e) => setStartHour(Number(e.target.value))}
        aria-label="開始時刻"
      >
        <HourOptions />
      </select>
      <span className="rangeto">〜</span>
      <select
        value={endHour}
        onChange={(e) => setEndHour(Number(e.target.value))}
        aria-label="終了時刻"
      >
        <HourOptions />
      </select>
      <button className="smallbtn" onClick={submit} disabled={busy}>
        {busy ? "追加中…" : "範囲で追加"}
      </button>
      {error && <div className="err">{error}</div>}
    </div>
  );
}
