import { describe, expect, it } from "vitest";
import { BUDGET_CATEGORIES } from "@/lib/projects/budget-category";
import { isOfferPeriodMilestone } from "@/lib/schedule/milestone-kind";
import {
  APPROVED_TEMPLATE_STEPS,
  approvedTemplateStepsForBudgetCategory,
  approvedTemplateStepsForProjectStatus,
  defaultTimelineWorkingDays,
  timelineWorkingDays,
} from "@/lib/schedule/approved-template";

describe("approved procurement template", () => {
  it("contains 14 steps whose outgoing durations total 40", () => {
    expect(APPROVED_TEMPLATE_STEPS).toHaveLength(14);
    expect(
      APPROVED_TEMPLATE_STEPS.reduce(
        (sum, step) => sum + step.workingDaysToNext,
        0,
      ),
    ).toBe(40);
    expect(APPROVED_TEMPLATE_STEPS[0].workingDaysToNext).toBe(4);
    expect(APPROVED_TEMPLATE_STEPS[13].workingDaysToNext).toBe(7);
  });

  it("uses unique sequential order values", () => {
    expect(APPROVED_TEMPLATE_STEPS.map((step) => step.order)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14,
    ]);
  });

  it("does not include the procurement unit prefix in labels", () => {
    expect(
      APPROVED_TEMPLATE_STEPS.every(
        (step) => !step.label.includes("ส่วนงานพัสดุฯ"),
      ),
    ).toBe(true);
  });

  it("uses the 11-step timeline for 500,001-5,000,000 baht", () => {
    const steps = approvedTemplateStepsForBudgetCategory("ONE_TO_FIVE_MILLION");

    expect(steps).toHaveLength(11);
    expect(steps.map((step) => step.workingDaysToNext)).toEqual([
      4, 1, 5, 1, 1, 3, 2, 3, 4, 1, 7,
    ]);
    expect(steps.map((step) => step.order)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    ]);
    expect(steps[0].label).toBe(
      `${APPROVED_TEMPLATE_STEPS[0].label} + ${APPROVED_TEMPLATE_STEPS[3].label}`,
    );
    expect(steps.some((step) => step.label === APPROVED_TEMPLATE_STEPS[1].label)).toBe(false);
    expect(steps.some((step) => step.label === APPROVED_TEMPLATE_STEPS[2].label)).toBe(false);
    expect(steps[2].label).toBe(APPROVED_TEMPLATE_STEPS[5].label);
    expect(steps[6].label).toBe(APPROVED_TEMPLATE_STEPS[9].label);
    expect(steps[7].label).toBe("จัดทำเอกสาร รายงานการประชุมผลการพิจารณา • แบบแจ้งเหตุผลเพิ่มเติม");
    expect(steps[8].label).toContain("ประกาศผู้ชนะ");
  });

  it("defaults the bid submission milestone to the morning time slot", () => {
    expect(APPROVED_TEMPLATE_STEPS[6].bidSubmissionTimeSlot).toBe("MORNING");
    expect(APPROVED_TEMPLATE_STEPS[8].workingDaysToNext).toBe(3);
  });

  it.each(["SLA_COMPLIANT", "SLA_NON_COMPLIANT"] as const)("drops just Present from the small-budget purchase schedule for %s", (status) => {
    const source = approvedTemplateStepsForProjectStatus(status, "ONE_TO_FIVE_MILLION");
    const purchase = approvedTemplateStepsForProjectStatus(status, "EBIDDING_PURCHASE");

    expect(purchase).toHaveLength(10);
    expect(purchase).toEqual(
      [...source.slice(0, 5), ...source.slice(6)].map((step, index) => ({ ...step, order: index + 1 })),
    );
  });

  it.each([
    "FIVE_TO_TEN_MILLION",
    "TEN_TO_TWENTY_MILLION",
    "ABOVE_TWENTY_MILLION",
  ] as const)("uses the 14-step timeline for %s with five pickup days", (category) => {
    const steps = approvedTemplateStepsForBudgetCategory(category);

    expect(steps).toHaveLength(14);
    expect(steps[5].workingDaysToNext).toBe(5);
    expect(steps.slice(9, 12).map((step) => step.workingDaysToNext)).toEqual([2, 3, 4]);
    expect(steps[10].label).toBe("จัดทำเอกสาร รายงานการประชุมผลการพิจารณา • แบบแจ้งเหตุผลเพิ่มเติม");
    expect(steps[11].label).toContain("ประกาศผู้ชนะ");
  });

  it.each(BUDGET_CATEGORIES)("uses the method's five-day offer period in both SLA statuses for %s", (category) => {
    const expectedPeriod = category === "SELECTIVE_METHOD"
      ? { order: 5, label: "เว้นระยะเวลาในการยื่นเสนอราคา" }
      : { label: expect.stringContaining("ระยะเวลาเผยแพร่ประกาศและเอกสารประกวดราคา") };
    for (const status of ["SLA_COMPLIANT", "SLA_NON_COMPLIANT"] as const) {
      const steps = approvedTemplateStepsForProjectStatus(status, category);
      expect(steps.filter((step) => isOfferPeriodMilestone(step.label))).toEqual([
        expect.objectContaining({ ...expectedPeriod, workingDaysToNext: 5 }),
      ]);
    }
  });

  it("uses the selective procurement method durations from the approved schedule", () => {
    const steps = approvedTemplateStepsForBudgetCategory("SELECTIVE_METHOD");

    expect(steps).toHaveLength(13);
    expect(steps.map((step) => step.workingDaysToNext)).toEqual([
      2, 1, 1, 1, 5, 1, 2, 2, 2, 3, 4, 1, 7,
    ]);
  });

  it.each([
    ["ONE_TO_FIVE_MILLION", [4, 1, 5, 1, 1, 3, 2, 3, 3, 1, 7]],
    ["FIVE_TO_TEN_MILLION", [3, 1, 3, 3, 1, 5, 1, 1, 3, 2, 3, 3, 1, 7]],
    ["TEN_TO_TWENTY_MILLION", [3, 1, 3, 3, 1, 5, 1, 1, 3, 2, 3, 3, 1, 7]],
    ["ABOVE_TWENTY_MILLION", [3, 1, 3, 3, 1, 5, 1, 1, 3, 2, 3, 3, 1, 7]],
  ] as const)("shortens only document-to-announcement intervals for non-SLA %s", (category, durations) => {
    const original = structuredClone(approvedTemplateStepsForBudgetCategory(category));
    const steps = approvedTemplateStepsForProjectStatus("SLA_NON_COMPLIANT", category);

    expect(steps.map((step) => step.workingDaysToNext)).toEqual(durations);
    expect(approvedTemplateStepsForProjectStatus("SLA_COMPLIANT", category)).toEqual(original);
    expect(approvedTemplateStepsForProjectStatus(undefined, category)).toEqual(original);
  });

  it.each(["SELECTIVE_METHOD", "SPECIFIC_METHOD_UNDER_500K", "SPECIFIC_METHOD_OVER_500K"] as const)(
    "preserves the non-SLA durations for %s",
    (category) => {
      expect(approvedTemplateStepsForProjectStatus("SLA_NON_COMPLIANT", category)).toEqual(
        approvedTemplateStepsForBudgetCategory(category),
      );
    },
  );

  it.each([
    ["ONE_TO_FIVE_MILLION", "SLA_COMPLIANT", 32],
    ["ONE_TO_FIVE_MILLION", "SLA_NON_COMPLIANT", 31],
    ["EBIDDING_PURCHASE", "SLA_COMPLIANT", 29],
    ["EBIDDING_PURCHASE", "SLA_NON_COMPLIANT", 28],
    ["SPECIFIC_METHOD_OVER_500K", "SLA_COMPLIANT", 18],
    ["SPECIFIC_METHOD_UNDER_500K", "SLA_COMPLIANT", 10],
    ["SELECTIVE_METHOD", "SLA_COMPLIANT", 32],
    ["FIVE_TO_TEN_MILLION", "SLA_NON_COMPLIANT", 37],
  ] as const)("previews %s / %s as %i working days", (category, status, days) => {
    expect(defaultTimelineWorkingDays(category, status)).toBe(days);
  });

  it("keeps the days between the winner and signing out of the specific-method SLA total", () => {
    const budgetCategory = "SPECIFIC_METHOD_UNDER_500K";
    const steps = approvedTemplateStepsForBudgetCategory(budgetCategory).map((step) =>
      step.order === 6 ? { ...step, workingDaysToNext: 3 } : step,
    );

    expect(timelineWorkingDays({ budgetCategory, steps })).toBe(10);
  });
});
