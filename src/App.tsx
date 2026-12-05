import { useEffect, useMemo, useRef, useState } from "react";
import Calendar from "./components/Calendar";
import DayModal from "./components/DayModal";
import type { Reservation } from "./types";
import { SAMPLE_RESERVATIONS } from "./services/sampleData";
import { toKey } from "./services/slots";

function startOfWeek(d: Date): Date {
  const r = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  r.setDate(r.getDate() - r.getDay());
  return r;
}

function fmt(d: Date): string {
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export default function App() {
  const today = useMemo(() => new Date(), []);
  const [start, setStart] = useState<Date>(() => startOfWeek(today));
  const [selected, setSelected] = useState<Date | null>(null);
  const [reservations, setReservations] =
    useState<Reservation[]>(SAMPLE_RESERVATIONS);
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
  const weeks = isMobile ? 2 : 4;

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

  const book = (date: Date, hours: number[], bandName: string, memberCount: number) => {
    const key = toKey(date);
    setReservations((prev) => [
      ...prev,
      ...hours.map((h) => ({
        id: `${key}-${h}-${Date.now()}`,
        date: key,
        startHour: h,
        bandName,
        memberCount,
      })),
    ]);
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
        <Calendar
          start={start}
          today={today}
          weeks={weeks}
          layout={isMobile ? "list" : "grid"}
          reservations={reservations}
          onSelectDay={setSelected}
        />
        <div className="legend">
          <span className="sw" />
          色がついている日は、空いている枠があります
        </div>
      </div>

      {selected && (
        <DayModal
          date={selected}
          reservations={reservations}
          onClose={() => setSelected(null)}
          onBook={(hours, bandName, memberCount) =>
            book(selected, hours, bandName, memberCount)
          }
        />
      )}
    </div>
  );
}
