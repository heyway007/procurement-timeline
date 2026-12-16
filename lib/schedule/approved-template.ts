import type { BudgetCategory } from "@/lib/projects/budget-category";
import type { ProjectStatusType } from "@/lib/projects/project-status";
import type { TemplateStep } from "./types";
import {
  DOCUMENT_REVIEW_WINDOW_WORKING_DAYS,
  isPresentMilestone,
  NEGOTIATION_WINDOW_WORKING_DAYS,
  PRESENT_WINDOW_WORKING_DAYS,
  SELECTIVE_PRESENT_WINDOW_WORKING_DAYS,
} from "./milestone-kind";

export const APPROVED_TEMPLATE_KEY = "procurement-29m-v1";

export const EBIDDING_COMMITTEE_REPORT_DETAILS =
  "รายงานการประชุมผลการพิจารณา • แบบแจ้งเหตุผลเพิ่มเติม";
const COMMITTEE_REPORT_DOCUMENTS_WORKING_DAYS = 3;

export const APPROVED_TEMPLATE_STEPS = [
  {
    order: 1,
    workingDaysToNext: 4,
    label:
      "จัดทำรายงานขอซื้อขอจ้าง + คำสั่งแต่งตั้งกรรมการ",
  },
  {
    order: 2,
    workingDaysToNext: 1,
    label: "ประกาศร่างประกาศและเอกสารประกวดราคาเพื่อรับฟังคำวิจารณ์",
  },
  {
    order: 3,
    workingDaysToNext: 3,
    label: "เผยแพร่ร่างประกาศและเอกสารประกวดราคาเพื่อรับฟังคำวิจารณ์",
  },
  {
    order: 4,
    workingDaysToNext: 4,
    label: "จัดทำเอกสารประกาศ + ประกวดราคา",
  },
  {
    order: 5,
    workingDaysToNext: 1,
    label: "ประกาศประกวดราคาขึ้นบนเว็บไซต์กรมบัญชีกลาง",
  },
  {
    order: 6,
    workingDaysToNext: 5,
    label:
      "กำหนดขอรับ/ซื้อเอกสาร (ผู้สนใจสามารถดาวน์โหลดเอกสารจากเว็บไซต์กรมบัญชีกลาง)",
  },
  {
    order: 7,
    workingDaysToNext: 1,
    bidSubmissionTimeSlot: "MORNING",
    label:
      "กำหนดวันเสนอราคา (ตั้งแต่เวลา 8.30 น. - 12.00 น.) ผู้ยื่นใบเสนอราคาผ่านเว็บไซต์ของกรมบัญชีกลางเท่านั้น",
  },
  {
    order: 8,
    workingDaysToNext: 1,
    label: "ตรวจสอบเอกสารเสนอราคา (8.30 น. - 12.00 น.)",
  },
  {
    order: 9,
    workingDaysToNext: PRESENT_WINDOW_WORKING_DAYS,
    label: "กำหนดวันเวลาในการ Present (เลือกวันใดวันหนึ่ง)",
  },
  {
    order: 10,
    workingDaysToNext: NEGOTIATION_WINDOW_WORKING_DAYS,
    label: "คณะกรรมการฯ พิจารณาคัดเลือกผู้ชนะ + ต่อรองราคา",
  },
  {
    order: 11,
    workingDaysToNext: COMMITTEE_REPORT_DOCUMENTS_WORKING_DAYS,
    label: `จัดทำเอกสาร ${EBIDDING_COMMITTEE_REPORT_DETAILS}`,
  },
  {
    order: 12,
    workingDaysToNext: 4,
    label:
      "จัดทำเอกสารรายงานผลการพิจารณา + ประกาศผู้ชนะ",
  },
  {
    order: 13,
    workingDaysToNext: 1,
    label: "ประกาศผู้ชนะบนเว็บไซต์",
  },
  {
    order: 14,
    workingDaysToNext: 7,
    label:
      "ระยะเวลาอุทธรณ์และติดต่อให้ผู้รับจ้างนำส่งเอกสารเพื่อทำสัญญาและวางหลักประกันสัญญา",
  },
] satisfies TemplateStep[];

// Match the source labels because the small-budget template renumbers its steps.
const NON_SLA_DOCUMENT_PREPARATION_LABELS = new Set<string>([
  APPROVED_TEMPLATE_STEPS[0].label,
  APPROVED_TEMPLATE_STEPS[3].label,
  APPROVED_TEMPLATE_STEPS[11].label,
]);

export const SELECTIVE_METHOD_TEMPLATE_STEPS = [
  { order: 1, workingDaysToNext: 2, label: "จัดทำเอกสาร รายงานขอซื้อขอจ้าง แต่งตั้งคณะกรรมการ" },
  { order: 2, workingDaysToNext: 1, label: "จัดทำเอกสาร รายงานการประชุมคัดเลือกรายชื่อผู้ยื่นเสนอราคา" },
  { order: 3, workingDaysToNext: 1, label: "จัดทำเอกสาร หนังสือเชิญยื่นเสนอราคาจำนวนอย่างน้อย 3 ราย" },
  { order: 4, workingDaysToNext: 1, label: "จัดส่งหนังสือเชิญยื่นเสนอราคา ทาง E-Mail" },
  { order: 5, workingDaysToNext: 5, label: "เว้นระยะเวลาในการยื่นเสนอราคา" },
  { order: 6, workingDaysToNext: 1, label: "กำหนดวันยื่นเสนอราคา เวลา 8.30-16.30 น." },
  { order: 7, workingDaysToNext: DOCUMENT_REVIEW_WINDOW_WORKING_DAYS, label: "ตรวจสอบเอกสารเสนอราคา เลือกวันใดวันหนึ่ง" },
  { order: 8, workingDaysToNext: SELECTIVE_PRESENT_WINDOW_WORKING_DAYS, label: "กำหนดวันนัดในการเสนอข้อมูลทางเทคนิค (Present) เลือกวันใดวันหนึ่ง" },
  { order: 9, workingDaysToNext: NEGOTIATION_WINDOW_WORKING_DAYS, label: "คณะกรรมการฯ พิจารณาคัดเลือกผู้ชนะ ต่อรองราคา" },
  { order: 10, workingDaysToNext: COMMITTEE_REPORT_DOCUMENTS_WORKING_DAYS, label: "จัดทำเอกสาร รายงานการประชุมและรายงานผลการพิจารณา แบบแจ้งเหตุผลเพิ่มเติม" },
  { order: 11, workingDaysToNext: 4, label: "จัดทำเอกสาร รายงานผลพิจารณา ประกาศผู้ชนะ" },
  { order: 12, workingDaysToNext: 1, label: "ประกาศผู้ชนะการเสนอราคา บนเว็บไซต์กรมบัญชีกลาง (e-GP)" },
  { order: 13, workingDaysToNext: 7, label: "ระยะเวลาอุทธรณ์ ติดต่อให้ผู้รับจ้างนำส่งเอกสารเพื่อทำสัญญาและวางหลักประกันสัญญา" },
] satisfies TemplateStep[];

const SPECIFIC_UNDER_500K_TEMPLATE_STEPS = [
  { order: 1, workingDaysToNext: 1, label: "จัดทำเอกสาร รายงานขอซื้อขอจ้าง แต่งตั้งคณะกรรมการ" },
  { order: 2, workingDaysToNext: 1, label: "ส่งอีเมลเชิญยื่นเสนอราคา" },
  { order: 3, workingDaysToNext: 3, label: "เว้นระยะเวลาในการยื่นเสนอราคา" },
  { order: 4, workingDaysToNext: 1, label: "กำหนดวันยื่นเสนอราคา เวลา 8.30-16.30 น." },
  { order: 5, workingDaysToNext: 1, label: "จัดทำเอกสาร รายงานผลพิจารณา ประกาศผู้ชนะ" },
  { order: 6, workingDaysToNext: 1, label: "ประกาศผู้ชนะการเสนอราคา บนเว็บไซต์กรมบัญชีกลาง (e-GP)" },
] satisfies TemplateStep[];

const SPECIFIC_OVER_500K_TEMPLATE_STEPS = [
  { order: 1, workingDaysToNext: 4, label: "จัดทำเอกสาร รายงานขอซื้อขอจ้าง แต่งตั้งคณะกรรมการ" },
  { order: 2, workingDaysToNext: 2, label: "จัดทำเอกสาร รายงานการประชุมคัดเลือกรายชื่อผู้ยื่นเสนอราคา" },
  { order: 3, workingDaysToNext: 1, label: "จัดทำและส่งหนังสือเชิญยื่นเสนอราคาผ่านเว็บไซต์กรมบัญชีกลาง (e-GP)" },
  { order: 4, workingDaysToNext: 3, label: "เว้นระยะเวลาในการยื่นเสนอราคา" },
  { order: 5, workingDaysToNext: 1, label: "กำหนดวันยื่นเสนอราคา เวลา 8.30-16.30 น." },
  { order: 6, workingDaysToNext: 4, label: "จัดทำเอกสาร รายงานผลพิจารณา ประกาศผู้ชนะ" },
  { order: 7, workingDaysToNext: 1, label: "ประกาศผู้ชนะการเสนอราคา บนเว็บไซต์กรมบัญชีกลาง (e-GP)" },
] satisfies TemplateStep[];

const SPECIFIC_METHOD_TEMPLATES: Partial<Record<BudgetCategory, TemplateStep[]>> = {
  SPECIFIC_METHOD_UNDER_500K: SPECIFIC_UNDER_500K_TEMPLATE_STEPS,
  SPECIFIC_METHOD_OVER_500K: SPECIFIC_OVER_500K_TEMPLATE_STEPS,
};

const LEGACY_SPECIFIC_METHOD_STEP_COUNT = 13;

type ProjectTemplateSnapshot = {
  budgetCategory: BudgetCategory;
  steps: readonly TemplateStep[];
};

export function usesCurrentSpecificMethodTemplate(project: ProjectTemplateSnapshot): boolean {
  return project.steps.length === SPECIFIC_METHOD_TEMPLATES[project.budgetCategory]?.length;
}

export function usesLegacySpecificMethodTemplate(project: ProjectTemplateSnapshot): boolean {
  return SPECIFIC_METHOD_TEMPLATES[project.budgetCategory] !== undefined &&
    project.steps.length === LEGACY_SPECIFIC_METHOD_STEP_COUNT;
}

export function timelineWorkingDays(project: ProjectTemplateSnapshot): number {
  const { steps } = project;
  if (usesCurrentSpecificMethodTemplate(project)) {
    // Count the opening day through the winner announcement. Signing is separate.
    return steps.slice(0, -1).reduce((sum, step) => sum + step.workingDaysToNext, 1);
  }
  return steps.reduce((sum, step) => sum + step.workingDaysToNext, 0);
}

export function approvedTemplateStepsForBudgetCategory(
  budgetCategory: BudgetCategory,
): TemplateStep[] {
  if (budgetCategory === "SELECTIVE_METHOD") {
    return SELECTIVE_METHOD_TEMPLATE_STEPS;
  }
  const specificMethodTemplate = SPECIFIC_METHOD_TEMPLATES[budgetCategory];
  if (specificMethodTemplate) {
    return specificMethodTemplate;
  }
  if (budgetCategory === "ONE_TO_FIVE_MILLION") {
    return smallBudgetTemplateSteps();
  }
  if (budgetCategory === "EBIDDING_PURCHASE") {
    return smallBudgetTemplateSteps()
      .filter((step) => !isPresentMilestone(step.label))
      .map((step, index) => ({ ...step, order: index + 1 }));
  }
  if (budgetCategory === "FIVE_TO_TEN_MILLION") {
    return documentPickupDurationTemplate(10);
  }
  if (budgetCategory === "TEN_TO_TWENTY_MILLION") {
    return documentPickupDurationTemplate(12);
  }
  return documentPickupDurationTemplate(20);
}

export function approvedTemplateStepsForProjectStatus(
  projectStatusType: ProjectStatusType | undefined,
  budgetCategory: BudgetCategory,
): TemplateStep[] {
  const steps = approvedTemplateStepsForBudgetCategory(budgetCategory);
  return projectStatusType === "SLA_NON_COMPLIANT"
    ? steps.map((step) => ({
        ...step,
        workingDaysToNext: NON_SLA_DOCUMENT_PREPARATION_LABELS.has(step.label)
          ? 3
          : step.workingDaysToNext,
      }))
    : steps;
}

export function defaultTimelineWorkingDays(
  budgetCategory: BudgetCategory,
  projectStatusType?: ProjectStatusType,
): number {
  return timelineWorkingDays({
    budgetCategory,
    steps: approvedTemplateStepsForProjectStatus(projectStatusType, budgetCategory),
  });
}

function documentPickupDurationTemplate(workingDaysToNext: number): TemplateStep[] {
  return APPROVED_TEMPLATE_STEPS.map((step) =>
    step.order === 6 ? { ...step, workingDaysToNext } : step,
  );
}

function smallBudgetTemplateSteps(): TemplateStep[] {
  return [
    mergedSmallBudgetOpeningStep(),
    stepFromApprovedTemplate(2, 5),
    stepFromApprovedTemplate(3, 6),
    stepFromApprovedTemplate(4, 7),
    stepFromApprovedTemplate(5, 8),
    stepFromApprovedTemplate(6, 9),
    stepFromApprovedTemplate(7, 10),
    stepFromApprovedTemplate(8, 11),
    stepFromApprovedTemplate(9, 12),
    stepFromApprovedTemplate(10, 13),
    stepFromApprovedTemplate(11, 14),
  ];
}

function mergedSmallBudgetOpeningStep(): TemplateStep {
  const reportStep = stepFromApprovedTemplate(1, 1);
  const announcementStep = stepFromApprovedTemplate(1, 4);
  return {
    ...reportStep,
    label: `${reportStep.label} + ${announcementStep.label}`,
    workingDaysToNext: 4,
  };
}

function stepFromApprovedTemplate(order: number, approvedOrder: number): TemplateStep {
  const source = APPROVED_TEMPLATE_STEPS.find((step) => step.order === approvedOrder);
  if (!source) throw new Error("APPROVED_TEMPLATE_STEP_NOT_FOUND");
  return { ...source, order };
}
