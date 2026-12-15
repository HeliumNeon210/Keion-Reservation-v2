import type { Reservation, SlotData } from "../types";
import { displayItems, slotsForDate, toKey } from "../services/slots";

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

interface Props {
  start: Date; // 表示開始日（日曜）
  today: Date;
  weeks: number; // 表示する週数（1週間表示: 1、カレンダー表示: 4）
  layout: "grid" | "list"; // 表（カレンダー風）/ 縦リスト（スマホの1週間表示）
  reservations: Reservation[];
  slotData: SlotData;
  onSelectDay: (date: Date) => void;
}

export default function Calendar({ start, today, weeks, layout, reservations, slotData, onSelectDay }: Props) {
  const days = Array.from({ length: weeks * 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
  const todayKey = toKey(today);

  if (layout === "list") {
    return (
      <div className="daylist">
        {days.map((d) => {
          const slots = slotsForDate(d, reservations, slotData);
          const hasFree = slots.some((s) => !s.reservation);
          const isToday = toKey(d) === todayKey;
          const wd = WEEKDAYS[d.getDay()];
          if (slots.length === 0) {
            return (
              <div key={toKey(d)} className="dayrow noslot" onClick={() => onSelectDay(d)}>
                <span className="dayhead">
                  {d.getMonth() + 1}/{d.getDate()} ({wd})
                  {isToday && <span className="todaybadge">今日</span>}
                </span>
                <span className="none">枠なし</span>
              </div>
            );
          }
          return (
            <div
              key={toKey(d)}
              className={"dayrow" + (hasFree ? " freeday" : "")}
              onClick={() => onSelectDay(d)}
            >
              <div className="dayhead">
                {d.getMonth() + 1}/{d.getDate()} ({wd})
                {isToday && <span className="todaybadge">今日</span>}
              </div>
              {displayItems(slots).map((s) => (
                <span
                  key={s.startHour}
                  className={
                    "ev big " + (s.reservation ? "booked" : "free") + (s.extra ? " extra" : "")
                  }
                >
                  {s.startHour}:00〜{s.endHour}:00{" "}
                  {s.reservation ? s.reservation.bandName : "空き"}
                </span>
              ))}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <table className={"cal" + (weeks === 1 ? " oneweek" : "")}>
      <thead>
        <tr>
          {WEEKDAYS.map((w, i) => (
            <th key={w} className={i === 0 ? "sun" : i === 6 ? "sat" : ""}>
              {w}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: weeks }, (_, week) => (
          <tr key={week}>
            {days.slice(week * 7, week * 7 + 7).map((d) => {
              const slots = slotsForDate(d, reservations, slotData);
              const hasFree = slots.some((s) => !s.reservation);
              const isToday = toKey(d) === todayKey;
              return (
                <td
                  key={toKey(d)}
                  className={hasFree ? "freeday" : ""}
                  onClick={() => onSelectDay(d)}
                >
                  {isToday ? (
                    <span className="today">{d.getDate()}</span>
                  ) : (
                    <span className="dnum">{d.getDate()}</span>
                  )}
                  {slots.length === 0 && <span className="none">枠なし</span>}
                  {displayItems(slots).map((s) => (
                    <span
                      key={s.startHour}
                      className={
                        "ev " +
                        (s.reservation ? "booked" : "free") +
                        (s.extra ? " extra" : "")
                      }
                    >
                      {s.startHour}-{s.endHour}{" "}
                      {s.reservation ? s.reservation.bandName : "空き"}
                    </span>
                  ))}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
