import type { Reservation } from "../types";
import { slotsForDate, toKey } from "../services/slots";

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

interface Props {
  start: Date; // 表示開始日（日曜）
  today: Date;
  weeks: number; // 表示する週数（PC: 4、スマホ: 2）
  reservations: Reservation[];
  onSelectDay: (date: Date) => void;
}

export default function Calendar({ start, today, weeks, reservations, onSelectDay }: Props) {
  const days = Array.from({ length: weeks * 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
  const todayKey = toKey(today);

  return (
    <table className="cal">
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
              const slots = slotsForDate(d, reservations);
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
                  {slots.map((s) => (
                    <span
                      key={s.startHour}
                      className={
                        "ev " +
                        (s.reservation ? "booked" : "free") +
                        (s.extra ? " extra" : "")
                      }
                    >
                      {s.startHour}-{s.startHour + 1}{" "}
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
