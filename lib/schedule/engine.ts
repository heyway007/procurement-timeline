import {
  addWorkingDays,
  countWorkingDayAdditions,
  isWorkingDay,
} from "./date";
import type {
  ScheduledMilestone,
  ScheduledTimeline,
  ScheduleOptions,
  TemplateStep,
} from "./types";
import {
  DEFAULT_OFFER_PERIOD_WORKING_DAYS,
  DOCUMENT_REVIEW_WINDOW_WORKING_DAYS,
  isActivityRangeMilestone,
  isNegotiationMilestone,
  isOfferPeriodMilestone,
  isOfferPeriodWorkingDays,
  isPresentMilestone,
  isSelectableDocumentReviewMilestone,
  isSelectableNegotiationMilestone,
  isSingleDaySelectableMilestone,
  MAX_OFFER_PERIOD_WORKING_DAYS,
  MIN_OFFER_PERIOD_WORKING_DAYS,
  NEGOTIATION_WINDOW_WORKING_DAYS,
  PRESENT_WINDOW_WORKING_DAYS,
} from "./milestone-kind";

const SELECTED_DAY_WORKING_DAYS_TO_NEXT = 1;

type MilestoneDateEdit = {
  original: ScheduledTimeline;
  index: number;
  endDate?: string;
};

export function buildTimeline(
  template: TemplateStep[],
  startDate: string,
  holidays: ReadonlySet<string>,
): ScheduledTimeline {
  if (template.length === 0) {
    throw new Error("TEMPLATE_EMPTY");
  }
  if (!isWorkingDay(startDate, holidays)) {
    throw new Error("START_DATE_MUST_BE_WORKING_DAY");
  }

  const milestones: ScheduledMilestone[] = template.map((step, index) => ({
    order: step.order,
    label: step.label,
    workingDaysToNext: step.workingDaysToNext,
    bidSubmissionTimeSlot: step.bidSubmissionTimeSlot,
    scheduledDate: index === 0 ? startDate : "",
    isDateManuallyAdjusted: false,
  }));

  for (let index = 1; index < milestones.length; index += 1) {
    const previous = milestones[index - 1];
    milestones[index].scheduledDate = addWorkingDays(
      previous.scheduledDate,
      previous.workingDaysToNext,
      holidays,
    );
  }

  const last = milestones[milestones.length - 1];
  return {
    milestones,
    processEndDate: addWorkingDays(
      last.scheduledDate,
      last.workingDaysToNext,
      holidays,
    ),
    isProcessEndManuallyAdjusted: false,
  };
}

export function adjustMilestone(
  timeline: ScheduledTimeline,
  order: number,
  newDate: string,
  holidays: ReadonlySet<string>,
  options: ScheduleOptions = {},
): ScheduledTimeline {
  const index = timeline.milestones.findIndex((item) => item.order === order);
  if (index < 0) {
    throw new Error("MILESTONE_NOT_FOUND");
  }
  if (!isWorkingDay(newDate, holidays)) {
    throw new Error("DATE_MUST_BE_WORKING_DAY");
  }
  const edited = timeline.milestones[index];
  const endDate = options.rangeEndDate ?? options.offerPeriodEndDate;
  const editedOfferPeriod = isOfferPeriodMilestone(edited.label);
  const editedActivityRange = isActivityRangeMilestone(edited.label);
  const offerPeriodEndDate = editedOfferPeriod ? endDate : undefined;
  let workingDaysToNext = edited.workingDaysToNext;
  if (endDate !== undefined) {
    if (!editedOfferPeriod && !editedActivityRange) throw new Error("DATE_RANGE_NOT_SUPPORTED");
    if (!isWorkingDay(endDate, holidays)) throw new Error("DATE_MUST_BE_WORKING_DAY");
    if (editedOfferPeriod) {
      if (
        endDate < addWorkingDays(newDate, MIN_OFFER_PERIOD_WORKING_DAYS - 1, holidays) ||
        endDate > addWorkingDays(newDate, MAX_OFFER_PERIOD_WORKING_DAYS - 1, holidays)
      ) {
        throw new Error("OFFER_PERIOD_OUT_OF_RANGE");
      }
    } else if (endDate < newDate) {
      throw new Error("DATE_RANGE_END_BEFORE_START");
    }
    workingDaysToNext = countWorkingDayAdditions(newDate, endDate, holidays, true) + 1;
  } else if (editedOfferPeriod && !isOfferPeriodWorkingDays(workingDaysToNext)) {
    workingDaysToNext = DEFAULT_OFFER_PERIOD_WORKING_DAYS;
  } else if (isSingleDaySelectableMilestone(edited)) {
    workingDaysToNext = SELECTED_DAY_WORKING_DAYS_TO_NEXT;
  }

  if (options.preserveManualDates) {
    if (index > 0) {
      countWorkingDayAdditions(
        timeline.milestones[index - 1].scheduledDate,
        newDate,
        holidays,
        options.allowSameDay,
      );
    }
    const milestones = timeline.milestones.map((item) => ({ ...item }));
    milestones[index].scheduledDate = newDate;
    milestones[index].isDateManuallyAdjusted = true;
    milestones[index].workingDaysToNext = workingDaysToNext;
    if (editedActivityRange && endDate !== undefined && !options.shiftConflictingDates) {
      const next = milestones[index + 1];
      const fixedNextDate = next?.isDateManuallyAdjusted
        ? next.scheduledDate
        : !next && timeline.isProcessEndManuallyAdjusted ? timeline.processEndDate : undefined;
      const earliestNextDate = options.allowSameDay
        ? endDate : addWorkingDays(endDate, 1, holidays);
      if (fixedNextDate && fixedNextDate < earliestNextDate) {
        throw new Error("MANUAL_DATE_CONFLICT");
      }
    }
    // Existing holiday conflicts must remain editable one anchor at a time.
    // The newly selected date was validated above; ordering stays mandatory.
    const recalculated = recalculateAnchors(
      { ...timeline, milestones },
      holidays,
      options,
      true,
      options.shiftConflictingDates ? { original: timeline, index, endDate } : undefined,
    );
    if (recalculated.kind === "conflict") {
      throw new Error("MANUAL_DATE_CONFLICT");
    }
    if (editedActivityRange && endDate !== undefined) {
      recalculated.timeline.milestones[index].workingDaysToNext = workingDaysToNext;
    }
    return validateOfferPeriodChange(timeline, recalculated.timeline, index, holidays, offerPeriodEndDate);
  }
  const milestones = timeline.milestones.map((item, cursor) => {
    const milestone = { ...item };
    if (cursor > index) {
      if (isSelectableDocumentReviewMilestone(item)) {
        milestone.workingDaysToNext = DOCUMENT_REVIEW_WINDOW_WORKING_DAYS;
      } else if (isSelectableNegotiationMilestone(item) ||
        (item.isDateManuallyAdjusted && isNegotiationMilestone(item.label))) {
        milestone.workingDaysToNext = options.negotiationWindowWorkingDays ?? NEGOTIATION_WINDOW_WORKING_DAYS;
      } else if (item.isDateManuallyAdjusted && isPresentMilestone(item.label)) {
        milestone.workingDaysToNext = options.presentWindowWorkingDays ?? PRESENT_WINDOW_WORKING_DAYS;
      }
    }
    return milestone;
  });
  if (index === 0) {
    if (editedOfferPeriod || (editedActivityRange && endDate !== undefined)) milestones[0].workingDaysToNext = workingDaysToNext;
    return validateOfferPeriodChange(timeline, buildTimeline(milestones, newDate, holidays), index, holidays, offerPeriodEndDate);
  }

  countWorkingDayAdditions(
    timeline.milestones[index - 1].scheduledDate,
    newDate,
    holidays,
    options.allowSameDay,
  );

  milestones[index].scheduledDate = newDate;
  milestones[index].isDateManuallyAdjusted = true;
  milestones[index].workingDaysToNext = workingDaysToNext;

  for (let cursor = index + 1; cursor < milestones.length; cursor += 1) {
    const previous = milestones[cursor - 1];
    milestones[cursor].scheduledDate = addWorkingDays(
      previous.scheduledDate,
      previous.workingDaysToNext,
      holidays,
    );
    milestones[cursor].isDateManuallyAdjusted = false;
  }

  const last = milestones[milestones.length - 1];
  return validateOfferPeriodChange(timeline, {
    milestones,
    processEndDate: addWorkingDays(
      last.scheduledDate,
      last.workingDaysToNext,
      holidays,
    ),
    isProcessEndManuallyAdjusted: false,
  }, index, holidays, offerPeriodEndDate);
}

function validateOfferPeriodChange(
  original: ScheduledTimeline,
  changed: ScheduledTimeline,
  editedIndex: number,
  holidays: ReadonlySet<string>,
  endDate?: string,
): ScheduledTimeline {
  const periodIndex = changed.milestones.findIndex((step) => isOfferPeriodMilestone(step.label));
  const period = changed.milestones[periodIndex];
  const next = changed.milestones[periodIndex + 1];
  if (!period || !next) return changed;

  const originalPeriod = original.milestones[periodIndex];
  const originalNext = original.milestones[periodIndex + 1];
  const editedPeriodOrBid = editedIndex === periodIndex || editedIndex === periodIndex + 1;
  if (!editedPeriodOrBid &&
    period.scheduledDate === originalPeriod.scheduledDate &&
    next.scheduledDate === originalNext.scheduledDate
  ) {
    return changed;
  }

  if (endDate !== undefined && next.scheduledDate !== addWorkingDays(endDate, 1, holidays)) {
    throw new Error("MANUAL_DATE_CONFLICT");
  }
  const days = countWorkingDayAdditions(period.scheduledDate, next.scheduledDate, holidays, true, true);
  if (!isOfferPeriodWorkingDays(days)) {
    // Existing schedules may have used a different window. Keep that duration
    // when an unrelated date edit merely shifts the old window.
    if (!editedPeriodOrBid && originalNext.scheduledDate >= originalPeriod.scheduledDate && days === countWorkingDayAdditions(
      originalPeriod.scheduledDate, originalNext.scheduledDate, holidays, true, true,
    )) {
      return changed;
    }
    throw new Error("OFFER_PERIOD_OUT_OF_RANGE");
  }

  period.workingDaysToNext = days;
  return changed;
}

export function adjustProcessEnd(
  timeline: ScheduledTimeline,
  newDate: string,
  holidays: ReadonlySet<string>,
  options: ScheduleOptions = {},
): ScheduledTimeline {
  const last = timeline.milestones[timeline.milestones.length - 1];
  const duration = countWorkingDayAdditions(last.scheduledDate, newDate, holidays, options.allowSameDay);
  return {
    ...timeline,
    milestones: options.allowSameDay
      ? timeline.milestones.map((item) => item === last ? { ...item, workingDaysToNext: duration } : { ...item })
      : timeline.milestones,
    processEndDate: newDate,
    isProcessEndManuallyAdjusted: true,
  };
}

export function recalculateWithManualAnchors(
  timeline: ScheduledTimeline,
  holidays: ReadonlySet<string>,
  options: ScheduleOptions = {},
):
  | { kind: "ok"; timeline: ScheduledTimeline }
  | { kind: "conflict"; order: number | "process-end" } {
  return recalculateAnchors(timeline, holidays, options);
}

function resolveFollowingDate(
  previous: ScheduledMilestone,
  previousIndex: number,
  savedDate: string,
  edit: MilestoneDateEdit,
  holidays: ReadonlySet<string>,
  allowSameDay: boolean,
): string {
  const previousWasEdited = previousIndex === edit.index;
  const originalPreviousDate = edit.original.milestones[previousIndex].scheduledDate;
  const previousMoved = previous.scheduledDate !== originalPreviousDate;
  const endDate = previousWasEdited ? edit.endDate : undefined;
  const inOrder = savedDate > previous.scheduledDate ||
    (allowSameDay && savedDate === previous.scheduledDate);

  if ((previousWasEdited || previousMoved) && isOfferPeriodMilestone(previous.label)) {
    if (endDate !== undefined) return addWorkingDays(endDate, 1, holidays);

    const hasValidWindow = isOfferPeriodWorkingDays(previous.workingDaysToNext);
    const legacyDays = !hasValidWindow && !previousWasEdited && savedDate >= originalPreviousDate
      ? countWorkingDayAdditions(originalPreviousDate, savedDate, holidays, true, true)
      : undefined;
    if (inOrder) {
      const days = countWorkingDayAdditions(previous.scheduledDate, savedDate, holidays, true, true);
      if (isOfferPeriodWorkingDays(days) || days === legacyDays) return savedDate;
    }

    const periodDays = hasValidWindow
      ? previous.workingDaysToNext : legacyDays ?? DEFAULT_OFFER_PERIOD_WORKING_DAYS;
    return addWorkingDays(previous.scheduledDate, periodDays, holidays);
  }

  if (inOrder) {
    const preserveActivityRange = isActivityRangeMilestone(previous.label) &&
      (endDate !== undefined || (previousMoved && previous.isDateManuallyAdjusted));
    if (!preserveActivityRange) return savedDate;

    const minimumDays = Math.max(0, previous.workingDaysToNext - (allowSameDay ? 1 : 0));
    if (savedDate >= addWorkingDays(previous.scheduledDate, minimumDays, holidays)) return savedDate;
  }

  const minimumGap = allowSameDay && isWorkingDay(previous.scheduledDate, holidays) ? 0 : 1;
  return addWorkingDays(previous.scheduledDate, Math.max(minimumGap, previous.workingDaysToNext), holidays);
}

function recalculateAnchors(
  timeline: ScheduledTimeline,
  holidays: ReadonlySet<string>,
  options: ScheduleOptions,
  preserveNonWorkingDates = false,
  edit?: MilestoneDateEdit,
): ReturnType<typeof recalculateWithManualAnchors> {
  const milestones = timeline.milestones.map((item) => ({ ...item }));
  if (!preserveNonWorkingDates && !isWorkingDay(milestones[0].scheduledDate, holidays)) {
    return { kind: "conflict", order: 1 };
  }

  for (let index = Math.max(1, edit?.index ?? 1); index < milestones.length; index += 1) {
    const previous = milestones[index - 1];
    const current = milestones[index];
    if (current.isDateManuallyAdjusted) {
      try {
        if (edit && index > edit.index) {
          current.scheduledDate = resolveFollowingDate(
            previous, index - 1, current.scheduledDate, edit, holidays, options.allowSameDay ?? false,
          );
        }
        const duration = countWorkingDayAdditions(
          previous.scheduledDate,
          current.scheduledDate,
          holidays,
          options.allowSameDay,
          preserveNonWorkingDates,
        );
        const isOfferPeriod = isOfferPeriodMilestone(previous.label);
        if (isOfferPeriod && !preserveNonWorkingDates &&
          isOfferPeriodWorkingDays(previous.workingDaysToNext) &&
          !isOfferPeriodWorkingDays(duration)
        ) {
          return { kind: "conflict", order: current.order };
        }
        if (options.allowSameDay && previous.isDateManuallyAdjusted && isActivityRangeMilestone(previous.label)) {
          // A fixed following stage may share the last day of the activity or leave a gap after it.
          previous.workingDaysToNext = Math.min(previous.workingDaysToNext, duration === 0 ? 0 : duration + 1);
        } else if (options.allowSameDay || (isOfferPeriod && isOfferPeriodWorkingDays(duration))) {
          previous.workingDaysToNext = duration;
        }
      } catch {
        return { kind: "conflict", order: current.order };
      }
    } else {
      current.scheduledDate = addWorkingDays(
        previous.scheduledDate,
        previous.workingDaysToNext,
        holidays,
      );
    }
  }

  const last = milestones[milestones.length - 1];
  let processEndDate = timeline.processEndDate;
  if (timeline.isProcessEndManuallyAdjusted) {
    try {
      if (edit) {
        processEndDate = resolveFollowingDate(
          last, milestones.length - 1, processEndDate, edit, holidays, options.allowSameDay ?? false,
        );
      }
      const duration = countWorkingDayAdditions(
        last.scheduledDate,
        processEndDate,
        holidays,
        options.allowSameDay,
        preserveNonWorkingDates,
      );
      if (options.allowSameDay) last.workingDaysToNext = duration;
    } catch {
      return { kind: "conflict", order: "process-end" };
    }
  } else {
    processEndDate = addWorkingDays(
      last.scheduledDate,
      last.workingDaysToNext,
      holidays,
    );
  }

  return {
    kind: "ok",
    timeline: {
      milestones,
      processEndDate,
      isProcessEndManuallyAdjusted: timeline.isProcessEndManuallyAdjusted,
    },
  };
}
