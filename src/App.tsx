import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Calendar from "./components/Calendar";
import DayModal from "./components/DayModal";
import AdminLogin from "./components/AdminLogin";
import AdminPanel from "./components/AdminPanel";
import NewsModal from "./components/NewsModal";
import NewsPopup from "./components/NewsPopup";
import {
  loadSeenNewsIds,
  markNewsSeen,
  markNewsSeenMany,
} from "./services/newsSeen";
import FeedbackModal from "./components/FeedbackModal";
import type { ApiData, FeedbackContext } from "./types";
import HelpModal from "./components/HelpModal";
import ThemeModal from "./components/ThemeModal";
import {
  addReservations,
  adminAction,
  deleteReservations,
  fetchData,
} from "./services/api";
import {
  loadSavedBand,
  saveBand,
  type SavedBand,
} from "./services/credentials";
import {
  clearAdminSession,
  loadAdminSession,
  saveAdminSession,
  type AdminSession,
} from "./services/admin";
import { toKey } from "./services/slots";
import { applyTheme, loadTheme, saveTheme } from "./services/theme";
import {
  loadViewMode,
  saveViewMode,
  type ViewMode,
} from "./services/viewMode";

function startOfWeek(d: Date): Date {
  const r = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  r.setDate(r.getDate() - r.getDay());
  return r;
}

function fmt(d: Date): string {
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export default function App() {
  const today = useMemo(() => new Date(), []);
  const [start, setStart] = useState<Date>(() => startOfWeek(today));
  const [selected, setSelected] = useState<Date | null>(null);
  const [data, setData] = useState<ApiData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [savedBand, setSavedBand] = useState<SavedBand | null>(() =>
    loadSavedBand()
  );
  const [admin, setAdmin] = useState<AdminSession | null>(() =>
    loadAdminSession()
  );
  const [showAdminLogin, setShowAdminLogin] = useState(false);
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  // お知らせの既読 id（この端末の localStorage）。ポップアップ判定と
  // ベルボタンの新着ドット判定に使う
  const [seenNews, setSeenNews] = useState<string[]>(() => loadSeenNewsIds());
  const [showNews, setShowNews] = useState(false);
  // 要望・報告フォーム。エラー報告から開くときは文脈を持たせる。
  const [showFeedback, setShowFeedback] = useState(false);
  const [feedbackContext, setFeedbackContext] =
    useState<FeedbackContext | null>(null);

  const openFeedback = (context: FeedbackContext | null) => {
    setFeedbackContext(context);
    setShowFeedback(true);
  };
  const [showHelp, setShowHelp] = useState(false);
  // テーマは端末ごとの設定（localStorage）。この端末の表示だけに効く
  const [theme, setTheme] = useState<string>(() => loadTheme());
  const [showTheme, setShowTheme] = useState(false);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const [isMobile, setIsMobile] = useState(
    () => window.matchMedia("(max-width: 560px)").matches
  );
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 560px)");
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  // 表示モードはスマホ・PC共通。既定は1週間で、ボタンで
  // カレンダー表示（4週間の表）に切り替えられる。選択は端末に保存する
  const [viewMode, setViewMode] = useState<ViewMode>(() => loadViewMode());
  const weeks = viewMode === "calendar" ? 4 : 1;
  // 1週間表示はスマホでは縦リスト、PCでは1行の表。
  // カレンダー表示はどちらも表（月カレンダー風）
  const layout = viewMode === "calendar" || !isMobile ? "grid" : "list";

  const toggleViewMode = () => {
    const next: ViewMode = viewMode === "week" ? "calendar" : "week";
    setViewMode(next);
    saveViewMode(next);
  };

  const reload = useCallback(async () => {
    const fresh = await fetchData();
    setData(fresh);
    setLoadError("");
  }, []);

  useEffect(() => {
    reload().catch((e) =>
      setLoadError(e instanceof Error ? e.message : "データの取得に失敗しました")
    );
  }, [reload]);

  const end = new Date(start);
  end.setDate(start.getDate() + weeks * 7 - 1);

  const shift = (weeks: number) => {
    const d = new Date(start);
    d.setDate(start.getDate() + weeks * 7);
    setStart(d);
  };

  const jumpTo = (value: string) => {
    if (!value) return;
    const [y, m, day] = value.split("-").map(Number);
    setStart(startOfWeek(new Date(y, m - 1, day)));
  };

  // 予約: API に送り、証明をこの端末に保存して、最新データを読み直す
  const book = async (
    date: Date,
    hours: number[],
    bandName: string,
    password: string,
    memberCount: number
  ) => {
    await addReservations({
      bandName,
      password,
      date: toKey(date),
      startHours: hours,
      memberCount,
    });
    const band: SavedBand = { bandName, password, memberCount };
    saveBand(band);
    setSavedBand(band);
    await reload();
    setSelected(null);
  };

  // 削除: API に送り、最新データを読み直す
  // （保存済みの証明は予約のときだけ更新する。他人の端末で消した場合に
  // 持ち主の保存バンドを上書きしないため）
  const remove = async (ids: string[], bandName: string, password: string) => {
    await deleteReservations({ ids, bandName, password });
    await reload();
    setSelected(null);
  };

  // テーマを選んだら即反映し、この端末に保存する
  const selectTheme = (id: string) => {
    setTheme(id);
    applyTheme(id);
    saveTheme(id);
    setShowTheme(false);
  };

  // 管理画面の出入り。パスコード・名前・役割（ログイン照合で決定）は
  // sessionStorage に保持する
  const enterAdmin = (session: AdminSession) => {
    saveAdminSession(session);
    setAdmin(session);
    setShowAdminLogin(false);
  };

  const exitAdmin = () => {
    clearAdminSession();
    setAdmin(null);
    setShowAdminPanel(false);
  };

  // パスコード変更が成功したら、保持しているセッションも新しい
  // パスコードに差し替える（以降の操作が古いパスコードで失敗しないように）。
  // ただしサイト運営者で入っている場合、セッションのパスコードは
  // サイト運営者パスコードなので、管理者パスコードの変更では差し替えない。
  const updatePasscode = (newPasscode: string) => {
    if (!admin) return;
    if (admin.role !== "admin") return;
    const session: AdminSession = { ...admin, passcode: newPasscode };
    saveAdminSession(session);
    setAdmin(session);
  };

  // 管理者操作: API に送り、最新データを読み直す（画面は閉じない）
  const runAdmin = async (op: string, params: Record<string, unknown>) => {
    if (!admin) throw new Error("管理画面に入っていません");
    await adminAction(op, params, {
      adminPasscode: admin.passcode,
      adminName: admin.name,
    });
    await reload();
  };

  // 未確認の重要なお知らせがあれば、一番新しいものをポップアップで出す。
  // ポップアップは「最初に目に入れる」ためだけのもので、確認した後も
  // お知らせ一覧（ベルボタン）からいつでも読み返せる。
  const popupNews = useMemo(() => {
    if (!data) return null;
    return (
      data.news.find((n) => n.important && !seenNews.includes(n.id)) ?? null
    );
  }, [data, seenNews]);

  const confirmNews = () => {
    if (!popupNews) return;
    markNewsSeen(popupNews.id);
    setSeenNews(loadSeenNewsIds());
  };

  // この端末でまだ見ていないお知らせがあるか（ベルボタンの新着ドット用）
  const hasUnseenNews = useMemo(() => {
    if (!data) return false;
    return data.news.some((n) => !seenNews.includes(n.id));
  }, [data, seenNews]);

  // お知らせ一覧を開く。開いた時点で全件を既読にし、新着ドットを消す
  const openNews = () => {
    if (data) {
      markNewsSeenMany(data.news.map((n) => n.id));
      setSeenNews(loadSeenNewsIds());
    }
    setShowNews(true);
  };

  // 管理者としての予約削除（バンドのパスワード不要、履歴には管理者名が残る）
  const removeAdmin = async (ids: string[]) => {
    if (!admin) throw new Error("管理画面に入っていません");
    await deleteReservations({
      ids,
      adminPasscode: admin.passcode,
      adminName: admin.name,
    });
    await reload();
    setSelected(null);
  };

  return (
    <div className="wrap">
      <div className="card">
        <div className="monthbar">
          <div className="navgroup">
            <button className="todaybtn" onClick={() => setStart(startOfWeek(today))}>
              今日
            </button>
            <button className="arrow" onClick={() => shift(-weeks)} aria-label="前へ">
              ‹
            </button>
            <button className="arrow" onClick={() => shift(weeks)} aria-label="次へ">
              ›
            </button>
          </div>
          <div
            className="m"
            onClick={() => dateInputRef.current?.showPicker()}
            title="日付を選んで移動"
          >
            {fmt(start)} 〜 {fmt(end)} <span className="caret">▾</span>
            <input
              ref={dateInputRef}
              type="date"
              className="hidden-date"
              onChange={(e) => jumpTo(e.target.value)}
            />
          </div>
          <div className="navspacer">
            <button
              className="bellbtn"
              onClick={openNews}
              aria-label="お知らせ"
              title="お知らせ"
            >
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
              {hasUnseenNews && <span className="belldot" />}
            </button>
            <button
              className="helpbtn"
              onClick={() => setShowHelp(true)}
              aria-label="使い方（ヘルプ）"
              title="使い方"
            >
              ？
            </button>
          </div>
        </div>
        <div className="viewbar">
          <button
            className="viewbtn"
            onClick={toggleViewMode}
            aria-pressed={viewMode === "calendar"}
            title={
              viewMode === "week"
                ? "4週間のカレンダー表示に切り替え"
                : "1週間表示に切り替え"
            }
          >
            {viewMode === "week" ? "カレンダー表示" : "1週間表示"}
          </button>
        </div>
        {data ? (
          <>
            <Calendar
              start={start}
              today={today}
              weeks={weeks}
              layout={layout}
              reservations={data.reservations}
              slotData={data.slotData}
              onSelectDay={setSelected}
            />
            <div className="legend">
              <span className="sw" />
              色がついている日は、空いている枠があります
            </div>
          </>
        ) : loadError ? (
          <div className="loadbox">
            <div className="err">{loadError}</div>
            <button
              className="retrybtn"
              onClick={() =>
                reload().catch((e) =>
                  setLoadError(
                    e instanceof Error ? e.message : "データの取得に失敗しました"
                  )
                )
              }
            >
              再試行
            </button>
            <button
              className="retrybtn"
              onClick={() =>
                openFeedback({
                  operation: "データの読み込み",
                  message: loadError,
                  at: new Date().toLocaleString("ja-JP"),
                  userAgent: navigator.userAgent,
                })
              }
            >
              管理者に報告する
            </button>
          </div>
        ) : (
          <div className="loadbox">読み込み中…</div>
        )}
      </div>

      <div className="footer">
        <button className="themelink" onClick={() => setShowTheme(true)}>
          <span className="themedot" />
          テーマ
        </button>
        {admin ? (
          <div className="adminbar">
            <span className="adminstate">
              管理画面：{admin.name}
              {admin.role === "siteAdmin" && (
                <span className="siteadminbadge">サイト運営者</span>
              )}
            </span>
            <button
              className="cancelbtn"
              onClick={() => openFeedback(null)}
            >
              要望・不具合報告
            </button>
            <button
              className="smallbtn"
              onClick={() => setShowAdminPanel(true)}
              disabled={!data}
            >
              管理パネル
            </button>
            <button className="cancelbtn" onClick={exitAdmin}>
              終了
            </button>
          </div>
        ) : (
          <>
            <button
              className="adminlink"
              onClick={() => openFeedback(null)}
            >
              要望・不具合報告
            </button>
            <button
              className="adminlink"
              onClick={() => setShowAdminLogin(true)}
            >
              管理
            </button>
          </>
        )}
      </div>

      {selected && data && (
        <DayModal
          date={selected}
          reservations={data.reservations}
          slotData={data.slotData}
          savedBand={savedBand}
          admin={admin}
          onClose={() => setSelected(null)}
          onBook={(hours, bandName, password, memberCount) =>
            book(selected, hours, bandName, password, memberCount)
          }
          onDelete={remove}
          onDeleteAdmin={removeAdmin}
          onAdminAction={runAdmin}
          onReportError={(ctx) => openFeedback(ctx)}
        />
      )}

      {showFeedback && (
        <FeedbackModal
          initialType={feedbackContext ? "不具合・エラー" : null}
          context={feedbackContext}
          savedBandName={savedBand?.bandName ?? ""}
          onClose={() => setShowFeedback(false)}
        />
      )}

      {showAdminLogin && (
        <AdminLogin
          onEnter={enterAdmin}
          onClose={() => setShowAdminLogin(false)}
        />
      )}

      {showHelp && <HelpModal onClose={() => setShowHelp(false)} />}

      {showAdminPanel && admin && data && (
        <AdminPanel
          slotData={data.slotData}
          historyAlert={data.historyAlert}
          admin={admin}
          onAction={runAdmin}
          onPasscodeChanged={updatePasscode}
          onClose={() => setShowAdminPanel(false)}
        />
      )}

      {showNews && (
        <NewsModal news={data?.news ?? []} onClose={() => setShowNews(false)} />
      )}
      {popupNews && <NewsPopup item={popupNews} onConfirm={confirmNews} />}
      {showTheme && (
        <ThemeModal
          current={theme}
          onSelect={selectTheme}
          onClose={() => setShowTheme(false)}
        />
      )}
    </div>
  );
}
