import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Calendar from "./components/Calendar";
import DayModal from "./components/DayModal";
import type { ApiData } from "./types";
import { addReservations, deleteReservations, fetchData } from "./services/api";
import {
  loadSavedBand,
  saveBand,
  type SavedBand,
} from "./services/credentials";
import { toKey } from "./services/slots";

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
  const weeks = isMobile ? 1 : 4;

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
          <div className="navspacer" />
        </div>
        {data ? (
          <>
            <Calendar
              start={start}
              today={today}
              weeks={weeks}
              layout={isMobile ? "list" : "grid"}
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
          </div>
        ) : (
          <div className="loadbox">読み込み中…</div>
        )}
      </div>

      {selected && data && (
        <DayModal
          date={selected}
          reservations={data.reservations}
          slotData={data.slotData}
          savedBand={savedBand}
          onClose={() => setSelected(null)}
          onBook={(hours, bandName, password, memberCount) =>
            book(selected, hours, bandName, password, memberCount)
          }
          onDelete={remove}
        />
      )}
    </div>
  );
}
