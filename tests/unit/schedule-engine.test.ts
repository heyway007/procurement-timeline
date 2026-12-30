import { describe, expect, it } from "vitest";
import {
  adjustMilestone,
  adjustProcessEnd,
  buildTimeline,
  recalculateWithManualAnchors,
} from "@/lib/schedule/engine";
import type { TemplateStep } from "@/lib/schedule/types";
import { approvedTemplateStepsForBudgetCategory } from "@/lib/schedule/approved-template";

const template: TemplateStep[] = [
  { order: 1, label: "ขั้นตอน 1", workingDaysToNext: 4 },
  { order: 2, label: "ขั้นตอน 2", workingDaysToNext: 1 },
  { order: 3, label: "ขั้นตอน 3", workingDaysToNext: 7 },
];

describe("non-SLA manual scheduling", () => {
  const options = { preserveManualDates: true, recountManualDurations: true };

  it("allows adjacent stages on one working date and records a zero gap", () => {
    const base = buildTimeline(template, "2026-07-06", new Set());
    const changed = adjustMilestone(base, 2, "2026-07-06", new Set(), options);
    expect(changed.milestones[0].workingDaysToNext).toBe(0);
    expect(changed.milestones[1]).toMatchObject({ scheduledDate: "2026-07-06", isDateManuallyAdjusted: true });
    expect(changed.milestones[2].scheduledDate).toBe("2026-07-07");
  });

  it("keeps downstream manual dates and recalculates their actual incoming gaps", () => {
    const base = buildTimeline(template, "2026-07-06", new Set());
    const anchored = adjustMilestone(base, 3, "2026-07-20", new Set(), options);
    const changed = adjustMilestone(anchored, 2, "2026-07-14", new Set(), options);
    expect(changed.milestones[2]).toEqual(anchored.milestones[2]);
    expect(changed.milestones[1].workingDaysToNext).toBe(4);
    expect(changed.processEndDate).toBe(anchored.processEndDate);
  });

  it("preserves manual anchors when the first stage moves", () => {
    const base = buildTimeline(template, "2026-07-06", new Set());
    const anchored = adjustMilestone(base, 3, "2026-07-20", new Set(), options);
    const changed = adjustMilestone(anchored, 1, "2026-07-07", new Set(), options);
    expect(changed.milestones.map((step) => step.scheduledDate)).toEqual(["2026-07-07", "2026-07-13", "2026-07-20"]);
    expect(changed.milestones[2].isDateManuallyAdjusted).toBe(true);
    expect(changed.milestones[1].workingDaysToNext).toBe(5);
  });

  it("rejects edits crossing a preserved manual date without changing the input", () => {
    const base = buildTimeline(template, "2026-07-06", new Set());
    const anchored = adjustMilestone(base, 3, "2026-07-20", new Set(), options);
    const original = structuredClone(anchored);
    expect(() => adjustMilestone(anchored, 2, "2026-07-21", new Set(), options)).toThrow("MANUAL_DATE_CONFLICT");
    expect(anchored).toEqual(original);
  });

  it("preserves a manual completion date, including a same-day final stage", () => {
    const base = buildTimeline(template, "2026-07-06", new Set());
    const anchored = adjustProcessEnd(base, "2026-07-20", new Set(), options);
    const changed = adjustMilestone(anchored, 3, "2026-07-20", new Set(), options);
    expect(changed.processEndDate).toBe("2026-07-20");
    expect(changed.isProcessEndManuallyAdjusted).toBe(true);
    expect(changed.milestones[2].workingDaysToNext).toBe(0);
    expect(() => adjustMilestone(anchored, 3, "2026-07-21", new Set(), options)).toThrow("MANUAL_DATE_CONFLICT");
  });

  it("moves fixed completion past a later final stage when shifting is enabled", () => {
    const holidays = new Set(["2026-07-22"]);
    const base = buildTimeline(template, "2026-07-06", holidays);
    const anchored = adjustProcessEnd(base, "2026-07-20", holidays, options);
    const changed = adjustMilestone(anchored, 3, "2026-07-21", holidays, { ...options, shiftConflictingDates: true });
    expect(changed.milestones[2].scheduledDate).toBe("2026-07-21");
    expect(changed.processEndDate).toBe("2026-07-29");
    expect(changed.isProcessEndManuallyAdjusted).toBe(true);
    expect(anchored.processEndDate).toBe("2026-07-20");
  });

  it("keeps same-day anchors and actual gaps when the holiday calendar changes", () => {
    const base = buildTimeline(template, "2026-07-06", new Set());
    const changed = adjustMilestone(base, 2, "2026-07-06", new Set(), options);
    const recalculated = recalculateWithManualAnchors(changed, new Set(["2026-07-07"]), options);
    expect(recalculated).toMatchObject({ kind: "ok", timeline: { milestones: [
      { scheduledDate: "2026-07-06", workingDaysToNext: 0 },
      { scheduledDate: "2026-07-06", isDateManuallyAdjusted: true },
      { scheduledDate: "2026-07-08" },
    ] } });
    expect(recalculateWithManualAnchors(changed, new Set(["2026-07-06"]), options))
      .toEqual({ kind: "conflict", order: 1 });
  });
});

describe("schedule engine", () => {
  it("uses the project start as milestone one and adds template durations", () => {
    const result = buildTimeline(template, "2026-07-06", new Set());

    expect(result.milestones.map((item) => item.scheduledDate)).toEqual([
      "2026-07-06",
      "2026-07-10",
      "2026-07-13",
    ]);
    expect(result.processEndDate).toBe("2026-07-22");
  });

  it("changes one milestone and recalculates later dates", () => {
    const base = buildTimeline(template, "2026-07-06", new Set());
    const changed = adjustMilestone(base, 2, "2026-07-14", new Set());

    expect(changed.milestones[0].scheduledDate).toBe("2026-07-06");
    expect(changed.milestones[1]).toMatchObject({
      scheduledDate: "2026-07-14",
      isDateManuallyAdjusted: true,
    });
    expect(changed.milestones[2]).toMatchObject({
      scheduledDate: "2026-07-15",
      isDateManuallyAdjusted: false,
    });
  });

  it("turns a manually adjusted Present milestone into a one-day anchor and recalculates downstream", () => {
    const presentTemplate: TemplateStep[] = [
      { order: 1, label: "ขั้นตอน 1", workingDaysToNext: 4 },
      { order: 2, label: "กำหนดวันเวลาในการ Present (เลือกวันใดวันหนึ่ง)", workingDaysToNext: 3 },
      { order: 3, label: "ขั้นตอนหลัง Present", workingDaysToNext: 4 },
    ];
    const base = buildTimeline(presentTemplate, "2026-07-06", new Set());

    const changed = adjustMilestone(base, 2, "2026-07-14", new Set());

    expect(changed.milestones[1]).toMatchObject({
      scheduledDate: "2026-07-14",
      workingDaysToNext: 1,
      isDateManuallyAdjusted: true,
    });
    expect(changed.milestones[2].scheduledDate).toBe("2026-07-15");
  });

  it("keeps the automatic Present window and following milestone from overlapping across holidays", () => {
    const presentTemplate: TemplateStep[] = [
      { order: 1, label: "ตรวจสอบเอกสารเสนอราคา", workingDaysToNext: 1 },
      { order: 2, label: "กำหนดวันเวลาในการ Present (เลือกวันใดวันหนึ่ง)", workingDaysToNext: 3 },
      { order: 3, label: "คณะกรรมการฯ พิจารณาคัดเลือกผู้ชนะ", workingDaysToNext: 4 },
    ];
    const holidays = new Set(["2026-07-28", "2026-07-29", "2026-07-30"]);

    const result = buildTimeline(presentTemplate, "2026-07-24", holidays);

    expect(result.milestones.map((step) => step.scheduledDate)).toEqual([
      "2026-07-24",
      "2026-07-27",
      "2026-08-04",
    ]);
  });

  it("schedules two working days for negotiation and three for document preparation in the selective method", () => {
    const result = buildTimeline(
      approvedTemplateStepsForBudgetCategory("SELECTIVE_METHOD"),
      "2026-07-06",
      new Set(["2026-08-03"]),
    );

    expect(result.milestones[8]).toMatchObject({
      scheduledDate: "2026-07-27",
      workingDaysToNext: 2,
      isDateManuallyAdjusted: false,
    });
    expect(result.milestones[9]).toMatchObject({
      scheduledDate: "2026-07-29",
      workingDaysToNext: 3,
    });
    expect(result.milestones[10]).toMatchObject({
      scheduledDate: "2026-08-04",
      workingDaysToNext: 4,
    });
    expect(result.milestones[11].scheduledDate).toBe("2026-08-10");
  });

  it("keeps the automatic document review window at two working days", () => {
    const result = buildTimeline(
      approvedTemplateStepsForBudgetCategory("SELECTIVE_METHOD"),
      "2026-07-06",
      new Set(),
    );

    expect(result.milestones[6]).toMatchObject({
      scheduledDate: "2026-07-21",
      workingDaysToNext: 2,
      isDateManuallyAdjusted: false,
    });
    expect(result.milestones[7].scheduledDate).toBe("2026-07-23");
  });

  it.each([
    ["2026-07-23", [], "2026-07-24"],
    ["2026-07-24", [], "2026-07-27"],
    ["2026-07-24", ["2026-07-27"], "2026-07-28"],
  ])("uses one selected document review day on %s and schedules the next working day", (date, holidayDates, nextDate) => {
    const holidays = new Set(holidayDates);
    const base = buildTimeline(
      approvedTemplateStepsForBudgetCategory("SELECTIVE_METHOD"),
      "2026-07-06",
      holidays,
    );

    const changed = adjustMilestone(base, 7, date, holidays);

    expect(changed.milestones.slice(0, 6)).toEqual(base.milestones.slice(0, 6));
    expect(changed.milestones[6]).toMatchObject({
      scheduledDate: date,
      workingDaysToNext: 1,
      isDateManuallyAdjusted: true,
    });
    expect(changed.milestones[7].scheduledDate).toBe(nextDate);
  });

  it.each([
    [6, "2026-07-17", "2026-07-20", "2026-07-22"],
    [1, "2026-07-07", "2026-07-22", "2026-07-24"],
  ] as const)("restores the two-day document review window when step %s clears its selected day", (order, date, reviewDate, nextDate) => {
    const base = buildTimeline(
      approvedTemplateStepsForBudgetCategory("SELECTIVE_METHOD"),
      "2026-07-06",
      new Set(),
    );
    const selected = adjustMilestone(base, 7, "2026-07-24", new Set());

    const changed = adjustMilestone(selected, order, date, new Set());

    expect(changed.milestones[6]).toMatchObject({
      scheduledDate: reviewDate,
      workingDaysToNext: 2,
      isDateManuallyAdjusted: false,
    });
    expect(changed.milestones[7].scheduledDate).toBe(nextDate);
  });

  it.each([
    ["2026-07-30", [], "2026-07-31"],
    ["2026-07-31", [], "2026-08-03"],
    ["2026-07-31", ["2026-08-03"], "2026-08-04"],
  ])("uses one selected negotiation day on %s and schedules the next working day", (date, holidayDates, nextDate) => {
    const holidays = new Set(holidayDates);
    const base = buildTimeline(
      approvedTemplateStepsForBudgetCategory("SELECTIVE_METHOD"),
      "2026-07-06",
      holidays,
    );

    const changed = adjustMilestone(base, 9, date, holidays);

    expect(changed.milestones.slice(0, 8)).toEqual(base.milestones.slice(0, 8));
    expect(changed.milestones[8]).toMatchObject({
      scheduledDate: date,
      workingDaysToNext: 1,
      isDateManuallyAdjusted: true,
    });
    expect(changed.milestones[9]).toMatchObject({
      scheduledDate: nextDate,
      isDateManuallyAdjusted: false,
    });
  });

  it.each([
    ["TEN_TO_TWENTY_MILLION", 10],
    ["ONE_TO_FIVE_MILLION", 7],
  ] as const)("preserves the e-bidding negotiation and document durations after rescheduling for %s", (category, order) => {
    const base = buildTimeline(
      approvedTemplateStepsForBudgetCategory(category),
      "2026-07-06",
      new Set(),
    );

    const changed = adjustMilestone(base, order, "2026-09-07", new Set());

    expect(changed.milestones[order - 1].workingDaysToNext).toBe(2);
    expect(changed.milestones[order]).toMatchObject({
      scheduledDate: "2026-09-09",
      workingDaysToNext: 3,
    });
    expect(changed.milestones[order + 1].scheduledDate).toBe("2026-09-14");
  });

  it.each([
    [8, "2026-07-28", "2026-07-29", "2026-07-31"],
    [1, "2026-07-07", "2026-07-28", "2026-07-30"],
  ] as const)("restores the two-day negotiation window when step %s clears its selected day", (order, date, negotiationDate, nextDate) => {
    const base = buildTimeline(
      approvedTemplateStepsForBudgetCategory("SELECTIVE_METHOD"),
      "2026-07-06",
      new Set(),
    );
    const selected = adjustMilestone(base, 9, "2026-07-31", new Set());

    const changed = adjustMilestone(selected, order, date, new Set());

    expect(changed.milestones[8]).toMatchObject({
      scheduledDate: negotiationDate,
      workingDaysToNext: 2,
      isDateManuallyAdjusted: false,
    });
    expect(changed.milestones[9].scheduledDate).toBe(nextDate);
  });

  it("allows the final process end milestone to change", () => {
    const base = buildTimeline(template, "2026-07-06", new Set());
    const changed = adjustProcessEnd(base, "2026-07-24", new Set());

    expect(changed.processEndDate).toBe("2026-07-24");
    expect(changed.isProcessEndManuallyAdjusted).toBe(true);
  });

  it("rejects a non-working project start", () => {
    expect(() => buildTimeline(template, "2026-07-11", new Set())).toThrow(
      "START_DATE_MUST_BE_WORKING_DAY",
    );
  });

  it("rejects a manual milestone before its predecessor", () => {
    const base = buildTimeline(template, "2026-07-06", new Set());
    expect(() =>
      adjustMilestone(base, 2, "2026-07-03", new Set()),
    ).toThrow("DATE_MUST_BE_AFTER_PREVIOUS");
  });

  it("recalculates automatic dates while preserving valid manual anchors", () => {
    const base = buildTimeline(template, "2026-07-06", new Set());
    const anchored = adjustMilestone(base, 3, "2026-07-20", new Set());
    const changed = recalculateWithManualAnchors(
      anchored,
      new Set(["2026-07-10"]),
    );

    expect(changed).toMatchObject({ kind: "ok" });
    if (changed.kind === "ok") {
      expect(changed.timeline.milestones[1].scheduledDate).toBe("2026-07-13");
      expect(changed.timeline.milestones[2].scheduledDate).toBe("2026-07-20");
    }
  });

  it("preserves SLA template durations when rescheduling around a same-day manual date", () => {
    const base = buildTimeline(template, "2026-07-06", new Set());
    const anchored = adjustMilestone(base, 2, "2026-07-06", new Set());
    const changed = recalculateWithManualAnchors(anchored, new Set(["2026-07-07"]));

    expect(changed).toMatchObject({ kind: "ok", timeline: { milestones: [
      { scheduledDate: "2026-07-06", workingDaysToNext: 4 },
      { scheduledDate: "2026-07-06", isDateManuallyAdjusted: true },
      { scheduledDate: "2026-07-08" },
    ] } });
  });

  it("recalculates a valid offer window and reports a conflict when holidays shrink a fixed bid window below three days", () => {
    const base = buildTimeline(approvedTemplateStepsForBudgetCategory("ONE_TO_FIVE_MILLION"), "2026-07-06", new Set());
    const fixedBid = adjustMilestone(base, 4, "2026-07-17", new Set());
    const recalculated = recalculateWithManualAnchors(fixedBid, new Set(["2026-07-14"]));
    expect(recalculated.kind).toBe("ok");
    if (recalculated.kind === "ok") {
      expect(recalculated.timeline.milestones[2].workingDaysToNext).toBe(3);
      expect(recalculated.timeline.milestones[3].scheduledDate).toBe("2026-07-17");
    }
    expect(recalculateWithManualAnchors(fixedBid, new Set(["2026-07-14", "2026-07-15"]))).toEqual({
      kind: "conflict",
      order: 4,
    });
  });

  it("reports a conflict when a manual anchor becomes a holiday", () => {
    const base = buildTimeline(template, "2026-07-06", new Set());
    const anchored = adjustMilestone(base, 2, "2026-07-14", new Set());

    expect(
      recalculateWithManualAnchors(anchored, new Set(["2026-07-14"])),
    ).toEqual({ kind: "conflict", order: 2 });
  });
});
