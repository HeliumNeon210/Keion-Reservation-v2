import { useState } from "react";
import type { SlotData } from "../types";
import RangeForm from "./RangeForm";

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

interface Props {
  slotData: SlotData;
  // 成功したら App 側で再取得する。失敗時は例外を投げる（文言は GAS のもの）。
  onAction: (op: string, params: Record<string, unknown>) => Promise<void>;
  onClose: () => void;
}

function hourStr(h: number): string {
  return `${String(h).padStart(2, "0")}:00`;
}

// 管理者モード中に開くパネル。
// 毎週枠の編集と、バンドのパスワードリセット・削除をここで行う。
// （その日の臨時枠・ブロックは日モーダル内の管理者セクションで扱う）
export default function AdminPanel({ slotData, onAction, onClose }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [weekday, setWeekday] = useState(1);
  const [bandName, setBandName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  // パネルを開いたままにする操作用。成功・失敗をパネル内に表示する。
  const run = async (op: string, params: Record<string, unknown>) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await onAction(op, params);
      setNotice("反映しました");
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作に失敗しました");
    } finally {
      setBusy(false);
    }
  };

  const resetPassword = async () => {
    if (bandName.trim() === "" || newPassword === "") {
      setError("バンド名と新しいパスワードを入力してください");
      return;
    }
    await run("resetBandPassword", {
      bandName: bandName.trim(),
      newPassword,
    });
    setNewPassword("");
  };

  const deleteBand = async () => {
    if (bandName.trim() === "") {
      setError("バンド名を入力してください");
      return;
    }
    await run("deleteBand", { bandName: bandName.trim() });
    setConfirmDelete(false);
  };

  return (
    <div className="stage" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <button className="x" onClick={onClose} aria-label="閉じる">
          ×
        </button>
        <h2>管理パネル</h2>
        <div className="msub">毎週枠とバンドの管理</div>

        <div className="sect">毎週枠</div>
        {WEEKDAYS.map((label, wd) => {
          const hours = [...(slotData.weekly.get(wd) ?? [])].sort(
            (a, b) => a - b
          );
          if (hours.length === 0) return null;
          return (
            <div key={wd} className="adminrow">
              <div className="adminrow-label">{label}曜日</div>
              <div className="adminchips">
                {hours.map((h) => (
                  <span key={h} className="adminchip">
                    {h}:00
                    <button
                      className="chipx"
                      disabled={busy}
                      aria-label={`${label}曜日 ${h}:00 の毎週枠を削除`}
                      onClick={() =>
                        run("removeWeekly", {
                          weekday: wd,
                          startTime: hourStr(h),
                        })
                      }
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
          );
        })}
        <div className="rangewrap">
          <select
            value={weekday}
            onChange={(e) => setWeekday(Number(e.target.value))}
            aria-label="曜日"
          >
            {WEEKDAYS.map((label, wd) => (
              <option key={wd} value={wd}>
                {label}曜日
              </option>
            ))}
          </select>
          <RangeForm
            onAdd={(startHour, endHour) =>
              onAction("addWeeklyRange", { weekday, startHour, endHour })
            }
          />
        </div>

        <div className="sect">バンド管理</div>
        <label className="f">バンド名</label>
        <input
          type="text"
          placeholder="対象のバンド名を入力"
          value={bandName}
          onChange={(e) => {
            setBandName(e.target.value);
            setConfirmDelete(false);
          }}
        />
        <label className="f">新しいパスワード（リセット用）</label>
        <input
          type="password"
          placeholder="リセット後のパスワード"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
        />
        <div className="delactions">
          <button
            className="smallbtn"
            disabled={busy}
            onClick={resetPassword}
          >
            パスワードをリセット
          </button>
          {confirmDelete ? (
            <>
              <span className="deltext">
                「{bandName.trim()}」を削除しますか？
              </span>
              <button
                className="dangerbtn"
                disabled={busy}
                onClick={deleteBand}
              >
                削除する
              </button>
              <button
                className="cancelbtn"
                disabled={busy}
                onClick={() => setConfirmDelete(false)}
              >
                やめる
              </button>
            </>
          ) : (
            <button
              className="dangerbtn outline"
              disabled={busy}
              onClick={() => {
                if (bandName.trim() === "") {
                  setError("バンド名を入力してください");
                  return;
                }
                setError("");
                setConfirmDelete(true);
              }}
            >
              バンドを削除
            </button>
          )}
        </div>
        <div className="hint">
          バンドを削除しても、そのバンドの予約は残ります（予約の削除はカレンダーから行ってください）
        </div>

        {notice && <div className="okmsg">{notice}</div>}
        {error && <div className="err">{error}</div>}
      </div>
    </div>
  );
}
