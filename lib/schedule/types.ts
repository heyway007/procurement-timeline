import type { BidSubmissionTimeSlot } from "./milestone-kind";

export type ScheduleOptions = {
  preserveManualDates?: boolean;
  recountManualDurations?: boolean;
  shiftConflictingDates?: boolean;
  rangeEndDate?: string;
  /** Existing document-pickup callers may still supply this name. */
  offerPeriodEndDate?: string;
  negotiationWindowWorkingDays?: number;
  presentWindowWorkingDays?: number;
};

export type TemplateStep = {
  order: number;
  label: string;
  workingDaysToNext: number;
  bidSubmissionTimeSlot?: BidSubmissionTimeSlot;
};

export type ScheduledMilestone = TemplateStep & {
  scheduledDate: string;
  isDateManuallyAdjusted: boolean;
};

export type ScheduledTimeline = {
  milestones: ScheduledMilestone[];
  processEndDate: string;
  isProcessEndManuallyAdjusted: boolean;
};
