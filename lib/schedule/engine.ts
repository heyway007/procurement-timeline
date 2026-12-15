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
  DOCUMENT_REVIEW_WINDOW_WORKING_DAYS,
  isPresentMilestone,
  isSelectableDocumentReviewMilestone,
  isSelectableNegotiationMilestone,
  isSingleDaySelectableMilestone,
  NEGOTIATION_WINDOW_WORKING_DAYS,
  PRESENT_WINDOW_WORKING_DAYS,
} from "./milestone-kind";

const SELECTED_DAY_WORKING_DAYS_TO_NEXT = 1;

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
    if (isSingleDaySelectableMilestone(milestones[index])) {
      milestones[index].workingDaysToNext = SELECTED_DAY_WORKING_DAYS_TO_NEXT;
    }
    // Existing holiday conflicts must remain editable one anchor at a time.
    // The newly selected date was validated above; ordering stays mandatory.
    const recalculated = recalculateAnchors(
      { ...timeline, milestones },
      holidays,
      options,
      true,
    );
    if (recalculated.kind === "conflict") {
      throw new Error("MANUAL_DATE_CONFLICT");
    }
    return recalculated.timeline;
  }
  const milestones = timeline.milestones.map((item, cursor) => {
    const milestone = { ...item };
    if (cursor > index) {
      if (isSelectableDocumentReviewMilestone(item)) {
        milestone.workingDaysToNext = DOCUMENT_REVIEW_WINDOW_WORKING_DAYS;
      } else if (isSelectableNegotiationMilestone(item)) {
        milestone.workingDaysToNext = options.negotiationWindowWorkingDays ?? NEGOTIATION_WINDOW_WORKING_DAYS;
      } else if (item.isDateManuallyAdjusted && isPresentMilestone(item.label)) {
        milestone.workingDaysToNext = options.presentWindowWorkingDays ?? PRESENT_WINDOW_WORKING_DAYS;
      }
    }
    return milestone;
  });
  if (index === 0) {
    return buildTimeline(milestones, newDate, holidays);
  }

  countWorkingDayAdditions(
    timeline.milestones[index - 1].scheduledDate,
    newDate,
    holidays,
    options.allowSameDay,
  );

  milestones[index].scheduledDate = newDate;
  milestones[index].isDateManuallyAdjusted = true;
  if (isSingleDaySelectableMilestone(milestones[index])) {
    milestones[index].workingDaysToNext = SELECTED_DAY_WORKING_DAYS_TO_NEXT;
  }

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

function recalculateAnchors(
  timeline: ScheduledTimeline,
  holidays: ReadonlySet<string>,
  options: ScheduleOptions,
  preserveNonWorkingDates = false,
): ReturnType<typeof recalculateWithManualAnchors> {
  const milestones = timeline.milestones.map((item) => ({ ...item }));
  if (!preserveNonWorkingDates && !isWorkingDay(milestones[0].scheduledDate, holidays)) {
    return { kind: "conflict", order: 1 };
  }

  for (let index = 1; index < milestones.length; index += 1) {
    const previous = milestones[index - 1];
    const current = milestones[index];
    if (current.isDateManuallyAdjusted) {
      try {
        const duration = countWorkingDayAdditions(
          previous.scheduledDate,
          current.scheduledDate,
          holidays,
          options.allowSameDay,
          preserveNonWorkingDates,
        );
        if (options.allowSameDay) previous.workingDaysToNext = duration;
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
      const duration = countWorkingDayAdditions(
        last.scheduledDate,
        timeline.processEndDate,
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
