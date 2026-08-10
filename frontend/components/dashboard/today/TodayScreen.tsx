"use client";

import { useMemo, useState } from "react";

import {
  DEMO_BOOKINGS_TODAY,
  DEMO_MONTH_DAY_META,
  buildTimeline,
} from "@/components/dashboard/mock/demo-data";
import { BookingFab } from "@/components/dashboard/today/BookingFab";
import { DateHeader } from "@/components/dashboard/today/DateHeader";
import { DayTimeline } from "@/components/dashboard/today/DayTimeline";
import { MonthCalendar } from "@/components/dashboard/today/MonthCalendar";
import {
  WeekStrip,
  buildWeekStrip,
} from "@/components/dashboard/today/WeekStrip";

function startOfDay(date = new Date()) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function TodayScreen() {
  const [selectedDate, setSelectedDate] = useState(() => startOfDay());
  const [viewMonth, setViewMonth] = useState(() => startOfMonth(new Date()));
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const today = useMemo(() => startOfDay(), []);
  const isToday = selectedDate.getTime() === today.getTime();

  const weekDays = useMemo(
    () => buildWeekStrip(selectedDate),
    [selectedDate],
  );
  const timeline = useMemo(() => buildTimeline(DEMO_BOOKINGS_TODAY), []);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 1800);
  }

  function jumpToday() {
    const next = startOfDay();
    setSelectedDate(next);
    setViewMonth(startOfMonth(next));
  }

  return (
    <div className="sp-screen sp-screen-today">
      <div className="sp-today-sticky">
        <DateHeader
          date={selectedDate}
          calendarOpen={calendarOpen}
          isToday={isToday}
          onToggleCalendar={() => setCalendarOpen((open) => !open)}
          onJumpToday={jumpToday}
        />

        {calendarOpen ? (
          <MonthCalendar
            month={viewMonth}
            selected={selectedDate}
            dayMeta={DEMO_MONTH_DAY_META}
            onMonthChange={setViewMonth}
            onSelect={(date) => {
              const next = startOfDay(date);
              setSelectedDate(next);
              setViewMonth(startOfMonth(next));
            }}
          />
        ) : (
          <WeekStrip
            days={weekDays}
            onSelect={(date) => {
              const next = startOfDay(date);
              setSelectedDate(next);
              setViewMonth(startOfMonth(next));
            }}
          />
        )}
      </div>

      <div className="sp-today-scroll">
        <DayTimeline
          items={timeline}
          nowMin={isToday ? 11 * 60 + 40 : null}
          onBookingClick={(booking) =>
            flash(`Booking detail · ${booking.clientName} (soon)`)
          }
          onGapClick={(startMin) =>
            flash(`Quick book at ${Math.floor(startMin / 60)}:00 (soon)`)
          }
        />
      </div>

      <BookingFab onClick={() => flash("Quick booking modal (soon)")} />

      {toast ? (
        <div className="sp-toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
