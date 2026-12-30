export const BID_SUBMISSION_TIME_SLOTS = ["MORNING", "AFTERNOON"] as const;

export type BidSubmissionTimeSlot = (typeof BID_SUBMISSION_TIME_SLOTS)[number];

export const BID_SUBMISSION_TIME_LABELS: Record<BidSubmissionTimeSlot, string> = {
  MORNING: "9.00 น. - 12.00 น.",
  AFTERNOON: "13.00 น. - 16.30 น.",
};

export function isBidSubmissionMilestone(label: string): boolean {
  return label.includes("กำหนดวันเสนอราคา");
}

export function isPresentMilestone(label: string): boolean {
  return label.includes("Present");
}

export const MIN_OFFER_PERIOD_WORKING_DAYS = 3;
export const MAX_OFFER_PERIOD_WORKING_DAYS = 5;
export const DEFAULT_OFFER_PERIOD_WORKING_DAYS = MAX_OFFER_PERIOD_WORKING_DAYS;
export const OFFER_PERIOD_LABEL = "ระยะเวลาเผยแพร่ประกาศและเอกสารประกวดราคา";
export const SELECTIVE_METHOD_OFFER_PERIOD_LABEL = "เว้นระยะเวลาในการยื่นเสนอราคา";

export function isOfferPeriodMilestone(label: string): boolean {
  return label.includes(OFFER_PERIOD_LABEL) ||
    label.includes("กำหนดขอรับ/ซื้อเอกสาร") ||
    label.includes(SELECTIVE_METHOD_OFFER_PERIOD_LABEL);
}

export function isNegotiationMilestone(label: string): boolean {
  return label.includes("พิจารณาคัดเลือกผู้ชนะ") && label.includes("ต่อรองราคา");
}

export function isActivityRangeMilestone(label: string): boolean {
  return isPresentMilestone(label) || isNegotiationMilestone(label);
}

export function isEditableDateRangeMilestone(label: string): boolean {
  return isOfferPeriodMilestone(label) || isActivityRangeMilestone(label);
}

export function isOfferPeriodWorkingDays(days: number): boolean {
  return Number.isInteger(days) &&
    days >= MIN_OFFER_PERIOD_WORKING_DAYS &&
    days <= MAX_OFFER_PERIOD_WORKING_DAYS;
}

export const DOCUMENT_REVIEW_WINDOW_WORKING_DAYS = 2;
export const NEGOTIATION_WINDOW_WORKING_DAYS = 2;
export const LEGACY_SPECIFIC_NEGOTIATION_WINDOW_WORKING_DAYS = 3;
export const PRESENT_WINDOW_WORKING_DAYS = 3;
export const SELECTIVE_PRESENT_WINDOW_WORKING_DAYS = 2;

export function isSelectableDocumentReviewMilestone(step: {
  order: number;
  label: string;
}): boolean {
  return step.order === 7 && step.label.includes("ตรวจสอบเอกสารเสนอราคา");
}

export function isSelectableNegotiationMilestone(step: {
  order: number;
  label: string;
}): boolean {
  // Selective and legacy specific-method schedules use step 9 for negotiation.
  return step.order === 9 && isNegotiationMilestone(step.label);
}

export function isSingleDaySelectableMilestone(step: {
  order: number;
  label: string;
}): boolean {
  return isPresentMilestone(step.label) ||
    isSelectableDocumentReviewMilestone(step) ||
    isSelectableNegotiationMilestone(step);
}

export function effectiveBidSubmissionTimeSlot(
  value?: BidSubmissionTimeSlot,
): BidSubmissionTimeSlot {
  return value ?? "MORNING";
}

export function bidSubmissionTimeLabel(value?: BidSubmissionTimeSlot): string {
  return BID_SUBMISSION_TIME_LABELS[effectiveBidSubmissionTimeSlot(value)];
}
