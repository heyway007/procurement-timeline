import { describe, expect, it } from "vitest";
import type {
  HolidayCalendarReader,
  ProjectMutationResult,
  ProjectRepository,
} from "@/lib/projects/repository";
import { ProjectService } from "@/lib/projects/service";
import { BUDGET_CATEGORIES } from "@/lib/projects/budget-category";
import { PROJECT_STATUS_TYPES } from "@/lib/projects/project-status";
import {
  APPROVED_TEMPLATE_STEPS,
  approvedTemplateStepsForBudgetCategory,
  defaultTimelineWorkingDays,
  SELECTIVE_METHOD_TEMPLATE_STEPS,
} from "@/lib/schedule/approved-template";
import { addWorkingDays } from "@/lib/schedule/date";
import { buildTimeline } from "@/lib/schedule/engine";
import {
  isActivityRangeMilestone,
  isEditableDateRangeMilestone,
  isOfferPeriodMilestone,
  isPresentMilestone,
  isSelectableDocumentReviewMilestone,
} from "@/lib/schedule/milestone-kind";
import type {
  ListProjectsFilter,
  NewProjectRecord,
  ProjectRecord,
  ProjectReplacement,
} from "@/lib/projects/types";

class InMemoryProjectRepository implements ProjectRepository {
  readonly items = new Map<string, ProjectRecord>();
  private sequence = 0;

  async list(filter: ListProjectsFilter): Promise<ProjectRecord[]> {
    const query = filter.query?.toLocaleLowerCase("th") ?? "";
    return [...this.items.values()].filter((project) => {
      const matchesQuery =
        !query ||
        project.name.toLocaleLowerCase("th").includes(query) ||
        project.ownerName.toLocaleLowerCase("th").includes(query);
      const overlapsFrom = !filter.from || project.processEndDate >= filter.from;
      const overlapsTo = !filter.to || project.startDate <= filter.to;
      return matchesQuery && overlapsFrom && overlapsTo;
    });
  }

  async findById(id: string): Promise<ProjectRecord | null> {
    return this.items.get(id) ?? null;
  }

  async create(input: NewProjectRecord): Promise<ProjectRecord> {
    this.sequence += 1;
    const now = "2026-07-12T00:00:00.000Z";
    const project: ProjectRecord = {
      ...input,
      id: `project-${this.sequence}`,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.items.set(project.id, project);
    return project;
  }

  async replace(
    id: string,
    expectedVersion: number,
    input: ProjectReplacement,
  ): Promise<ProjectMutationResult> {
    const current = this.items.get(id);
    if (!current) return { kind: "not_found" };
    if (current.version !== expectedVersion) return { kind: "conflict" };
    const project: ProjectRecord = {
      ...input,
      id,
      version: current.version + 1,
      createdAt: current.createdAt,
      updatedAt: "2026-07-12T00:01:00.000Z",
    };
    this.items.set(id, project);
    return { kind: "ok", project };
  }

  async remove(
    id: string,
    expectedVersion: number,
  ): Promise<ProjectMutationResult> {
    const current = this.items.get(id);
    if (!current) return { kind: "not_found" };
    if (current.version !== expectedVersion) return { kind: "conflict" };
    this.items.delete(id);
    return { kind: "ok", project: current };
  }
}

class InMemoryHolidayCalendar implements HolidayCalendarReader {
  constructor(
    private readonly holidays = new Set<string>(),
    private readonly unverifiedYears: number[] = [],
  ) {}

  async listHolidayDates(): Promise<ReadonlySet<string>> {
    return this.holidays;
  }

  async listUnverifiedYears(): Promise<number[]> {
    return this.unverifiedYears;
  }
}

function makeService(
  holidays = new Set<string>(),
): { service: ProjectService; repository: InMemoryProjectRepository } {
  const repository = new InMemoryProjectRepository();
  return {
    repository,
    service: new ProjectService(
      repository,
      new InMemoryHolidayCalendar(holidays),
    ),
  };
}

describe("ProjectService", () => {
  it.each([false, true])("preserves non-SLA anchors on a start-only details update (confirmReset: %s)", async (confirmReset) => {
    const { service } = makeService();
    const { project } = await service.create({ budgetCategory: "ONE_TO_FIVE_MILLION", projectStatusType: "SLA_NON_COMPLIANT", startDate: "2026-07-06" });
    const anchored = await service.adjustStep(project.id, { order: 3, newDate: "2026-07-20", version: project.version, confirmShortening: false, confirmOverwrite: false });
    const withEnd = await service.adjustEnd(project.id, anchored.processEndDate, anchored.version, false);
    const changed = await service.updateDetails(project.id, { budgetCategory: project.budgetCategory, startDate: "2026-07-07", version: withEnd.version, confirmReset });
    expect(changed.steps[0].scheduledDate).toBe("2026-07-07");
    expect(changed.steps[2].scheduledDate).toBe("2026-07-20");
    expect(changed.steps[2].isDateManuallyAdjusted).toBe(true);
    expect(changed.processEndDate).toBe(withEnd.processEndDate);
    expect(changed.isProcessEndManuallyAdjusted).toBe(true);
  });

  it("repairs an obsolete automatic Present window despite an unrelated non-SLA manual edit", async () => {
    const { service, repository } = makeService();
    const { project } = await service.create({ budgetCategory: "TEN_TO_TWENTY_MILLION", projectStatusType: "SLA_NON_COMPLIANT", startDate: "2026-07-06" });
    const steps = project.steps.map((step) => ({ ...step }));
    steps[1].isDateManuallyAdjusted = true;
    steps[8].workingDaysToNext = 1;
    repository.items.set(project.id, { ...project, steps });
    const opened = await service.get(project.id);
    expect(opened.steps[8].workingDaysToNext).toBe(3);
    expect(opened.steps[1].scheduledDate).toBe(project.steps[1].scheduledDate);
    expect(opened.steps[1].isDateManuallyAdjusted).toBe(true);
  });

  it("allows non-SLA holiday conflicts to be repaired one manual date at a time", async () => {
    const holidays = new Set<string>();
    const { service, repository } = makeService(holidays);
    const { project } = await service.create({ budgetCategory: "ONE_TO_FIVE_MILLION", projectStatusType: "SLA_NON_COMPLIANT", startDate: "2026-07-06" });
    const second = await service.adjustStep(project.id, { order: 2, newDate: "2026-07-10", version: project.version, confirmShortening: false, confirmOverwrite: false });
    const third = await service.adjustStep(project.id, { order: 3, newDate: "2026-07-10", version: second.version, confirmShortening: false, confirmOverwrite: false });
    holidays.add("2026-07-10");
    repository.items.set(project.id, { ...third, scheduleStatus: "NEEDS_REVIEW" });
    const partiallyRepaired = await service.adjustStep(project.id, { order: 2, newDate: "2026-07-09", version: third.version, confirmShortening: false, confirmOverwrite: false });
    expect(partiallyRepaired.steps[2].scheduledDate).toBe("2026-07-10");
    expect(partiallyRepaired.scheduleStatus).toBe("NEEDS_REVIEW");
    await expect(service.adjustStep(project.id, { order: 2, newDate: "2026-07-10", version: partiallyRepaired.version, confirmShortening: false, confirmOverwrite: false }))
      .rejects.toThrow("DATE_MUST_BE_WORKING_DAY");
    const repaired = await service.adjustStep(project.id, { order: 3, newDate: "2026-07-13", version: partiallyRepaired.version, confirmShortening: false, confirmOverwrite: false });
    expect(repaired.steps[1].scheduledDate).toBe("2026-07-09");
    expect(repaired.steps[2].scheduledDate).toBe("2026-07-13");
    expect(repaired.scheduleStatus).toBe("NORMAL");
  });

  it.each(BUDGET_CATEGORIES)("allows same-day non-SLA stages around the required offer period for %s", async (budgetCategory) => {
    const { service } = makeService();
    const { project } = await service.create({ budgetCategory, projectStatusType: "SLA_NON_COMPLIANT", startDate: "2026-07-06" });
    const periodIndex = project.steps.findIndex((step) => isOfferPeriodMilestone(step.label));
    const bidDate = addWorkingDays(project.startDate, 3, new Set());
    let changed = project;
    for (const step of project.steps.slice(1)) {
      changed = await service.adjustStep(project.id, {
        order: step.order, newDate: step.order <= project.steps[periodIndex].order ? project.startDate : bidDate, version: changed.version,
        confirmShortening: false, confirmOverwrite: false,
      });
    }
    expect(changed.steps.slice(0, periodIndex + 1).every((step) => step.scheduledDate === project.startDate)).toBe(true);
    expect(changed.steps.slice(periodIndex + 1).every((step) => step.scheduledDate === bidDate)).toBe(true);
    expect(changed.steps.slice(0, -1).map((step) => step.workingDaysToNext)).toEqual(
      changed.steps.slice(0, -1).map((_, index) => index === periodIndex ? 3 : 0),
    );
    expect(await service.get(project.id)).toEqual(changed);
    const reset = await service.resetSchedule(project.id, changed.version);
    expect(reset.steps).toEqual(project.steps);
  });

  it("preserves downstream non-SLA dates even if overwrite confirmation is supplied", async () => {
    const { service } = makeService();
    const { project } = await service.create({ budgetCategory: "SPECIFIC_METHOD_OVER_500K", projectStatusType: "SLA_NON_COMPLIANT", startDate: "2026-07-06" });
    const anchored = await service.adjustStep(project.id, { order: 3, newDate: "2026-07-20", version: project.version, confirmShortening: false, confirmOverwrite: false });
    for (const confirmOverwrite of [false, true]) {
      const current = await service.get(project.id);
      const changed = await service.adjustStep(project.id, { order: 2, newDate: "2026-07-13", version: current.version, confirmShortening: false, confirmOverwrite });
      expect(changed.steps[2]).toEqual(anchored.steps[2]);
    }
  });

  it("moves a conflicting downstream date when saving a non-SLA step", async () => {
    const { service } = makeService(new Set(["2026-07-22"]));
    const { project } = await service.create({ budgetCategory: "SPECIFIC_METHOD_OVER_500K", projectStatusType: "SLA_NON_COMPLIANT", startDate: "2026-07-06" });
    const anchored = await service.adjustStep(project.id, { order: 3, newDate: "2026-07-20", version: project.version, confirmShortening: false, confirmOverwrite: false });
    const changed = await service.adjustStep(project.id, {
      order: 2, newDate: "2026-07-21", version: anchored.version, confirmShortening: false, confirmOverwrite: false,
    });
    expect(changed.steps[1].scheduledDate).toBe("2026-07-21");
    expect(changed.steps[2]).toMatchObject({ scheduledDate: "2026-07-30", isDateManuallyAdjusted: true });
    expect(changed.steps[3].scheduledDate).toBe("2026-07-31");
    expect(await service.get(project.id)).toEqual(changed);
  });

  it.each(BUDGET_CATEGORIES.flatMap((budgetCategory) =>
    PROJECT_STATUS_TYPES.map((projectStatusType) => ({ budgetCategory, projectStatusType })),
  ))("reschedules every stage on the previous date for $budgetCategory ($projectStatusType)", async ({ budgetCategory, projectStatusType }) => {
    const holidays = new Set(["2026-12-25", "2026-12-31", "2027-01-01"]);
    const { service } = makeService(holidays);
    const { project } = await service.create({ budgetCategory, projectStatusType, startDate: "2026-12-23" });
    let version = project.version;
    for (const [index, step] of project.steps.entries()) {
      if (index === 0) continue;
      const newDate = project.steps[index - 1].scheduledDate;
      const newEndDate = isEditableDateRangeMilestone(step.label)
        ? addWorkingDays(newDate, step.workingDaysToNext - 1, holidays)
        : undefined;
      const changed = await service.adjustStep(project.id, {
        order: step.order, newDate, newEndDate, version, confirmShortening: true, confirmOverwrite: true,
      });

      const dates = changed.steps.map((milestone) => milestone.scheduledDate);
      expect(dates.slice(0, index)).toEqual(project.steps.slice(0, index).map((milestone) => milestone.scheduledDate));
      expect(dates[index]).toBe(newDate);
      expect(changed.timelineSummary?.stepWorkingDays[index - 1]).toBe(0);
      let expectedDate = newDate;
      for (const [offset, milestone] of project.steps.slice(index).entries()) {
        const days = offset === 0 && isSelectableDocumentReviewMilestone(milestone) ? 1 : milestone.workingDaysToNext;
        expectedDate = addWorkingDays(expectedDate, days, holidays);
        expect(dates[index + offset + 1] ?? changed.processEndDate).toBe(expectedDate);
      }
      expect(await service.get(project.id)).toEqual(changed);
      version = (await service.resetSchedule(project.id, changed.version)).version;
    }
  });

  it.each(PROJECT_STATUS_TYPES)("keeps a shared publication and bid date when an earlier stage moves for %s", async (projectStatusType) => {
    const holidays = new Set(["2026-12-25", "2026-12-31", "2027-01-01"]);
    const { service } = makeService(holidays);
    const { project } = await service.create({
      budgetCategory: "SPECIFIC_METHOD_UNDER_500K", projectStatusType, startDate: "2026-12-23",
    });
    const sameDayBid = {
      order: 4, newDate: "2026-12-28", version: project.version, confirmShortening: false, confirmOverwrite: false,
    };
    if (projectStatusType === "SLA_COMPLIANT") {
      await expect(service.adjustStep(project.id, sameDayBid)).rejects.toThrow("DURATION_SHORTER_THAN_TEMPLATE");
    }
    const bid = await service.adjustStep(project.id, { ...sameDayBid, confirmShortening: projectStatusType === "SLA_COMPLIANT" });
    expect(bid.steps.slice(2).map((step) => step.scheduledDate))
      .toEqual(["2026-12-28", "2026-12-28", "2026-12-29", "2026-12-30"]);
    expect(bid.processEndDate).toBe("2027-01-04");
    expect(bid.timelineSummary?.slaStatus).toBe("SLA_NON_COMPLIANT");

    const moved = projectStatusType === "SLA_NON_COMPLIANT"
      ? await service.updateDetails(project.id, {
        budgetCategory: project.budgetCategory, startDate: "2026-12-18", version: bid.version, confirmReset: false,
      })
      : await service.adjustStep(project.id, {
        order: 1, newDate: "2026-12-18", version: bid.version, confirmShortening: false, confirmOverwrite: true,
      });
    expect(moved.steps.slice(2, 5).map((step) => step.scheduledDate))
      .toEqual(["2026-12-22", "2026-12-22", "2026-12-23"]);
    expect(moved.steps[2].workingDaysToNext).toBe(0);
    expect(await service.get(project.id)).toEqual(moved);

    const restored = await service.adjustStep(project.id, {
      order: 3, newDate: "2026-12-22", newEndDate: "2026-12-24", version: moved.version,
      confirmShortening: false, confirmOverwrite: true,
    });
    expect(restored.steps[2].workingDaysToNext).toBe(3);
    expect(restored.steps[3].scheduledDate).toBe("2026-12-28");
  });

  it("generates project metadata and a compatibility budget when values are omitted", async () => {
    const { service } = makeService();
    const result = await service.create({
      name: "",
      ownerName: "",
      budgetCategory: "TEN_TO_TWENTY_MILLION",
      startDate: "2026-07-06",
      note: "",
    });

    expect(result.project.name).toBe("Timeline #001");
    expect(result.project.ownerName).toBe("-");
    expect(result.project.departmentName).toBe("-");
    expect(result.project.budget).toBe(10_000_001);
  });

  it("numbers unnamed projects after existing projects and the highest Timeline number", async () => {
    const { service, repository } = makeService();
    const input = {
      budgetCategory: "TEN_TO_TWENTY_MILLION" as const,
      startDate: "2026-07-06",
      note: "",
    };
    await service.create({ ...input, name: "Existing project" });
    await service.create({ ...input, name: "Timeline-A1B2C3D4-06072026" });
    expect((await service.create(input)).project.name).toBe("Timeline #003");

    await service.create({ ...input, name: "Timeline #013" });
    expect((await service.create(input)).project.name).toBe("Timeline #014");

    const earlier = (await service.create({ ...input, name: "Timeline #114" })).project;
    const next = (await service.create({ ...input, name: "   " })).project;
    expect(next.name).toBe("Timeline #115");

    await repository.remove(earlier.id, earlier.version);
    expect((await service.create(input)).project.name).toBe("Timeline #116");

    await service.create({ ...input, name: "Timeline #999" });
    expect((await service.create(input)).project.name).toBe("Timeline #1000");
  });

  it("preserves explicit project metadata and budget values", async () => {
    const { service } = makeService();

    const result = await service.create({
      name: "โครงการทดสอบ",
      ownerName: "คุณสมชาย",
      budget: 29_000_000,
      budgetCategory: "TEN_TO_TWENTY_MILLION",
      startDate: "2026-07-06",
      note: "",
    });

    expect(result.project).toMatchObject({
      name: "โครงการทดสอบ",
      ownerName: "คุณสมชาย",
      budget: 29_000_000,
    });
  });

  it.each(["ONE_TO_FIVE_MILLION", "EBIDDING_PURCHASE"] as const)("rejects %s for a budget of more than 5 million baht", async (budgetCategory) => {
    const { service } = makeService();
    await expect(service.create({ budget: 6_000_000, budgetCategory, startDate: "2026-07-06" })).rejects.toThrow();
  });

  it("creates and reloads an e-bidding purchase project", async () => {
    const { service } = makeService();
    const { project } = await service.create({
      budget: 5_000_000,
      budgetCategory: "EBIDDING_PURCHASE",
      startDate: "2026-07-06",
    });

    const reopened = await service.get(project.id);
    expect(reopened.budgetCategory).toBe("EBIDDING_PURCHASE");
    expect(reopened.steps).toHaveLength(10);
    expect(reopened.timelineSummary).toMatchObject({ workingDays: 29, slaStatus: "SLA_COMPLIANT" });
  });

  it("creates a project with 14 snapshotted milestones", async () => {
    const { service } = makeService();

    const result = await service.create({
      name: "จัดซื้อระบบ",
      ownerName: "คุณสมชาย",
      budget: 29_000_000,
      budgetCategory: "TEN_TO_TWENTY_MILLION",
      startDate: "2026-07-06",
      note: "",
    });

    expect(result.project.steps).toHaveLength(14);
    expect(result.project.steps[0].scheduledDate).toBe("2026-07-06");
    expect(result.project.steps[1].scheduledDate).toBe("2026-07-10");
    expect(result.project.templateVersion).toBe(1);
  });

  it("updates the bid submission time without changing schedule dates", async () => {
    const { service } = makeService();
    const created = await service.create({
      name: "จัดซื้อระบบ",
      ownerName: "คุณสมชาย",
      budget: 6_000_000,
      budgetCategory: "FIVE_TO_TEN_MILLION",
      startDate: "2026-07-06",
      note: "",
    });
    const dates = created.project.steps.map((step) => step.scheduledDate);

    const updated = await service.updateBidSubmissionTime(created.project.id, {
      timeSlot: "AFTERNOON",
      version: created.project.version,
    });

    expect(updated.steps[6].bidSubmissionTimeSlot).toBe("AFTERNOON");
    expect(updated.steps.map((step) => step.scheduledDate)).toEqual(dates);
  });

  it.each([
    ["FIVE_TO_TEN_MILLION", "SLA_COMPLIANT", 5, "2026-10-07", "2026-10-15"],
    ["FIVE_TO_TEN_MILLION", "SLA_NON_COMPLIANT", 5, "2026-10-05", "2026-10-12"],
    ["TEN_TO_TWENTY_MILLION", "SLA_COMPLIANT", 5, "2026-10-07", "2026-10-15"],
    ["TEN_TO_TWENTY_MILLION", "SLA_NON_COMPLIANT", 5, "2026-10-05", "2026-10-12"],
    ["ABOVE_TWENTY_MILLION", "SLA_COMPLIANT", 5, "2026-10-07", "2026-10-15"],
    ["ABOVE_TWENTY_MILLION", "SLA_NON_COMPLIANT", 5, "2026-10-05", "2026-10-12"],
  ] as const)("schedules %s with %s after %i working days for document pickup", async (budgetCategory, status, pickupDays, pickupDate, bidDate) => {
    const { service } = makeService(new Set(["2026-10-13"]));

    const result = await service.create({
      name: "โครงการ e-Bidding",
      ownerName: "ผู้รับผิดชอบ",
      budgetCategory,
      projectStatusType: status,
      startDate: "2026-09-18",
      note: "",
    });

    expect(result.project.steps.find((step) => step.order === 6)).toMatchObject({
      workingDaysToNext: pickupDays,
      scheduledDate: pickupDate,
    });
    expect(result.project.steps.find((step) => step.order === 7)?.scheduledDate).toBe(bidDate);
  });

  it.each(BUDGET_CATEGORIES.flatMap((budgetCategory) =>
    (["SLA_COMPLIANT", "SLA_NON_COMPLIANT"] as const).map((projectStatusType) => ({ budgetCategory, projectStatusType })),
  ))("saves three to five offer-period working days for $budgetCategory ($projectStatusType)", async ({ budgetCategory, projectStatusType }) => {
    const holidays = new Set(["2026-12-31", "2027-01-01", "2027-01-11"]);
    const { service } = makeService(holidays);
    const { project } = await service.create({ budgetCategory, projectStatusType, startDate: "2026-12-14" });
    const periodIndex = project.steps.findIndex((step) => isOfferPeriodMilestone(step.label));
    const period = project.steps[periodIndex];
    const next = project.steps[periodIndex + 1];
    expect(period.workingDaysToNext).toBe(5);
    expect(next.scheduledDate).toBe(addWorkingDays(period.scheduledDate, 5, holidays));

    const newDate = "2027-01-08";
    let changed = project;
    for (const [days, newEndDate, nextDate] of [
      [3, "2027-01-13", "2027-01-14"],
      [4, "2027-01-14", "2027-01-15"],
      [5, "2027-01-15", "2027-01-18"],
    ] as const) {
      changed = await service.adjustStep(project.id, {
        order: period.order, newDate, newEndDate, version: changed.version,
        confirmShortening: false, confirmOverwrite: false,
      });
      expect(changed.steps[periodIndex]).toMatchObject({ scheduledDate: newDate, workingDaysToNext: days });
      expect(changed.steps[periodIndex + 1].scheduledDate).toBe(nextDate);
      expect(changed.timelineSummary?.stepWorkingDays[periodIndex]).toBe(days);
      expect(changed.timelineSummary?.slaStatus).toBe(projectStatusType);
      expect(await service.get(project.id)).toEqual(changed);
    }

    for (const days of [2, 6]) {
      await expect(service.adjustStep(project.id, {
        order: period.order, newDate, newEndDate: addWorkingDays(newDate, days - 1, holidays), version: changed.version,
        confirmShortening: true, confirmOverwrite: true,
      })).rejects.toThrow("OFFER_PERIOD_OUT_OF_RANGE");
      await expect(service.adjustStep(project.id, {
        order: next.order, newDate: addWorkingDays(newDate, days, holidays), version: changed.version,
        confirmShortening: true, confirmOverwrite: true,
      })).rejects.toThrow("OFFER_PERIOD_OUT_OF_RANGE");
    }
    expect(await service.get(project.id)).toEqual(changed);
    const reset = await service.resetSchedule(project.id, changed.version);
    expect(reset.steps).toEqual(project.steps);
  });

  it.each(BUDGET_CATEGORIES.flatMap((budgetCategory) =>
    approvedTemplateStepsForBudgetCategory(budgetCategory)
      .filter((step) => isActivityRangeMilestone(step.label))
      .map((step) => ({ budgetCategory, order: step.order, present: isPresentMilestone(step.label) })),
  ))("saves one day and a multi-day activity range for $budgetCategory step $order", async ({ budgetCategory, order, present }) => {
    const holidays = new Set(["2027-01-11"]);
    const { service } = makeService(holidays);
    const { project } = await service.create({ budgetCategory, startDate: "2026-12-01" });
    const newDate = "2027-01-08";

    const single = await service.adjustStep(project.id, {
      order, newDate, newEndDate: newDate, version: project.version,
      confirmShortening: false, confirmOverwrite: false,
    });
    expect(single.steps[order - 1]).toMatchObject({
      scheduledDate: newDate, workingDaysToNext: 1, isDateManuallyAdjusted: true,
    });
    expect(single.steps[order].scheduledDate).toBe("2027-01-12");
    expect(single.timelineSummary?.stepWorkingDays[order - 1]).toBe(1);
    expect(single.timelineSummary?.slaStatus).toBe(present ? "SLA_COMPLIANT" : "SLA_NON_COMPLIANT");
    expect(await service.get(project.id)).toEqual(single);

    const multiple = await service.adjustStep(project.id, {
      order, newDate, newEndDate: "2027-01-18", version: single.version,
      confirmShortening: false, confirmOverwrite: false,
    });
    expect(multiple.steps[order - 1]).toMatchObject({
      scheduledDate: newDate, workingDaysToNext: 6, isDateManuallyAdjusted: true,
    });
    expect(multiple.steps[order].scheduledDate).toBe("2027-01-19");
    expect(multiple.timelineSummary?.stepWorkingDays[order - 1]).toBe(6);
    expect(multiple.timelineSummary?.slaStatus).toBe("SLA_COMPLIANT");
    expect(await service.get(project.id)).toEqual(multiple);

    const reset = await service.resetSchedule(project.id, multiple.version);
    expect(reset.steps).toEqual(project.steps);
  });

  it("keeps compatible non-SLA dates and moves conflicting stages after a Present range", async () => {
    const { service } = makeService();
    const { project } = await service.create({
      budgetCategory: "SELECTIVE_METHOD", projectStatusType: "SLA_NON_COMPLIANT", startDate: "2026-07-06",
    });
    const next = await service.adjustStep(project.id, {
      order: 9, newDate: "2026-07-31", version: project.version,
      confirmShortening: false, confirmOverwrite: false,
    });
    const fixedReport = await service.adjustStep(project.id, {
      order: 10, newDate: "2026-08-03", version: next.version,
      confirmShortening: false, confirmOverwrite: false,
    });
    const single = await service.adjustStep(project.id, {
      order: 8, newDate: "2026-07-23", newEndDate: "2026-07-23", version: fixedReport.version,
      confirmShortening: false, confirmOverwrite: false,
    });
    expect(single.steps[7]).toMatchObject({ scheduledDate: "2026-07-23", workingDaysToNext: 1 });
    expect(single.steps[8]).toEqual(next.steps[8]);
    expect(await service.get(project.id)).toEqual(single);

    const multiple = await service.adjustStep(project.id, {
      order: 8, newDate: "2026-07-23", newEndDate: "2026-07-24", version: single.version,
      confirmShortening: false, confirmOverwrite: false,
    });
    expect(multiple.steps[7]).toMatchObject({ scheduledDate: "2026-07-23", workingDaysToNext: 2 });
    expect(multiple.steps[8]).toEqual(next.steps[8]);
    expect(await service.get(project.id)).toEqual(multiple);
    const sharedLastDay = await service.adjustStep(project.id, {
      order: 8, newDate: "2026-07-30", newEndDate: "2026-07-31", version: multiple.version,
      confirmShortening: false, confirmOverwrite: false,
    });
    expect(sharedLastDay.steps[7]).toMatchObject({ scheduledDate: "2026-07-30", workingDaysToNext: 2 });
    expect(sharedLastDay.steps[8]).toEqual(next.steps[8]);
    expect(sharedLastDay.timelineSummary?.stepWorkingDays[7]).toBe(1);
    const expanded = await service.adjustStep(project.id, {
      order: 8, newDate: "2026-07-23", newEndDate: "2026-08-03", version: sharedLastDay.version,
      confirmShortening: false, confirmOverwrite: false,
    });
    expect(expanded.steps[7]).toMatchObject({ scheduledDate: "2026-07-23", workingDaysToNext: 8 });
    expect(expanded.steps[8]).toMatchObject({ scheduledDate: "2026-08-04", workingDaysToNext: 1 });
    expect(expanded.steps[9]).toMatchObject({ scheduledDate: "2026-08-05", isDateManuallyAdjusted: true });
    expect(await service.get(project.id)).toEqual(expanded);
  });

  it("restores the e-bidding negotiation's default duration when its chosen range is replaced", async () => {
    const { service } = makeService();
    const { project } = await service.create({ budgetCategory: "EBIDDING_PURCHASE", startDate: "2026-07-06" });
    const selected = await service.adjustStep(project.id, {
      order: 6, newDate: "2026-07-22", newEndDate: "2026-07-22", version: project.version,
      confirmShortening: false, confirmOverwrite: false,
    });
    expect(selected.steps[5].workingDaysToNext).toBe(1);
    const changed = await service.adjustStep(project.id, {
      order: 5, newDate: "2026-07-21", version: selected.version,
      confirmShortening: false, confirmOverwrite: true,
    });
    expect(changed.steps[5]).toMatchObject({ workingDaysToNext: 2, isDateManuallyAdjusted: false });
    expect(changed.steps[6].scheduledDate).toBe("2026-07-24");
  });

  it("rejects a reversed or holiday end date when choosing an activity range", async () => {
    const { service } = makeService(new Set(["2026-07-27"]));
    const { project } = await service.create({ budgetCategory: "ONE_TO_FIVE_MILLION", startDate: "2026-07-06" });
    const input = {
      order: 6, newDate: "2026-07-24", version: project.version,
      confirmShortening: true, confirmOverwrite: true,
    };
    await expect(service.adjustStep(project.id, { ...input, newEndDate: "2026-07-23" }))
      .rejects.toThrow("DATE_RANGE_END_BEFORE_START");
    await expect(service.adjustStep(project.id, { ...input, newEndDate: "2026-07-27" }))
      .rejects.toThrow("DATE_MUST_BE_WORKING_DAY");
    expect((await service.get(project.id)).version).toBe(project.version);
  });

  it("rejects a holiday or weekend as the offer-period end date", async () => {
    const { service } = makeService(new Set(["2026-07-15"]));
    const { project } = await service.create({ budgetCategory: "ONE_TO_FIVE_MILLION", startDate: "2026-07-06" });
    for (const newEndDate of ["2026-07-15", "2026-07-18"]) {
      await expect(service.adjustStep(project.id, {
        order: 3, newDate: "2026-07-13", newEndDate, version: project.version,
        confirmShortening: true, confirmOverwrite: true,
      })).rejects.toThrow("DATE_MUST_BE_WORKING_DAY");
    }
    expect((await service.get(project.id)).version).toBe(project.version);
    await expect(service.adjustStep(project.id, {
      order: 2, newDate: "2026-07-10", newEndDate: "2026-07-14", version: project.version,
      confirmShortening: true, confirmOverwrite: true,
    })).rejects.toThrow("DATE_RANGE_NOT_SUPPORTED");
  });

  it("moves a saved bid date both ways when editing the non-SLA offer range", async () => {
    const { service } = makeService();
    const { project } = await service.create({ budgetCategory: "SELECTIVE_METHOD", projectStatusType: "SLA_NON_COMPLIANT", startDate: "2026-07-06" });
    const bid = await service.adjustStep(project.id, {
      order: 6, newDate: "2026-07-17", version: project.version,
      confirmShortening: false, confirmOverwrite: false,
    });
    expect(bid.steps[4].workingDaysToNext).toBe(4);
    const shorter = await service.adjustStep(project.id, {
      order: 5, newDate: "2026-07-13", newEndDate: "2026-07-15", version: bid.version,
      confirmShortening: false, confirmOverwrite: false,
    });
    expect(shorter.steps[4]).toMatchObject({ scheduledDate: "2026-07-13", workingDaysToNext: 3 });
    expect(shorter.steps[5]).toMatchObject({ scheduledDate: "2026-07-16", isDateManuallyAdjusted: true });
    const restored = await service.adjustStep(project.id, {
      order: 5, newDate: "2026-07-13", newEndDate: "2026-07-17", version: shorter.version,
      confirmShortening: false, confirmOverwrite: false,
    });
    expect(restored.steps[4].workingDaysToNext).toBe(5);
    expect(restored.steps[5]).toMatchObject({ scheduledDate: "2026-07-20", isDateManuallyAdjusted: true });
    expect(restored.steps[6].scheduledDate).toBe("2026-07-21");
    expect(await service.get(project.id)).toEqual(restored);
  });

  it("moves the bid date when an upstream non-SLA edit would shrink the offer period below three days", async () => {
    const { service } = makeService();
    const { project } = await service.create({ budgetCategory: "SELECTIVE_METHOD", projectStatusType: "SLA_NON_COMPLIANT", startDate: "2026-07-06" });
    const bid = await service.adjustStep(project.id, {
      order: 6, newDate: "2026-07-16", version: project.version,
      confirmShortening: false, confirmOverwrite: false,
    });
    expect(bid.steps[4].workingDaysToNext).toBe(3);
    const changed = await service.adjustStep(project.id, {
      order: 4, newDate: "2026-07-13", version: bid.version,
      confirmShortening: false, confirmOverwrite: false,
    });
    expect(changed.steps[4]).toMatchObject({ scheduledDate: "2026-07-14", workingDaysToNext: 3 });
    expect(changed.steps[5]).toMatchObject({ scheduledDate: "2026-07-17", isDateManuallyAdjusted: true });
    expect(await service.get(project.id)).toEqual(changed);
  });

  it("shifts a saved legacy offer window and applies the new limit when the range itself is edited", async () => {
    const { service, repository } = makeService();
    const budgetCategory = "ABOVE_TWENTY_MILLION";
    const { project } = await service.create({ budgetCategory, projectStatusType: "SLA_NON_COMPLIANT", startDate: "2026-07-06" });
    const template = approvedTemplateStepsForBudgetCategory(budgetCategory).map((step) =>
      isOfferPeriodMilestone(step.label) ? {
        ...step,
        label: "กำหนดขอรับ/ซื้อเอกสาร (ผู้สนใจสามารถดาวน์โหลดเอกสารจากเว็บไซต์กรมบัญชีกลาง)",
        workingDaysToNext: 20,
      } : step,
    );
    const oldTimeline = buildTimeline(template, project.startDate, new Set());
    const oldSteps = oldTimeline.milestones.map((step) =>
      step.order === 7 ? { ...step, isDateManuallyAdjusted: true } : step,
    );
    repository.items.set(project.id, { ...project, steps: oldSteps, processEndDate: oldTimeline.processEndDate });
    const opened = await service.get(project.id);
    expect(opened.steps[5].workingDaysToNext).toBe(20);
    expect(opened.version).toBe(project.version);

    const shifted = await service.adjustStep(project.id, {
      order: 5, newDate: opened.steps[5].scheduledDate, version: opened.version,
      confirmShortening: false, confirmOverwrite: false,
    });
    const newDate = shifted.steps[5].scheduledDate;
    expect(newDate).toBe(addWorkingDays(opened.steps[5].scheduledDate, 1, new Set()));
    expect(shifted.steps[5].workingDaysToNext).toBe(20);
    expect(shifted.steps[6].scheduledDate).toBe(addWorkingDays(newDate, 20, new Set()));

    const newEndDate = addWorkingDays(newDate, 3, new Set());
    const changed = await service.adjustStep(project.id, {
      order: 6, newDate, newEndDate, version: shifted.version,
      confirmShortening: false, confirmOverwrite: false,
    });
    expect(changed.steps[5].workingDaysToNext).toBe(4);
    expect(changed.steps[6].scheduledDate).toBe(addWorkingDays(newDate, 4, new Set()));
    expect(await service.get(project.id)).toEqual(changed);
  });

  it("creates a selective procurement method timeline independent of budget range", async () => {
    const { service } = makeService();

    const result = await service.create({
      name: "โครงการวิธีคัดเลือก",
      ownerName: "ผู้รับผิดชอบ",
      budget: 29_000_000,
      budgetCategory: "SELECTIVE_METHOD",
      startDate: "2026-11-25",
      note: "",
    });

    expect(result.project.steps).toHaveLength(13);
    expect(result.project.steps.map((step) => step.workingDaysToNext)).toEqual([
      2, 1, 1, 1, 5, 1, 2, 2, 2, 3, 4, 1, 7,
    ]);
    expect(result.project.steps.slice(1, 4).map((step) => step.scheduledDate)).toEqual([
      "2026-11-27", "2026-11-30", "2026-12-01",
    ]);
  });

  it.each([
    [2, "2026-07-07", 31, "SLA_NON_COMPLIANT"],
    [8, "2026-07-23", 30, "SLA_COMPLIANT"],
  ] as const)("recounts working days and assesses SLA after shortening step %i", async (order, newDate, workingDays, slaStatus) => {
    const { service, repository } = makeService(new Set(["2026-07-08"]));
    const { project } = await service.create({ budgetCategory: "SELECTIVE_METHOD", startDate: "2026-07-06" });
    const initialSummary = (await service.get(project.id)).timelineSummary;
    expect(initialSummary).toMatchObject({ workingDays: 32, slaStatus: "SLA_COMPLIANT" });

    const updated = await service.adjustStep(project.id, {
      order, newDate, version: project.version, confirmShortening: true, confirmOverwrite: false,
    });

    expect(updated.timelineSummary).toMatchObject({ workingDays, slaStatus });
    expect(updated.projectStatusType).toBe("SLA_COMPLIANT");
    expect((await repository.findById(project.id))?.timelineSummary).toBeUndefined();
    expect((await service.get(project.id)).timelineSummary).toEqual(updated.timelineSummary);
    const reset = await service.resetSchedule(project.id, updated.version);
    expect(reset.timelineSummary).toEqual(initialSummary);
  });

  it.each([
    ["ONE_TO_FIVE_MILLION", 4],
    ["FIVE_TO_TEN_MILLION", 7],
    ["TEN_TO_TWENTY_MILLION", 7],
    ["ABOVE_TWENTY_MILLION", 7],
    ["EBIDDING_PURCHASE", 4],
    ["SELECTIVE_METHOD", 6],
    ["SPECIFIC_METHOD_UNDER_500K", 4],
    ["SPECIFIC_METHOD_OVER_500K", 5],
  ] as const)("updates the step duration, total and SLA when moving the bid date for %s", async (budgetCategory, order) => {
    const holidays = new Set(["2026-07-08", "2026-07-28"]);
    const { service } = makeService(holidays);
    const { project } = await service.create({ budgetCategory, startDate: "2026-07-06" });
    const previous = project.steps[order - 2];
    const newDate = addWorkingDays(previous.scheduledDate, 3, holidays);

    const updated = await service.adjustStep(project.id, {
      order, newDate, version: project.version, confirmShortening: false, confirmOverwrite: false,
    });

    expect(updated.steps[order - 1].scheduledDate).toBe(newDate);
    expect(updated.steps[order - 2].workingDaysToNext).toBe(3);
    expect(updated.timelineSummary).toEqual({
      stepWorkingDays: project.steps.map((step) => step.order === previous.order ? 3 : step.workingDaysToNext),
      workingDays: defaultTimelineWorkingDays(budgetCategory) - previous.workingDaysToNext + 3,
      slaStatus: "SLA_COMPLIANT",
    });
    expect((await service.get(project.id)).timelineSummary).toEqual(updated.timelineSummary);
  });

  it("restores the automatic Present duration immediately when an earlier date replaces its selection", async () => {
    const { service } = makeService();
    const { project } = await service.create({ budgetCategory: "SELECTIVE_METHOD", startDate: "2026-07-06" });
    const chosenPresent = await service.adjustStep(project.id, {
      order: 8, newDate: project.steps[7].scheduledDate, version: project.version, confirmShortening: false, confirmOverwrite: false,
    });
    expect(chosenPresent.timelineSummary).toMatchObject({ workingDays: 31, slaStatus: "SLA_COMPLIANT" });

    const updated = await service.adjustStep(project.id, {
      order: 6, newDate: "2026-07-16", version: chosenPresent.version, confirmShortening: false, confirmOverwrite: true,
    });

    expect(updated.steps[7]).toMatchObject({ workingDaysToNext: 2, isDateManuallyAdjusted: false });
    expect(updated.timelineSummary?.stepWorkingDays[7]).toBe(2);
    expect(updated.timelineSummary).toMatchObject({ workingDays: 30, slaStatus: "SLA_COMPLIANT" });
    expect(await service.get(project.id)).toEqual(updated);
  });

  it("keeps a shortened review stage outside SLA after a Present day is selected", async () => {
    const { service } = makeService();
    const { project } = await service.create({ budgetCategory: "SELECTIVE_METHOD", startDate: "2026-07-06" });
    const review = await service.adjustStep(project.id, {
      order: 7, newDate: project.steps[6].scheduledDate, version: project.version, confirmShortening: false, confirmOverwrite: false,
    });
    const present = await service.adjustStep(project.id, {
      order: 8, newDate: review.steps[7].scheduledDate, version: review.version, confirmShortening: false, confirmOverwrite: false,
    });

    expect(review.timelineSummary).toMatchObject({ workingDays: 31, slaStatus: "SLA_NON_COMPLIANT" });
    expect(present.timelineSummary).toMatchObject({ workingDays: 30, slaStatus: "SLA_NON_COMPLIANT" });
  });

  it("flags a shortened stage even when a longer stage offsets it", async () => {
    const { service } = makeService();
    const { project } = await service.create({ budgetCategory: "SELECTIVE_METHOD", startDate: "2026-07-06" });
    const shortened = await service.adjustStep(project.id, {
      order: 2, newDate: "2026-07-07", version: project.version, confirmShortening: true, confirmOverwrite: false,
    });
    const extended = await service.adjustStep(project.id, {
      order: 3, newDate: "2026-07-10", version: shortened.version, confirmShortening: false, confirmOverwrite: false,
    });

    expect(extended.timelineSummary).toMatchObject({ workingDays: 33, slaStatus: "SLA_NON_COMPLIANT" });
  });

  it("keeps a selected committee day and restores its two-day default on reset for the selective method", async () => {
    const { service } = makeService();
    const { project } = await service.create({
      budgetCategory: "SELECTIVE_METHOD",
      startDate: "2026-07-06",
    });

    expect(project.steps[8]).toMatchObject({
      workingDaysToNext: 2,
      isDateManuallyAdjusted: false,
    });

    const selectedPresent = await service.adjustStep(project.id, {
      order: 8,
      newDate: "2026-07-28",
      version: project.version,
      confirmShortening: false,
      confirmOverwrite: false,
    });
    expect(selectedPresent.steps[7]).toMatchObject({
      workingDaysToNext: 1,
      isDateManuallyAdjusted: true,
    });

    const selectedCommittee = await service.adjustStep(project.id, {
      order: 9,
      newDate: "2026-07-31",
      version: selectedPresent.version,
      confirmShortening: false,
      confirmOverwrite: false,
    });

    expect(selectedCommittee.steps[8]).toMatchObject({
      scheduledDate: "2026-07-31",
      workingDaysToNext: 1,
      isDateManuallyAdjusted: true,
    });
    expect(selectedCommittee.steps[9].scheduledDate).toBe("2026-08-03");
    expect(selectedCommittee.steps[10].scheduledDate).toBe("2026-08-06");
    expect(await service.get(project.id)).toEqual(selectedCommittee);

    const reselectedCommittee = await service.adjustStep(project.id, {
      order: 9,
      newDate: "2026-08-04",
      version: selectedCommittee.version,
      confirmShortening: false,
      confirmOverwrite: false,
    });

    expect(reselectedCommittee.steps[8]).toMatchObject({
      scheduledDate: "2026-08-04",
      workingDaysToNext: 1,
      isDateManuallyAdjusted: true,
    });
    expect(reselectedCommittee.steps[9].scheduledDate).toBe("2026-08-05");

    const reset = await service.resetSchedule(project.id, reselectedCommittee.version);

    expect(reset.steps[8]).toMatchObject({
      workingDaysToNext: 2,
      isDateManuallyAdjusted: false,
    });
    expect(reset.steps).toEqual(project.steps);
    expect(reset.processEndDate).toBe(project.processEndDate);
  });

  it("keeps a selected document review day and restores its two-day default for the selective method", async () => {
    const { service } = makeService();
    const { project } = await service.create({ budgetCategory: "SELECTIVE_METHOD", startDate: "2026-07-06" });

    expect(project.steps[6]).toMatchObject({ workingDaysToNext: 2, isDateManuallyAdjusted: false });
    expect(project.steps[7].scheduledDate).toBe("2026-07-23");

    const selected = await service.adjustStep(project.id, {
      order: 7,
      newDate: "2026-07-24",
      version: project.version,
      confirmShortening: false,
      confirmOverwrite: false,
    });

    expect(selected.steps[6]).toMatchObject({
      scheduledDate: "2026-07-24",
      workingDaysToNext: 1,
      isDateManuallyAdjusted: true,
    });
    expect(selected.steps[7].scheduledDate).toBe("2026-07-27");
    const reloaded = await service.get(project.id);
    expect(reloaded.steps[6]).toEqual(selected.steps[6]);
    expect(reloaded.steps[7].scheduledDate).toBe("2026-07-27");

    const reselected = await service.adjustStep(project.id, {
      order: 7,
      newDate: "2026-07-28",
      version: reloaded.version,
      confirmShortening: false,
      confirmOverwrite: false,
    });
    expect(reselected.steps[6].workingDaysToNext).toBe(1);
    expect(reselected.steps[7].scheduledDate).toBe("2026-07-29");

    const reset = await service.resetSchedule(project.id, reselected.version);
    expect(reset.steps).toEqual(project.steps);
    expect(reset.processEndDate).toBe(project.processEndDate);
  });

  it("schedules specific procurement over 500,000 baht through the winner on day 18 and skips holidays before signing", async () => {
    const { service } = makeService(new Set(["2026-07-29"]));
    const { project } = await service.create({
      budgetCategory: "SPECIFIC_METHOD_OVER_500K",
      startDate: "2026-07-03",
    });

    expect(project.steps.map(({ order, workingDaysToNext, scheduledDate }) =>
      [order, workingDaysToNext, scheduledDate],
    )).toEqual([
      [1, 4, "2026-07-03"],
      [2, 2, "2026-07-09"],
      [3, 1, "2026-07-13"],
      [4, 5, "2026-07-14"],
      [5, 1, "2026-07-21"],
      [6, 4, "2026-07-22"],
      [7, 1, "2026-07-28"],
    ]);
    expect(project.steps[2].label).toBe("จัดทำและส่งหนังสือเชิญยื่นเสนอราคาผ่านเว็บไซต์กรมบัญชีกลาง (e-GP)");
    expect(project.steps[6].label).toContain("ประกาศผู้ชนะการเสนอราคา");
    expect(project.processEndDate).toBe("2026-07-30");

    const rescheduled = await service.adjustStep(project.id, {
      order: 7,
      newDate: "2026-07-30",
      version: project.version,
      confirmShortening: false,
      confirmOverwrite: false,
    });
    expect(rescheduled.processEndDate).toBe("2026-07-31");
    await expect(service.adjustEnd(rescheduled.id, "2026-08-03", rescheduled.version, false))
      .rejects.toThrow("SIGNING_DATE_MUST_FOLLOW_WINNER_ANNOUNCEMENT");
    await expect(service.adjustEnd(rescheduled.id, "2026-07-31", rescheduled.version, false))
      .resolves.toMatchObject({ isProcessEndManuallyAdjusted: false, version: rescheduled.version });
  });

  it("schedules specific procurement up to 500,000 baht through the winner on day 10 and skips holidays before signing", async () => {
    const { service } = makeService(new Set(["2026-07-22"]));
    const { project } = await service.create({
      budgetCategory: "SPECIFIC_METHOD_UNDER_500K",
      startDate: "2026-07-08",
    });

    expect(project.budget).toBe(500_000);
    expect(project.steps.map(({ order, workingDaysToNext, scheduledDate }) =>
      [order, workingDaysToNext, scheduledDate],
    )).toEqual([
      [1, 1, "2026-07-08"],
      [2, 1, "2026-07-09"],
      [3, 5, "2026-07-10"],
      [4, 1, "2026-07-17"],
      [5, 1, "2026-07-20"],
      [6, 1, "2026-07-21"],
    ]);
    expect(project.steps[1].label).toBe("ส่งอีเมลเชิญยื่นเสนอราคา");
    expect(project.steps[5].label).toContain("เว็บไซต์กรมบัญชีกลาง (e-GP)");
    expect(project.processEndDate).toBe("2026-07-23");

    const rescheduled = await service.adjustStep(project.id, {
      order: 6,
      newDate: "2026-07-23",
      version: project.version,
      confirmShortening: false,
      confirmOverwrite: false,
    });
    expect(rescheduled.processEndDate).toBe("2026-07-24");
    await expect(service.adjustEnd(rescheduled.id, "2026-07-27", rescheduled.version, false))
      .rejects.toThrow("SIGNING_DATE_MUST_FOLLOW_WINNER_ANNOUNCEMENT");
  });

  it.each([
    ["SPECIFIC_METHOD_OVER_500K", 500_001, 7, "2026-07-29", false],
    ["SPECIFIC_METHOD_OVER_500K", 500_001, 7, "2026-07-29", true],
    ["SPECIFIC_METHOD_UNDER_500K", 500_000, 6, "2026-07-17", false],
    ["SPECIFIC_METHOD_UNDER_500K", 500_000, 6, "2026-07-17", true],
  ] as const)("opens an old %s timeline (%i baht, %i steps, signing %s, manual dates: %s)", async (budgetCategory, budget, stepCount, signingDate, manual) => {
    const { service, repository } = makeService();
    const legacySteps = SELECTIVE_METHOD_TEMPLATE_STEPS.map((step) => {
      if ([2, 3, 11].includes(step.order)) return { ...step, workingDaysToNext: 2 };
      if (step.order === 9) return { ...step, workingDaysToNext: manual ? 1 : 3 };
      if (step.order === 10) return { ...step, workingDaysToNext: 1 };
      return step;
    });
    const legacy = buildTimeline(legacySteps, "2026-07-03", new Set());
    const saved = await repository.create({
      name: "โครงการแม่แบบเก่า",
      ownerName: "ผู้รับผิดชอบ",
      budget,
      budgetCategory,
      startDate: "2026-07-03",
      note: "",
      templateKey: "procurement-29m-v1",
      templateVersion: 1,
      processEndDate: legacy.processEndDate,
      isProcessEndManuallyAdjusted: false,
      scheduleStatus: "NORMAL",
      steps: legacy.milestones.map((step) => step.order === 9 && manual
        ? { ...step, isDateManuallyAdjusted: true }
        : step),
    });

    const opened = await service.get(saved.id);
    let updated = opened;
    if (manual) {
      expect(opened).toMatchObject(saved);
      const rescheduled = await service.adjustStep(saved.id, {
        order: 1,
        newDate: saved.startDate,
        version: opened.version,
        confirmShortening: false,
        confirmOverwrite: true,
      });
      expect(rescheduled.steps[8]).toMatchObject({ workingDaysToNext: 3, isDateManuallyAdjusted: false });
      expect(rescheduled.steps[9].workingDaysToNext).toBe(1);
      updated = await service.resetSchedule(saved.id, rescheduled.version);
    }
    expect(updated.steps).toHaveLength(stepCount);
    expect(updated.processEndDate).toBe(signingDate);
    expect(updated.version).toBe(saved.version + (manual ? 2 : 1));
    const stored = await repository.findById(saved.id);
    expect({ ...stored, timelineSummary: updated.timelineSummary }).toEqual(updated);
    expect(await service.get(saved.id)).toEqual(updated);
  });

  it("schedules non-SLA announcements after three working days and recalculates downstream dates", async () => {
    const { service } = makeService(new Set(["2026-07-07"]));

    const result = await service.create({
      name: "โครงการไม่เป็นไปตาม SLA",
      ownerName: "ผู้รับผิดชอบ",
      budget: 29_000_000,
      budgetCategory: "TEN_TO_TWENTY_MILLION",
      projectStatusType: "SLA_NON_COMPLIANT",
      startDate: "2026-07-06",
      note: "",
    });

    expect(result.project.projectStatusType).toBe("SLA_NON_COMPLIANT");
    expect(result.project.steps).toHaveLength(14);
    expect(result.project.steps[1].scheduledDate).toBe("2026-07-10");
    expect(result.project.steps[4].scheduledDate).toBe("2026-07-21");
    expect(result.project.steps[10]).toMatchObject({
      scheduledDate: "2026-08-07",
      workingDaysToNext: 3,
    });
    expect(result.project.steps[12].scheduledDate).toBe("2026-08-17");
    expect(result.project.processEndDate).toBe("2026-08-27");

    const reset = await service.resetSchedule(result.project.id, result.project.version);
    expect(reset.steps).toEqual(result.project.steps);
    expect(reset.processEndDate).toBe("2026-08-27");
  });

  it("creates the reduced timeline and schedules the announcement after four working days", async () => {
    const { service } = makeService(new Set(["2026-07-07"]));

    const result = await service.create({
      name: "โครงการช่วงหนึ่ง",
      ownerName: "ผู้รับผิดชอบ",
      budget: 2_000_000,
      budgetCategory: "ONE_TO_FIVE_MILLION",
      startDate: "2026-07-06",
      note: "",
    });

    expect(result.project.steps).toHaveLength(11);
    expect(result.project.steps.map((step) => step.workingDaysToNext)).toEqual([
      4, 1, 5, 1, 1, 3, 2, 3, 4, 1, 7,
    ]);
    expect(result.project.steps[1].scheduledDate).toBe("2026-07-13");
    expect(result.project.steps[7].scheduledDate).toBe("2026-07-30");
    expect(result.project.steps[8].scheduledDate).toBe("2026-08-04");
    expect(result.project.steps.some((step) => step.label.includes("ประกาศร่าง"))).toBe(false);
    expect(result.project.steps.some((step) => step.label.includes("เผยแพร่ร่าง"))).toBe(false);
  });

  it("rejects a configured holiday as the project start", async () => {
    const { service } = makeService(new Set(["2026-07-28"]));

    await expect(
      service.create({
        name: "จัดซื้อระบบ",
        ownerName: "คุณสมชาย",
        budget: 1_000_000,
        budgetCategory: "ONE_TO_FIVE_MILLION",
        startDate: "2026-07-28",
        note: "",
      }),
    ).rejects.toThrow("START_DATE_MUST_BE_WORKING_DAY");
  });

  it("adjusts a milestone and recalculates all later dates", async () => {
    const { service } = makeService();
    const created = await service.create({
      name: "จัดซื้อระบบ",
      ownerName: "คุณสมชาย",
      budget: 29_000_000,
      budgetCategory: "TEN_TO_TWENTY_MILLION",
      startDate: "2026-07-06",
      note: "",
    });

    const changed = await service.adjustStep(created.project.id, {
      order: 2,
      newDate: "2026-07-14",
      version: created.project.version,
      confirmShortening: false,
      confirmOverwrite: false,
    });

    expect(changed.steps[1].scheduledDate).toBe("2026-07-14");
    expect(changed.steps[2].scheduledDate).toBe("2026-07-15");
    expect(changed.version).toBe(2);
  });

  it("rejects stale project versions", async () => {
    const { service } = makeService();
    const created = await service.create({
      name: "จัดซื้อระบบ",
      ownerName: "คุณสมชาย",
      budget: 1_000_000,
      budgetCategory: "ONE_TO_FIVE_MILLION",
      startDate: "2026-07-06",
      note: "",
    });
    await service.resetSchedule(created.project.id, created.project.version);

    await expect(
      service.resetSchedule(created.project.id, created.project.version),
    ).rejects.toThrow("PROJECT_VERSION_CONFLICT");
  });

  it.each([false, true])("resets a saved small-budget timeline to include committee documents (split opening: %s)", async (splitOpening) => {
    const { service, repository } = makeService();
    const currentSteps = approvedTemplateStepsForBudgetCategory("ONE_TO_FIVE_MILLION");
    const openingSteps = splitOpening
      ? [APPROVED_TEMPLATE_STEPS[0], APPROVED_TEMPLATE_STEPS[3]]
      : [currentSteps[0]];
    const legacySteps = [
      ...openingSteps,
      ...currentSteps.slice(1, 6),
      { ...currentSteps[6], workingDaysToNext: 4 },
      ...currentSteps.slice(8),
    ].map((step, index) => ({ ...step, order: index + 1 }));
    const oldTimeline = buildTimeline(legacySteps, "2026-07-06", new Set());
    const oldProject = await repository.create({
      name: "โครงการแม่แบบเก่า",
      ownerName: "ผู้รับผิดชอบ",
      budget: 2_000_000,
      budgetCategory: "ONE_TO_FIVE_MILLION",
      startDate: "2026-07-06",
      note: "",
      templateKey: "procurement-29m-v1",
      templateVersion: 1,
      processEndDate: oldTimeline.processEndDate,
      isProcessEndManuallyAdjusted: false,
      scheduleStatus: "NORMAL",
      steps: oldTimeline.milestones,
    });

    expect(await service.get(oldProject.id)).toMatchObject(oldProject);
    const reset = await service.resetSchedule(oldProject.id, oldProject.version);

    expect(reset.steps).toHaveLength(11);
    expect(reset.steps.map((step) => step.workingDaysToNext)).toEqual([
      4, 1, 5, 1, 1, 3, 2, 3, 4, 1, 7,
    ]);
    expect(reset.steps.map((step) => step.order)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    ]);
    expect(reset.steps[7].label).toContain("แบบแจ้งเหตุผลเพิ่มเติม");
  });

  it("searches by owner and date overlap", async () => {
    const { service } = makeService();
    await service.create({
      name: "จัดซื้อระบบ",
      ownerName: "คุณสมชาย",
      budget: 1_000_000,
      budgetCategory: "ONE_TO_FIVE_MILLION",
      startDate: "2026-07-06",
      note: "",
    });

    const result = await service.list({
      query: "สมชาย",
      from: "2026-07-01",
      to: "2026-08-31",
    });

    expect(result).toHaveLength(1);
  });

  it("updates project details and recalculates from a new start date", async () => {
    const { service } = makeService();
    const created = await service.create({
      name: "ชื่อเดิม",
      ownerName: "ผู้รับผิดชอบเดิม",
      budget: 1_000_000,
      budgetCategory: "ONE_TO_FIVE_MILLION",
      startDate: "2026-07-06",
      note: "",
    });

    const changed = await service.updateDetails(created.project.id, {
      name: "ชื่อใหม่",
      ownerName: "ผู้รับผิดชอบใหม่",
      budget: 2_000_000,
      budgetCategory: "ONE_TO_FIVE_MILLION",
      startDate: "2026-07-07",
      note: "หมายเหตุใหม่",
      version: created.project.version,
      confirmReset: true,
    });

    expect(changed).toMatchObject({
      name: "ชื่อใหม่",
      ownerName: "ผู้รับผิดชอบใหม่",
      budget: 2_000_000,
      startDate: "2026-07-07",
      version: 2,
    });
    expect(changed.steps.every((step) => !step.isDateManuallyAdjusted)).toBe(
      true,
    );
  });

  it("updates the name and department without changing saved dates, status, or omitted details", async () => {
    const { service, repository } = makeService();
    const { project } = await service.create({
      name: "ชื่อเดิม",
      departmentName: "ฝ่ายเดิม",
      ownerName: "ผู้รับผิดชอบ",
      budget: 3_000_000,
      budgetCategory: "ONE_TO_FIVE_MILLION",
      projectStatusType: "SLA_NON_COMPLIANT",
      startDate: "2026-07-06",
      note: "หมายเหตุเดิม",
    });
    const changedStep = await service.adjustStep(project.id, {
      order: 2,
      newDate: "2026-07-10",
      version: project.version,
      confirmShortening: false,
      confirmOverwrite: false,
    });
    const changedEnd = await service.adjustEnd(project.id, "2026-12-01", changedStep.version, false);
    const needsReview = { ...changedEnd, scheduleStatus: "NEEDS_REVIEW" } as const;
    repository.items.set(project.id, needsReview);

    const changed = await service.updateDetails(project.id, {
      name: "ชื่อใหม่",
      departmentName: "ฝ่ายใหม่",
      budgetCategory: project.budgetCategory,
      startDate: project.startDate,
      version: needsReview.version,
      confirmReset: false,
    });

    expect(changed).toEqual({
      ...needsReview,
      name: "ชื่อใหม่",
      departmentName: "ฝ่ายใหม่",
      version: needsReview.version + 1,
    });
  });

  it("requires boolean confirmation for a method change before rebuilding the saved schedule", async () => {
    const { service, repository } = makeService(new Set(["2026-07-08"]));
    const { project } = await service.create({
      budgetCategory: "SPECIFIC_METHOD_OVER_500K",
      startDate: "2026-07-03",
    });
    const saved = await service.adjustStep(project.id, {
      order: 7,
      newDate: "2026-07-31",
      version: project.version,
      confirmShortening: false,
      confirmOverwrite: false,
    });
    const changeMethod = {
      budgetCategory: "SPECIFIC_METHOD_UNDER_500K",
      startDate: saved.startDate,
      version: saved.version,
    } as const;

    await expect(service.updateDetails(saved.id, { ...changeMethod, confirmReset: false }))
      .rejects.toThrow("SCHEDULE_RESET_CONFIRMATION_REQUIRED");
    // JSON request bodies can carry a truthy string despite the TypeScript input type.
    const invalidConfirmation = JSON.parse('{"confirmReset":"true"}');
    await expect(service.updateDetails(saved.id, { ...changeMethod, ...invalidConfirmation }))
      .rejects.toThrow("SCHEDULE_RESET_CONFIRMATION_REQUIRED");
    const stored = await repository.findById(saved.id);
    expect({ ...stored, timelineSummary: saved.timelineSummary }).toEqual(saved);

    const changed = await service.updateDetails(saved.id, { ...changeMethod, confirmReset: true });

    expect(changed).toMatchObject({
      budget: 500_000,
      budgetCategory: "SPECIFIC_METHOD_UNDER_500K",
      startDate: "2026-07-03",
      processEndDate: "2026-07-20",
      isProcessEndManuallyAdjusted: false,
      scheduleStatus: "NORMAL",
      version: saved.version + 1,
    });
    expect(changed.steps).toHaveLength(6);
    expect(changed.steps[5].scheduledDate).toBe("2026-07-17");
    expect(changed.steps.every((step) => !step.isDateManuallyAdjusted)).toBe(true);
    expect(await service.get(saved.id)).toEqual(changed);
    await expect(service.updateDetails(saved.id, { ...changeMethod, confirmReset: true }))
      .rejects.toThrow("PROJECT_VERSION_CONFLICT");
  });

  it("preserves the selective method's two-day Present window after reloading a changed method", async () => {
    const { service } = makeService();
    const { project } = await service.create({
      budgetCategory: "SPECIFIC_METHOD_OVER_500K",
      startDate: "2026-07-06",
    });
    const changed = await service.updateDetails(project.id, {
      budgetCategory: "SELECTIVE_METHOD",
      startDate: project.startDate,
      version: project.version,
      confirmReset: true,
    });

    expect(changed.steps[7].workingDaysToNext).toBe(2);
    expect(await service.get(project.id)).toEqual(changed);
  });
});
