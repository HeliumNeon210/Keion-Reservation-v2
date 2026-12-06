import { useEffect, useState } from "react";
import type { BandInfo, FeedbackEntry, HistoryAlert, HistoryEntry, NewsItem, SlotData } from "../types";
import type { AdminSession } from "../services/admin";
import { adminAction } from "../services/api";
import RangeForm from "./RangeForm";

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

interface Props {
  slotData: SlotData;
  // 履歴の記録に失敗したアラート（無ければ null）。一般ユーザーの画面には
  // 出さず、このパネル内でのみ警告する。
  historyAlert: HistoryAlert | null;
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

// 削除履歴の detail.removed の1件分（復元の入力）
interface RemovedItem {
  date: string;
  startTime: string;
  bandName: string;
  memberCount?: number;
  groupId?: string;
}

// 削除履歴の detail（JSON文字列）から、復元に使う removed 配列を取り出す。
// 形式が想定と違うエントリでは null を返し、復元ボタンを出さない（安全側）。
// 現在の削除履歴の removed は {date, startTime, bandName} のみだが、
// memberCount / groupId が含まれていればそれも拾う。
function parseRemoved(detail: string): RemovedItem[] | null {
  if (!detail) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(detail);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const removed = (parsed as { removed?: unknown }).removed;
  if (!Array.isArray(removed) || removed.length === 0) return null;
  const items: RemovedItem[] = [];
  for (const r of removed) {
    if (!r || typeof r !== "object") return null;
    const rec = r as Record<string, unknown>;
    if (typeof rec.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(rec.date))
      return null;
    if (
      typeof rec.startTime !== "string" ||
      !/^\d{2}:\d{2}$/.test(rec.startTime)
    )
      return null;
    if (typeof rec.bandName !== "string" || rec.bandName === "") return null;
    const item: RemovedItem = {
      date: rec.date,
      startTime: rec.startTime,
      bandName: rec.bandName,
    };
    if (typeof rec.memberCount === "number") item.memberCount = rec.memberCount;
    if (typeof rec.groupId === "string" && rec.groupId !== "")
      item.groupId = rec.groupId;
    items.push(item);
  }
  return items;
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

// 管理画面のパネル。
// 毎週枠の編集、バンドの一覧・パスワードリセット・削除、
// 管理者パスコードの変更、操作履歴と要望・報告の確認をここで行う。
// 管理者の日常操作はこのサイト上で完結し、シートやエディタは触らない。
// （その日の臨時枠・ブロックは日モーダル内の管理者セクションで扱う）
export default function AdminPanel({
  slotData,
  historyAlert,
  admin,
  onAction,
  onPasscodeChanged,
  onClose,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // アラートは props の historyAlert をそのまま表示する。
  // 手動で消すボタンは無く、履歴への書き写し（フラッシュ）が成功して
  // App 側の再取得で null に戻ったときにだけ表示が消える。
  const alert = historyAlert;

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
  // 復元の確認を表示している履歴エントリの index
  const [confirmRestore, setConfirmRestore] = useState<number | null>(null);

  const [newsList, setNewsList] = useState<NewsItem[] | null>(null);
  const [newsError, setNewsError] = useState("");
  const [newsTitle, setNewsTitle] = useState("");
  const [newsText, setNewsText] = useState("");
  const [newsOfficial, setNewsOfficial] = useState(false);
  const [newsImportant, setNewsImportant] = useState(false);
  const [newsExpires, setNewsExpires] = useState("");
  // 公式お知らせを消すときのサイト運営者パスコード（お知らせ id ごと）。
  // サイト運営者として入っている場合は入力欄を出さず、セッションの
  // パスコードを使うので、この state は管理者ロールでのみ使う。
  const [newsDelPasscodes, setNewsDelPasscodes] = useState<
    Record<string, string>
  >({});

  const creds = { adminPasscode: admin.passcode, adminName: admin.name };
  // ログイン時に決まった役割。サイト運営者は管理者の上位互換。
  const isSiteAdmin = admin.role === "siteAdmin";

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

  const loadNews = async () => {
    setNewsError("");
    try {
      const res = await adminAction<{ op: string; news: NewsItem[] }>(
        "listNews",
        {},
        creds
      );
      setNewsList(res.news ?? []);
    } catch (e) {
      setNewsError(e instanceof Error ? e.message : "お知らせを取得できませんでした");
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
    void loadNews();
    // 要望・報告はサイト運営者専用（GAS 側でも弾く）ので、管理者ロールでは取りに行かない
    if (isSiteAdmin) void loadFeedback();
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

  // 削除した予約の復元。成功したら履歴を取り直す
  // （データ本体の再取得は onAction 側で行われる）。
  const restore = async (items: RemovedItem[]) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await onAction("restoreReservations", { items });
      setConfirmRestore(null);
      setNotice("予約を復元しました");
      void loadHistory();
    } catch (e) {
      setError(e instanceof Error ? e.message : "復元に失敗しました");
    } finally {
      setBusy(false);
    }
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

  // お知らせの投稿。「サイト運営者」名義は、サイト運営者として
  // ログインしているときだけ選べる（役割はログイン時にパスコードで決定）。
  // GAS 側では従来どおりサイト運営者パスコードの照合が必須なので、
  // セッションのパスコード（＝サイト運営者パスコード）を一緒に送る。
  const postNews = async () => {
    if (newsText.trim() === "") {
      setError("お知らせの本文を入力してください");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await onAction("addNews", {
        title: newsTitle.trim(),
        text: newsText.trim(),
        official: newsOfficial,
        important: newsImportant,
        expiresAt: newsExpires,
        siteAdminPasscode: newsOfficial ? admin.passcode : "",
      });
      setNewsTitle("");
      setNewsText("");
      setNewsImportant(false);
      setNewsExpires("");
      setNotice("お知らせを投稿しました");
      void loadNews();
    } catch (e) {
      setError(e instanceof Error ? e.message : "お知らせの投稿に失敗しました");
    } finally {
      setBusy(false);
    }
  };

  // お知らせの削除。公式分はサイト運営者パスコードが必須（GAS 側でも照合）。
  // サイト運営者として入っている場合はセッションのパスコードを使い、
  // 入力は求めない。管理者ロールの場合は従来どおり入力欄で照合する。
  const deleteNews = async (item: NewsItem) => {
    if (item.official && !isSiteAdmin && !newsDelPasscodes[item.id]) {
      setError("公式のお知らせを消すにはサイト運営者パスコードが必要です");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await onAction("deleteNews", {
        id: item.id,
        siteAdminPasscode: item.official
          ? isSiteAdmin
            ? admin.passcode
            : newsDelPasscodes[item.id]
          : "",
      });
      setNotice("お知らせを削除しました");
      void loadNews();
    } catch (e) {
      setError(e instanceof Error ? e.message : "お知らせの削除に失敗しました");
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
        <h2>
          管理パネル
          {isSiteAdmin && (
            <span className="siteadminbadge">サイト運営者</span>
          )}
        </h2>
        <div className="msub">毎週枠・バンド・パスコード・お知らせ・履歴・要望の管理</div>

        {alert && (
          <div className="alertbox">
            <div className="alerttitle">
              履歴に記録できなかった操作があります
            </div>
            <div className="alertguide">
              操作自体はできていますが、記録の保存に失敗しています。この警告はここでは直せないので、そのままにしてサイト運営者に伝えてください
            </div>
            <div className="alertdetail">
              最終失敗：{alert.at}（{alert.action} / {alert.actor}）
              {alert.count > 1 && ` ・ これまでに${alert.count}回`}
            </div>
            {alert.error && (
              <div className="alertdetail">エラー：{alert.error}</div>
            )}
          </div>
        )}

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

        <div className="critbox">
        <div className="sect">
          バンド管理 <span className="critbadge">重要</span>
        </div>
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
        </div>

        <div className="critbox">
        <div className="sect">
          管理者パスコードの変更 <span className="critbadge">重要</span>
        </div>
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
        </div>

        <div className="sect">お知らせ</div>
        <label className="f">タイトル（任意・50字まで）</label>
        <input
          placeholder="タイトル（任意）"
          value={newsTitle}
          maxLength={50}
          onChange={(e) => setNewsTitle(e.target.value)}
        />
        <label className="f">本文（200字まで）</label>
        <textarea
          placeholder="お知らせの内容"
          value={newsText}
          maxLength={200}
          rows={3}
          onChange={(e) => setNewsText(e.target.value)}
        />
        <label className="f">名義</label>
        <div className="checks">
          <button
            type="button"
            className={"chk" + (!newsOfficial ? " on" : "")}
            onClick={() => setNewsOfficial(false)}
          >
            {admin.name}（自分の名前）
          </button>
          {isSiteAdmin && (
            <button
              type="button"
              className={"chk" + (newsOfficial ? " on" : "")}
              onClick={() => setNewsOfficial(true)}
            >
              サイト運営者
            </button>
          )}
        </div>
        {isSiteAdmin && (
          <div className="hint">
            サイト運営者として入っているので、「サイト運営者」名義でも投稿できます（パスコードの再入力は不要です）
          </div>
        )}
        <label className="checkline">
          <input
            type="checkbox"
            checked={newsImportant}
            onChange={(e) => setNewsImportant(e.target.checked)}
          />
          重要（開いたときにポップアップで表示）
        </label>
        <label className="f">掲載期限（任意）</label>
        <input
          type="date"
          value={newsExpires}
          onChange={(e) => setNewsExpires(e.target.value)}
        />
        <div className="delactions">
          <button className="smallbtn" disabled={busy} onClick={postNews}>
            投稿する
          </button>
        </div>
        <div className="hint">
          期限を過ぎたお知らせは自動で表示されなくなります。重要なお知らせは期限・削除までお知らせ欄の先頭に固定されます
        </div>

        {newsError ? (
          <div className="err">{newsError}</div>
        ) : newsList === null ? (
          <div className="hint">読み込み中…</div>
        ) : newsList.length === 0 ? (
          <div className="hint">お知らせはまだありません</div>
        ) : (
          <ul className="newsadminlist">
            {newsList.map((n) => (
              <li key={n.id} className="newsadminitem">
                <div className="newshead">
                  {n.important && <span className="newsbadge imp">重要</span>}
                  {n.official && (
                    <span className="newsbadge">サイト運営者</span>
                  )}
                  <span className="newsdate">{n.createdAt}</span>
                  {!n.official && (
                    <span className="newsauthor">{n.author}</span>
                  )}
                  {n.expiresAt && (
                    <span className="newsexpires">{n.expiresAt} まで</span>
                  )}
                </div>
                {n.title && <div className="newstitle">{n.title}</div>}
                <div className="newstext">{n.text}</div>
                <div className="delactions">
                  {n.official && !isSiteAdmin && (
                    <input
                      type="password"
                      className="newsdelpass"
                      placeholder="サイト運営者パスコード"
                      value={newsDelPasscodes[n.id] ?? ""}
                      onChange={(e) =>
                        setNewsDelPasscodes({
                          ...newsDelPasscodes,
                          [n.id]: e.target.value,
                        })
                      }
                    />
                  )}
                  <button
                    className="dangerbtn outline"
                    disabled={busy}
                    onClick={() => deleteNews(n)}
                  >
                    削除
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="sect">履歴（最新100件）</div>
        {historyError ? (
          <div className="err">{historyError}</div>
        ) : history === null ? (
          <div className="hint">読み込み中…</div>
        ) : history.length === 0 ? (
          <div className="hint">履歴はまだありません</div>
        ) : (
          <ul className="historylist">
            {history.map((h, i) => {
              const removed =
                h.action === "delete" ? parseRemoved(h.detail) : null;
              const summary = removed
                ? `${removed[0].date} ${removed[0].startTime} ${removed[0].bandName}` +
                  (removed.length > 1 ? ` ほか${removed.length - 1}件` : "")
                : "";
              return (
                <li key={i} className="historyitem">
                  <div className="historyhead">
                    <span className="historytime">{h.timestamp}</span>
                    <span className="historyaction">{h.action}</span>
                    <span className="historyactor">{h.actor}</span>
                  </div>
                  {h.detail && (
                    <div className="historydetail">{h.detail}</div>
                  )}
                  {removed &&
                    (confirmRestore === i ? (
                      <div className="delactions">
                        <span className="deltext">
                          {summary} を復元しますか？
                        </span>
                        <button
                          className="smallbtn"
                          disabled={busy}
                          onClick={() => void restore(removed)}
                        >
                          復元する
                        </button>
                        <button
                          className="cancelbtn"
                          disabled={busy}
                          onClick={() => setConfirmRestore(null)}
                        >
                          やめる
                        </button>
                      </div>
                    ) : (
                      <button
                        className="restorebtn"
                        disabled={busy}
                        onClick={() => setConfirmRestore(i)}
                      >
                        復元
                      </button>
                    ))}
                </li>
              );
            })}
          </ul>
        )}

        {isSiteAdmin && (
          <>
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
                        <span className="historyactor">
                          バンド名・名前・学年：{f.bandName}
                        </span>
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
          </>
        )}

        {notice && <div className="okmsg">{notice}</div>}
        {error && <div className="err">{error}</div>}
      </div>
    </div>
  );
}
