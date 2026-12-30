import {
  usesCurrentSpecificMethodTemplate,
  usesLegacySpecificMethodTemplate,
} from "@/lib/schedule/approved-template";
import { countWorkingDayAdditions, isWorkingDay } from "@/lib/schedule/date";
import {
  DOCUMENT_REVIEW_WINDOW_WORKING_DAYS,
  isNegotiationMilestone,
  isOfferPeriodMilestone,
  isPresentMilestone,
  isSelectableDocumentReviewMilestone,
  LEGACY_SPECIFIC_NEGOTIATION_WINDOW_WORKING_DAYS,
  NEGOTIATION_WINDOW_WORKING_DAYS,
} from "@/lib/schedule/milestone-kind";
import type { ScheduledMilestone } from "@/lib/schedule/types";
import type { ProjectRecord, TimelineSummary } from "./types";

export function summarizeTimeline(
  project: ProjectRecord,
  holidays: ReadonlySet<string>,
): TimelineSummary {
  const { steps } = project;
  const endsAtWinner = usesCurrentSpecificMethodTemplate(project);
  const endDate = endsAtWinner ? steps[steps.length - 1].scheduledDate : project.processEndDate;
  const openingDay = endsAtWinner && isWorkingDay(project.startDate, holidays) ? 1 : 0;
  const workingDays = workingDaysBetween(project.startDate, endDate, holidays) + openingDay;
  const stepWorkingDays = steps.map((step, index) =>
    workingDaysBetween(step.scheduledDate, steps[index + 1]?.scheduledDate ?? project.processEndDate, holidays),
  );

  const slaSteps = endsAtWinner ? steps.slice(0, -1) : steps;
  const shortened = project.projectStatusType === "SLA_NON_COMPLIANT" || slaSteps.some((step, index) => {
    const next = steps[index + 1];
    if (isOfferPeriodMilestone(step.label) && stepWorkingDays[index] === 0) return true;
    if (isSelectedPresent(step)) return false;

    const originalWindow = selectedWindowMinimum(step, project);
    // Choosing a Present day can also shorten the interval leading up to it.
    if (isSelectedPresent(next) && originalWindow === undefined) return false;

    return stepWorkingDays[index] < (originalWindow ?? step.workingDaysToNext);
  });

  return { workingDays, stepWorkingDays, slaStatus: shortened ? "SLA_NON_COMPLIANT" : "SLA_COMPLIANT" };
}

function isSelectedPresent(step?: ScheduledMilestone): boolean {
  return step?.isDateManuallyAdjusted === true && isPresentMilestone(step.label);
}

function selectedWindowMinimum(step: ScheduledMilestone, project: ProjectRecord): number | undefined {
  if (!step.isDateManuallyAdjusted) return undefined;
  if (isSelectableDocumentReviewMilestone(step)) return DOCUMENT_REVIEW_WINDOW_WORKING_DAYS;
  if (isNegotiationMilestone(step.label)) {
    return usesLegacySpecificMethodTemplate(project)
      ? LEGACY_SPECIFIC_NEGOTIATION_WINDOW_WORKING_DAYS
      : NEGOTIATION_WINDOW_WORKING_DAYS;
  }
  return undefined;
}

function workingDaysBetween(from: string, to: string, holidays: ReadonlySet<string>): number {
  return to < from ? 0 : countWorkingDayAdditions(from, to, holidays, true, true);
}
