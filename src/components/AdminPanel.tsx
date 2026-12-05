import { useEffect, useState } from "react";
import type { BandInfo, FeedbackEntry, HistoryEntry, SlotData } from "../types";
import type { AdminSession } from "../services/admin";
import { adminAction } from "../services/api";
import RangeForm from "./RangeForm";

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

interface Props {
  slotData: SlotData;
  admin: AdminSession;
  // 成功したら App 側で再取得する。失敗時は例外を投げる（文言は GAS のもの）。
  onAction: (op: string, params: Record<string, unknown>) => Promise<void>;
  // パスコード変更が成功したときに、保存済みセッションを新しいものへ更新する。
  onPasscodeChanged: (newPasscode: string) => void;
  onClose: () => void;
}

function hourStr(h: number): string {
  return `${String(h).padStart(2, "0")}:00`;
}

// エラー報告の文脈（JSON文字列）を、読める形の要約にする。
// パースできない場合はそのまま（短く）出す。
function contextSummary(raw: string): string {
  if (!raw) return "";
  try {
    const c = JSON.parse(raw) as Record<string, unknown>;
    const parts: string[] = [];
    if (c.operation) parts.push(`操作: ${String(c.operation)}`);
    if (c.message) parts.push(`エラー: ${String(c.message)}`);
    if (c.params) parts.push(String(c.params));
    if (c.at) parts.push(`発生: ${String(c.at)}`);
    if (c.userAgent) parts.push(`環境: ${String(c.userAgent)}`);
    return parts.length ? parts.join(" ／ ") : raw;
  } catch {
    return raw;
  }
}

// 管理者モード中に開くパネル。
// 毎週枠の編集、バンドの一覧・パスワードリセット・削除、
// 管理者パスコードの変更、操作履歴と要望・報告の確認をここで行う。
// 管理者の日常操作はこのサイト上で完結し、シートやエディタは触らない。
// （その日の臨時枠・ブロックは日モーダル内の管理者セクションで扱う）
export default function AdminPanel({
  slotData,
  admin,
  onAction,
  onPasscodeChanged,
  onClose,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [weekday, setWeekday] = useState(1);
  const [bandName, setBandName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [bands, setBands] = useState<BandInfo[] | null>(null);
  const [bandsError, setBandsError] = useState("");
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [historyError, setHistoryError] = useState("");
  const [feedback, setFeedback] = useState<FeedbackEntry[] | null>(null);
  const [feedbackError, setFeedbackError] = useState("");
  const [confirmDeleteFeedback, setConfirmDeleteFeedback] = useState("");
  const [nextPasscode, setNextPasscode] = useState("");
  const [confirmPasscode, setConfirmPasscode] = useState("");

  const creds = { adminPasscode: admin.passcode, adminName: admin.name };

  // パネルを開いたときにバンド一覧と履歴を取りに行く（読み取り専用なので
  // App 側の再取得とは別に、ここで直接 API を呼ぶ）。
  const loadBands = async () => {
    setBandsError("");
    try {
      const res = await adminAction<{ op: string; bands: BandInfo[] }>(
        "listBands",
        {},
        creds
      );
      setBands(res.bands ?? []);
    } catch (e) {
      setBandsError(e instanceof Error ? e.message : "バンド一覧を取得できませんでした");
    }
  };

  const loadHistory = async () => {
    setHistoryError("");
    try {
      const res = await adminAction<{ op: string; history: HistoryEntry[] }>(
        "getHistory",
        {},
        creds
      );
      setHistory(res.history ?? []);
    } catch (e) {
      setHistoryError(e instanceof Error ? e.message : "履歴を取得できませんでした");
    }
  };

  const loadFeedback = async () => {
    setFeedbackError("");
    try {
      const res = await adminAction<{ op: string; feedback: FeedbackEntry[] }>(
        "listFeedback",
        {},
        creds
      );
      setFeedback(res.feedback ?? []);
    } catch (e) {
      setFeedbackError(e instanceof Error ? e.message : "要望・報告を取得できませんでした");
    }
  };

  // 要望・報告の対応状況の切り替えと削除。終わったら一覧を取り直す。
  const setFeedbackStatus = async (entry: FeedbackEntry) => {
    const next = entry.status === "対応済み" ? "未対応" : "対応済み";
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await adminAction("setFeedbackStatus", { id: entry.id, status: next }, creds);
      setNotice("反映しました");
      void loadFeedback();
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作に失敗しました");
    } finally {
      setBusy(false);
    }
  };

  const deleteFeedbackItem = async (entry: FeedbackEntry) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await adminAction("deleteFeedback", { id: entry.id }, creds);
      setConfirmDeleteFeedback("");
      setNotice("削除しました");
      void loadFeedback();
    } catch (e) {
      setError(e instanceof Error ? e.message : "削除に失敗しました");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void loadBands();
    void loadHistory();
    void loadFeedback();
    // 開いたときの1回だけ取得する（creds はその時点のものを使う）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    void loadBands();
  };

  const deleteBand = async () => {
    if (bandName.trim() === "") {
      setError("バンド名を入力してください");
      return;
    }
    await run("deleteBand", { bandName: bandName.trim() });
    setConfirmDelete(false);
    void loadBands();
  };

  // パスコード変更。成功したら保存済みセッションも新しいパスコードに
  // 更新しないと、以降の操作が古いパスコードで送られて失敗する。
  const changePasscode = async () => {
    if (nextPasscode === "") {
      setError("新しいパスコードを入力してください");
      return;
    }
    if (nextPasscode !== confirmPasscode) {
      setError("新しいパスコードと確認入力が一致しません");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await onAction("changePasscode", { newPasscode: nextPasscode });
      onPasscodeChanged(nextPasscode);
      setNextPasscode("");
      setConfirmPasscode("");
      setNotice("パスコードを変更しました");
    } catch (e) {
      setError(e instanceof Error ? e.message : "パスコードの変更に失敗しました");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stage" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <button className="x" onClick={onClose} aria-label="閉じる">
          ×
        </button>
        <h2>管理パネル</h2>
        <div className="msub">毎週枠・バンド・パスコード・履歴・要望の管理</div>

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

        <div className="sect">バンド一覧</div>
        {bandsError ? (
          <div className="err">{bandsError}</div>
        ) : bands === null ? (
          <div className="hint">読み込み中…</div>
        ) : bands.length === 0 ? (
          <div className="hint">登録されているバンドはまだありません</div>
        ) : (
          <div className="bandtablewrap">
            <table className="bandtable">
              <thead>
                <tr>
                  <th>バンド名</th>
                  <th>パスワード</th>
                  <th>普段の人数</th>
                  <th>登録日</th>
                </tr>
              </thead>
              <tbody>
                {bands.map((b) => (
                  <tr key={b.bandName}>
                    <td>{b.bandName}</td>
                    <td>{b.password}</td>
                    <td>{b.memberCount === "" ? "—" : `${b.memberCount}人`}</td>
                    <td>{b.createdAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="hint">
          パスワードを忘れたバンドには、この一覧のパスワードを教えてください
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

        <div className="sect">管理者パスコードの変更</div>
        <label className="f">新しいパスコード</label>
        <input
          type="password"
          placeholder="新しい共有パスコード"
          value={nextPasscode}
          onChange={(e) => setNextPasscode(e.target.value)}
        />
        <label className="f">新しいパスコード（確認）</label>
        <input
          type="password"
          placeholder="もう一度入力"
          value={confirmPasscode}
          onChange={(e) => setConfirmPasscode(e.target.value)}
        />
        <div className="delactions">
          <button className="smallbtn" disabled={busy} onClick={changePasscode}>
            パスコードを変更
          </button>
        </div>
        <div className="hint">
          変更すると、他の管理者にも新しいパスコードを伝える必要があります（代替わりなどに）
        </div>

        <div className="sect">履歴（最新100件）</div>
        {historyError ? (
          <div className="err">{historyError}</div>
        ) : history === null ? (
          <div className="hint">読み込み中…</div>
        ) : history.length === 0 ? (
          <div className="hint">履歴はまだありません</div>
        ) : (
          <ul className="historylist">
            {history.map((h, i) => (
              <li key={i} className="historyitem">
                <div className="historyhead">
                  <span className="historytime">{h.timestamp}</span>
                  <span className="historyaction">{h.action}</span>
                  <span className="historyactor">{h.actor}</span>
                </div>
                {h.detail && <div className="historydetail">{h.detail}</div>}
              </li>
            ))}
          </ul>
        )}

        <div className="sect">要望・報告（最新100件）</div>
        {feedbackError ? (
          <div className="err">{feedbackError}</div>
        ) : feedback === null ? (
          <div className="hint">読み込み中…</div>
        ) : feedback.length === 0 ? (
          <div className="hint">要望・報告はまだありません</div>
        ) : (
          <ul className="historylist">
            {feedback.map((f) => (
              <li key={f.id} className="historyitem">
                <div className="historyhead">
                  <span className="historytime">{f.createdAt}</span>
                  <span className="historyaction">{f.type}</span>
                  <span
                    className={
                      "fbstatus" + (f.status === "対応済み" ? " done" : "")
                    }
                  >
                    {f.status}
                  </span>
                  {f.bandName && (
                    <span className="historyactor">{f.bandName}</span>
                  )}
                </div>
                <div className="fbbody">{f.body}</div>
                {f.context && (
                  <div className="historydetail">
                    {contextSummary(f.context)}
                  </div>
                )}
                <div className="delactions">
                  <button
                    className="smallbtn"
                    disabled={busy}
                    onClick={() => setFeedbackStatus(f)}
                  >
                    {f.status === "対応済み"
                      ? "未対応に戻す"
                      : "対応済みにする"}
                  </button>
                  {confirmDeleteFeedback === f.id ? (
                    <>
                      <span className="deltext">この報告を削除しますか？</span>
                      <button
                        className="dangerbtn"
                        disabled={busy}
                        onClick={() => deleteFeedbackItem(f)}
                      >
                        削除する
                      </button>
                      <button
                        className="cancelbtn"
                        disabled={busy}
                        onClick={() => setConfirmDeleteFeedback("")}
                      >
                        やめる
                      </button>
                    </>
                  ) : (
                    <button
                      className="dangerbtn outline"
                      disabled={busy}
                      onClick={() => setConfirmDeleteFeedback(f.id)}
                    >
                      削除
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        {notice && <div className="okmsg">{notice}</div>}
        {error && <div className="err">{error}</div>}
      </div>
    </div>
  );
}
