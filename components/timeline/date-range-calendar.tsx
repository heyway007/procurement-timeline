"use client";

import { useRef, useState, type PointerEvent } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faChevronLeft, faChevronRight } from "@fortawesome/free-solid-svg-icons";
import clsx from "clsx";
import { addWorkingDays, countWorkingDayAdditions, isWorkingDay } from "@/lib/schedule/date";
import { buildMonthCalendar, formatThaiDate, formatThaiDateWithWeekday, formatThaiMonthYear, shiftCalendarMonth } from "@/lib/ui/date-format";

type Range = {
  start: string;
  end: string;
  days: number;
};

type DragSelection = {
  pointerId: number;
  start: string;
  lastDate: string;
  moved: boolean;
  range: Range | null;
};

type DateRangeCalendarProps = {
  start: string;
  end: string;
  days: number;
  month: string;
  holidays: ReadonlySet<string>;
  minDate?: string;
  minimumDays: number;
  maximumDays?: number;
  defaultDaysOnStart: number;
  loading: boolean;
  onChange: (start: string, days: number) => void;
  onMonthChange: (month: string) => void;
};

const WEEKDAYS = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];

function calendarDay(target: EventTarget | null, calendar: HTMLElement): HTMLButtonElement | undefined {
  const button = target instanceof Element ? target.closest<HTMLButtonElement>("button[data-range-date]") : null;
  return button && calendar.contains(button) ? button : undefined;
}

function dayAtPointer(event: PointerEvent<HTMLDivElement>): string | undefined {
  const target = document.elementFromPoint?.(event.clientX, event.clientY) ?? event.target;
  return calendarDay(target, event.currentTarget)?.dataset.rangeDate;
}

export function DateRangeCalendar({
  start,
  end,
  days,
  month,
  holidays,
  minDate,
  minimumDays,
  maximumDays,
  defaultDaysOnStart,
  loading,
  onChange,
  onMonthChange,
}: DateRangeCalendarProps) {
  const [anchor, setAnchor] = useState<string | null>(null);
  const [preview, setPreview] = useState<Range | null>(null);
  const [message, setMessage] = useState("");
  const drag = useRef<DragSelection | null>(null);
  const displayed = preview ?? { start, end, days };
  const months = [month, shiftCalendarMonth(month, 1)];
  const firstEnd = anchor && addWorkingDays(anchor, minimumDays - 1, holidays);
  const lastEnd = anchor && maximumDays !== undefined
    ? addWorkingDays(anchor, maximumDays - 1, holidays)
    : undefined;

  function canSelectDate(date: string): boolean {
    return (!minDate || date >= minDate) && isWorkingDay(date, holidays);
  }

  function rangeBetween(first: string, last: string): Range | null {
    const rangeStart = first < last ? first : last;
    const rangeEnd = first < last ? last : first;
    if (!canSelectDate(rangeStart) || !canSelectDate(rangeEnd)) return null;
    const workingDays = countWorkingDayAdditions(rangeStart, rangeEnd, holidays, true) + 1;
    return workingDays >= minimumDays && (maximumDays === undefined || workingDays <= maximumDays)
      ? { start: rangeStart, end: rangeEnd, days: workingDays }
      : null;
  }

  function acceptRange(range: Range) {
    setAnchor(null);
    setPreview(null);
    setMessage("");
    onChange(range.start, range.days);
  }

  function selectDate(date: string) {
    if (loading || !canSelectDate(date)) return;
    setPreview(null);
    setMessage("");
    if (anchor && date > anchor) {
      const range = rangeBetween(anchor, date);
      if (range) acceptRange(range);
      return;
    }
    if (date === anchor) {
      setAnchor(null);
      return;
    }
    onChange(date, defaultDaysOnStart);
    setAnchor(date);
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (loading || event.button !== 0 || drag.current) return;
    const button = calendarDay(event.target, event.currentTarget);
    const date = button?.dataset.rangeDate;
    if (!button || !date || button.disabled) return;
    drag.current = { pointerId: event.pointerId, start: date, lastDate: date, moved: false, range: null };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const date = dayAtPointer(event);
    const session = drag.current;
    if (session && session.pointerId === event.pointerId) {
      if (!date || date === session.lastDate) return;
      session.lastDate = date;
      session.moved = true;
      const range = rangeBetween(session.start, date);
      if (range) {
        session.range = range;
        setPreview(range);
      }
      return;
    }
    if (anchor && event.pointerType === "mouse") {
      setPreview(date && date > anchor ? rangeBetween(anchor, date) : null);
    }
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    const session = drag.current;
    if (!session || session.pointerId !== event.pointerId) return;
    drag.current = null;
    const date = dayAtPointer(event);
    setPreview(null);
    if (session.moved || (date && date !== session.start)) {
      const range = (date && rangeBetween(session.start, date)) || session.range;
      if (range) {
        acceptRange(range);
      } else {
        setMessage(maximumDays === undefined
          ? "กรุณาเลือกวันทำการ"
          : `เลือกช่วงได้ ${minimumDays}–${maximumDays} วันทำการ`);
      }
    } else if (date === session.start) {
      selectDate(date);
    }
  }

  function cancelDrag() {
    drag.current = null;
    setPreview(null);
  }

  function selectEndpoint(endpoint: "start" | "end") {
    setAnchor(endpoint === "end" ? start : null);
    setPreview(null);
    setMessage("");
    onMonthChange(`${start.slice(0, 7)}-01`);
  }

  function changeMonth(amount: number) {
    setPreview(null);
    onMonthChange(shiftCalendarMonth(month, amount));
  }

  return (
    <div role="group" aria-label="ปฏิทินเลือกช่วงวันที่" className="mt-4 space-y-4">
      <div className="grid grid-cols-2 gap-2">
        {(["start", "end"] as const).map((endpoint) => {
          const active = endpoint === (anchor ? "end" : "start");
          return (
            <button
              key={endpoint}
              type="button"
              aria-pressed={active}
              className={clsx(
                "min-w-0 rounded-xl border px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-indigo-600",
                active ? "border-indigo-500 bg-indigo-50" : "border-slate-200 hover:border-indigo-300",
              )}
              onClick={() => selectEndpoint(endpoint)}
            >
              <span className="block text-xs text-slate-500">{endpoint === "start" ? "วันที่เริ่มต้น" : "วันที่สิ้นสุด"}</span>
              <strong className="mt-0.5 block text-base font-semibold text-slate-900">{formatThaiDate(displayed[endpoint])}</strong>
            </button>
          );
        })}
      </div>
      <div className="rounded-xl border border-slate-200 px-2 py-3 sm:px-4">
        <div className="mb-2 flex items-center gap-2">
          <button type="button" aria-label="เดือนก่อนหน้า" className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 focus-visible:outline-2" onClick={() => changeMonth(-1)}>
            <FontAwesomeIcon icon={faChevronLeft} aria-hidden="true" />
          </button>
          <div className="grid min-w-0 flex-1 text-center text-sm font-semibold text-slate-900 sm:grid-cols-2 sm:gap-4 sm:text-base">
            {months.map((visibleMonth, index) => <span key={visibleMonth} className={index === 1 ? "hidden sm:block" : ""}>{formatThaiMonthYear(visibleMonth)}</span>)}
          </div>
          <button type="button" aria-label="เดือนถัดไป" className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 focus-visible:outline-2" onClick={() => changeMonth(1)}>
            <FontAwesomeIcon icon={faChevronRight} aria-hidden="true" />
          </button>
        </div>
        <div
          className="grid touch-none select-none gap-4 sm:grid-cols-2 sm:gap-6"
          data-testid="date-range-calendar-days"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={cancelDrag}
          onLostPointerCapture={(event) => { if (event.target === event.currentTarget) cancelDrag(); }}
          onPointerLeave={() => { if (!drag.current) setPreview(null); }}
        >
          {months.map((visibleMonth, monthIndex) => (
            <div key={visibleMonth} role="group" aria-label={formatThaiMonthYear(visibleMonth)} className={monthIndex === 1 ? "hidden sm:block" : ""}>
              <div className="mb-1 grid grid-cols-7 text-center text-xs text-slate-500">
                {WEEKDAYS.map((weekday) => <span key={weekday} className="py-2">{weekday}</span>)}
              </div>
              <div className="grid grid-cols-7 gap-y-1">
                {buildMonthCalendar(visibleMonth).map((day) => {
                  if (!day.inMonth && monthIndex === 1) return <span key={day.iso} aria-hidden="true" />;
                  const workingDay = isWorkingDay(day.iso, holidays);
                  const inRange = displayed.start <= day.iso && day.iso <= displayed.end;
                  const isStart = displayed.start === day.iso;
                  const isEnd = displayed.end === day.iso;
                  const endpoint = isStart || isEnd;
                  const endCandidate = Boolean(firstEnd && day.iso >= firstEnd &&
                    (lastEnd === undefined || day.iso <= lastEnd) && workingDay);
                  const disabled = loading || !canSelectDate(day.iso) || Boolean(anchor && day.iso > anchor && !endCandidate);
                  return (
                    <button
                      key={day.iso}
                      type="button"
                      data-range-date={day.iso}
                      aria-label={`${formatThaiDateWithWeekday(day.iso)}${workingDay ? "" : " (วันหยุด)"}`}
                      aria-pressed={inRange}
                      disabled={disabled}
                      className={clsx(
                        "relative flex h-10 w-full items-center justify-center text-sm focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:cursor-default",
                        !day.inMonth && "sm:invisible",
                        inRange && "bg-indigo-100",
                        isStart && "rounded-l-full",
                        isEnd && "rounded-r-full",
                      )}
                      onClick={(event) => { if (event.detail === 0) selectDate(day.iso); }}
                    >
                      <span className={clsx(
                        "grid size-9 place-items-center rounded-full",
                        endpoint ? "bg-indigo-700 font-semibold text-white" :
                          disabled ? (workingDay ? "text-slate-300" : "text-slate-400 line-through") :
                            inRange ? "font-medium text-indigo-800" :
                              day.inMonth ? "text-slate-700" : "text-slate-400",
                        !disabled && !endpoint && "hover:bg-indigo-200",
                        endCandidate && !endpoint && "ring-1 ring-inset ring-indigo-300",
                      )}>{day.day}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500 sm:text-sm">{loading ? "กำลังโหลดวันหยุด..." : "คลิกวันเริ่มต้นและวันสิ้นสุด หรือลากเลือกช่วงวันที่"}</p>
        <p aria-live="polite" className="rounded-full bg-indigo-100 px-3 py-1 text-sm font-semibold text-indigo-800">{displayed.days} วันทำการ</p>
      </div>
      {message ? <p role="status" className="text-sm text-rose-700">{message}</p> : null}
    </div>
  );
}
