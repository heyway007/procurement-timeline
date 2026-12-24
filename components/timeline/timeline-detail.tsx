"use client";

import Link from "next/link";
import Image from "next/image";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import {
  faArrowLeft,
  faBuilding,
  faBullhorn,
  faCalendarCheck,
  faCalendarDays,
  faCartShopping,
  faClock,
  faCircleInfo,
  faFileLines,
  faGlobe,
  faHandshake,
  faHourglassHalf,
  faPenToSquare,
  faPersonChalkboard,
  faPrint,
  faRotateLeft,
  faSackDollar,
  faShieldHalved,
  faTimeline,
  faTrashCan,
  faUsers,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import Swal from "sweetalert2";
import { DateRangeCalendar } from "@/components/timeline/date-range-calendar";
import { ProjectDetailsEditor } from "@/components/timeline/project-details-editor";
import type { ProjectRecord } from "@/lib/projects/types";
import { formatProjectName } from "@/lib/projects/name";
import { budgetCategoryLabel } from "@/lib/projects/budget-category";
import { summarizeTimeline } from "@/lib/projects/timeline-summary";
import {
  adjustProjectStep,
  ApiError,
  deleteProject,
  getProject,
  handleSessionResponse,
  resetProjectSchedule,
  updateBidSubmissionTime,
} from "@/lib/ui/api-client";
import {
  EBIDDING_COMMITTEE_REPORT_DETAILS,
  usesCurrentSpecificMethodTemplate,
} from "@/lib/schedule/approved-template";
import { addWorkingDays } from "@/lib/schedule/date";
import { projectStatusTypeLabel } from "@/lib/projects/project-status";
import {
  BID_SUBMISSION_TIME_LABELS,
  bidSubmissionTimeLabel,
  DEFAULT_OFFER_PERIOD_WORKING_DAYS,
  effectiveBidSubmissionTimeSlot,
  isActivityRangeMilestone,
  isBidSubmissionMilestone,
  isEditableDateRangeMilestone,
  isOfferPeriodMilestone,
  isOfferPeriodWorkingDays,
  isPresentMilestone,
  isSelectableDocumentReviewMilestone,
  MAX_OFFER_PERIOD_WORKING_DAYS,
  MIN_OFFER_PERIOD_WORKING_DAYS,
  OFFER_PERIOD_LABEL,
  type BidSubmissionTimeSlot,
} from "@/lib/schedule/milestone-kind";
import {
  formatThaiDateRangeWithWeekday,
  formatThaiDateWithWeekday,
  isWeekendIso,
  previousWorkingDate,
  shiftCalendarMonth,
} from "@/lib/ui/date-format";

type AdjustStep = (
  order: number,
  newDate: string,
  version: number,
  confirmShortening: boolean,
  confirmOverwrite: boolean,
  newEndDate?: string,
) => Promise<ProjectRecord>;

type EditContext = {
  order: number;
  date: string;
  endDate?: string;
  version: number;
};

type TimelineDetailProps = {
  projectId: string;
  initialProject?: ProjectRecord;
  onAdjustStep?: AdjustStep;
  onResetSchedule?: (version: number) => Promise<ProjectRecord>;
  onDeleteProject?: (version: number) => Promise<void>;
  onUpdateBidSubmissionTime?: (
    slot: BidSubmissionTimeSlot,
    version: number,
  ) => Promise<ProjectRecord>;
  onNavigateHome?: () => void;
};

function collectTimelineYears(project: ProjectRecord): number[] {
  const dates = [
    project.processEndDate,
    ...project.steps.map((step) => step.scheduledDate),
  ];
  return [...new Set(dates.map((date) => Number(date.slice(0, 4))))].sort();
}

function isDateRangeMilestone(project: ProjectRecord, order: number): boolean {
  if (project.budgetCategory === "ONE_TO_FIVE_MILLION") {
    return order === 3 || order === 7;
  }
  if (project.budgetCategory === "SELECTIVE_METHOD" || project.budgetCategory === "SPECIFIC_METHOD_UNDER_500K" || project.budgetCategory === "SPECIFIC_METHOD_OVER_500K") {
    return order === 5 || order === 7 || order === 8 || order === 9;
  }
  return order === 3 || order === 6;
}

function scheduledRangeDays(project: ProjectRecord, step: ProjectRecord["steps"][number], workingDays: number): number {
  const mayShareLastDay = project.projectStatusType === "SLA_NON_COMPLIANT" &&
    step.isDateManuallyAdjusted && isActivityRangeMilestone(step.label);
  return Math.min(step.workingDaysToNext, workingDays + (mayShareLastDay ? 1 : 0));
}

type StepTooltipPosition = {
  left: number;
  top: number;
  width: number;
  arrowLeft: number;
  placement: "above" | "below";
};

type StepPresentation = {
  title: string;
  subtitle?: string;
  icon?: IconDefinition;
};

const SELECTIVE_METHOD_STEP_PRESENTATIONS: Record<number, StepPresentation> = {
  1: { title: "จัดทำเอกสาร", subtitle: "รายงานขอซื้อขอจ้าง • แต่งตั้งคณะกรรมการ" },
  2: { title: "จัดทำเอกสาร", subtitle: "รายงานการประชุมคัดเลือกรายชื่อผู้ยื่นเสนอราคา" },
  3: { title: "จัดทำเอกสาร", subtitle: "หนังสือเชิญยื่นเสนอราคาจำนวนอย่างน้อย 3 ราย" },
  4: { title: "จัดส่งหนังสือเชิญยื่นเสนอราคา", subtitle: "ทาง E-Mail" },
  5: { title: OFFER_PERIOD_LABEL, icon: faClock },
  6: { title: "กำหนดวันยื่นเสนอราคา", subtitle: "เวลา 8.30-16.30 น." },
  7: { title: "ตรวจสอบเอกสารเสนอราคา", subtitle: "เลือกวันใดวันหนึ่ง" },
  8: { title: "กำหนดวันเวลาในการนำเสนอข้อเทคนิค (Present)", subtitle: "เลือกวันเดียวหรือช่วงวันที่" },
  9: { title: "คณะกรรมการฯ พิจารณาคัดเลือกผู้ชนะ • ต่อรองราคา" },
  10: { title: "จัดทำเอกสาร", subtitle: "รายงานการประชุมและรายงานผลการพิจารณา • แบบแจ้งเหตุผลเพิ่มเติม" },
  11: { title: "จัดทำเอกสาร", subtitle: "รายงานผลพิจารณา • ประกาศผู้ชนะ" },
  12: { title: "ประกาศผู้ชนะการเสนอราคา", subtitle: "บนเว็บไซต์กรมบัญชีกลาง (e-GP)" },
  13: { title: "ระยะเวลาอุทธรณ์", subtitle: "ติดต่อให้ผู้รับจ้างนำส่งเอกสารเพื่อทำสัญญาและวางหลักประกันสัญญา" },
};

type SpecificMethodPresentation = {
  steps: Record<number, StepPresentation>;
};

const SPECIFIC_METHOD_PRESENTATIONS: Partial<Record<ProjectRecord["budgetCategory"], SpecificMethodPresentation>> = {
  SPECIFIC_METHOD_UNDER_500K: {
    steps: {
      1: SELECTIVE_METHOD_STEP_PRESENTATIONS[1],
      2: { title: "ส่งอีเมลเชิญยื่นเสนอราคา" },
      3: SELECTIVE_METHOD_STEP_PRESENTATIONS[5],
      4: { title: "กำหนดวันยื่นเสนอราคา", subtitle: "เวลา 08.30–16.30 น." },
      5: SELECTIVE_METHOD_STEP_PRESENTATIONS[11],
      6: SELECTIVE_METHOD_STEP_PRESENTATIONS[12],
    },
  },
  SPECIFIC_METHOD_OVER_500K: {
    steps: {
      1: SELECTIVE_METHOD_STEP_PRESENTATIONS[1],
      2: SELECTIVE_METHOD_STEP_PRESENTATIONS[2],
      3: {
        title: "จัดทำและส่งหนังสือเชิญยื่นเสนอราคา",
        subtitle: "ผ่านเว็บไซต์กรมบัญชีกลาง (e-GP)",
      },
      4: SELECTIVE_METHOD_STEP_PRESENTATIONS[5],
      5: SELECTIVE_METHOD_STEP_PRESENTATIONS[6],
      6: SELECTIVE_METHOD_STEP_PRESENTATIONS[11],
      7: SELECTIVE_METHOD_STEP_PRESENTATIONS[12],
    },
  },
};

function stepPresentation(
  step: ProjectRecord["steps"][number],
  budgetCategory: ProjectRecord["budgetCategory"],
): StepPresentation {
  if (budgetCategory === "SELECTIVE_METHOD" || budgetCategory === "SPECIFIC_METHOD_UNDER_500K" || budgetCategory === "SPECIFIC_METHOD_OVER_500K") {
    const presentation = SELECTIVE_METHOD_STEP_PRESENTATIONS[step.order] ?? { title: step.label };
    return isPresentMilestone(step.label) && step.isDateManuallyAdjusted
      ? { title: presentation.title }
      : presentation;
  }
  const label = step.label.replaceAll("ส่วนงานพัสดุฯ ", "");
  if (label.includes("จัดทำรายงานขอซื้อขอจ้าง")) {
    return {
      title: "จัดทำเอกสาร",
      subtitle: "รายงานขอซื้อขอจ้าง • แต่งตั้งคณะกรรมการ • ประกวดราคา",
    };
  }
  if (label.startsWith("ประกาศร่าง")) {
    return {
      title: "ประกาศร่างประกวดราคาเพื่อรับฟังคำวิจารณ์",
      subtitle: "บนเว็บไซต์กรมบัญชีกลาง (e-GP)",
    };
  }
  if (label.startsWith("เผยแพร่ร่าง")) {
    return { title: "เผยแพร่ร่างประกวดราคาเพื่อรับฟังคำวิจารณ์" };
  }
  if (label.includes("จัดทำเอกสารประกาศ")) {
    return {
      title: "จัดทำเอกสาร",
      subtitle: "ผลการวิจารณ์ • ประกวดราคา",
    };
  }
  if (label.startsWith("ประกาศประกวดราคา")) {
    return {
      title: "ประกาศประกวดราคา",
      subtitle: "บนเว็บไซต์กรมบัญชีกลาง (e-GP)",
    };
  }
  if (isOfferPeriodMilestone(label)) {
    return {
      title: OFFER_PERIOD_LABEL,
      subtitle: "ผู้สนใจสามารถดาวน์โหลดเอกสารจากเว็บไซต์กรมบัญชีกลาง (e-GP)",
      icon: faCartShopping,
    };
  }
  if (isBidSubmissionMilestone(label)) {
    return {
      title: `กำหนดวันเสนอราคา (เวลา ${bidSubmissionTimeLabel(step.bidSubmissionTimeSlot)})`,
      subtitle: "ยื่นเสนอราคาผ่านเว็บไซต์กรมบัญชีกลาง (e-GP)",
    };
  }
  if (label.includes("ตรวจสอบเอกสารเสนอราคา")) {
    return { title: "ตรวจสอบเอกสารเสนอราคา" };
  }
  if (isPresentMilestone(label)) {
    return {
      title: "กำหนดวันเวลาในการนำเสนอข้อเทคนิค (Present)",
      subtitle: step.isDateManuallyAdjusted ? undefined : "เลือกวันเดียวหรือช่วงวันที่",
    };
  }
  if (label.startsWith("คณะกรรมการฯ")) {
    return { title: "คณะกรรมการฯ พิจารณาคัดเลือกผู้ชนะ • ต่อรองราคา" };
  }
  if (label.startsWith("จัดทำเอกสาร รายงานการประชุม") && label.includes("แบบแจ้งเหตุผลเพิ่มเติม")) {
    return { title: "จัดทำเอกสาร", subtitle: EBIDDING_COMMITTEE_REPORT_DETAILS };
  }
  if (label.startsWith("จัดทำเอกสารรายงานผล")) {
    return {
      title: "จัดทำเอกสาร",
      subtitle: "รายงานผลพิจารณา • ประกาศผู้ชนะ",
    };
  }
  if (label.startsWith("ประกาศผู้ชนะ")) {
    return {
      title: "ประกาศผู้ชนะการเสนอราคา",
      subtitle: "บนเว็บไซต์กรมบัญชีกลาง (e-GP)",
    };
  }
  if (label.startsWith("ระยะเวลาอุทธรณ์")) {
    return {
      title: "ระยะเวลาอุทธรณ์",
      subtitle: "ติดต่อให้ผู้รับจ้างนำส่งเอกสารเพื่อทำสัญญาและวางหลักประกันสัญญา",
    };
  }
  return { title: label };
}

function stepIcon(presentation: StepPresentation): IconDefinition {
  if (presentation.icon) return presentation.icon;
  const title = presentation.title;
  if (title.includes("อุทธรณ์")) return faHourglassHalf;
  if (title.includes("คณะกรรมการ")) return faUsers;
  if (title.includes("นำเสนอ")) return faPersonChalkboard;
  if (title.includes("เสนอราคา")) return faClock;
  if (title.includes("ขอรับ/ซื้อ")) return faCartShopping;
  if (title.includes("เผยแพร่")) return faGlobe;
  if (title.includes("ประกาศ")) return faBullhorn;
  if (title.includes("ตรวจสอบ")) return faCalendarCheck;
  return faFileLines;
}

export function TimelineDetail({
  projectId,
  initialProject,
  onAdjustStep,
  onResetSchedule,
  onDeleteProject,
  onUpdateBidSubmissionTime,
  onNavigateHome = () => window.location.assign("/"),
}: TimelineDetailProps) {
  const [project, setProject] = useState(initialProject);
  const [loading, setLoading] = useState(!initialProject);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [editingProjectDetails, setEditingProjectDetails] = useState(false);
  const editProjectDetailsButton = useRef<HTMLButtonElement>(null);
  const [editError, setEditError] = useState("");
  const [editingOrder, setEditingOrder] = useState<number | null>(null);
  const [newDate, setNewDate] = useState("");
  const [selectedRangeDays, setSelectedRangeDays] = useState(DEFAULT_OFFER_PERIOD_WORKING_DAYS);
  const [rangeMonth, setRangeMonth] = useState("");
  const [holidayCalendar, setHolidayCalendar] = useState<{
    dates: ReadonlySet<string>;
    loadedYears: ReadonlySet<number>;
  }>({ dates: new Set(), loadedYears: new Set() });
  const holidayDates = holidayCalendar.dates;
  const [savingBidTime, setSavingBidTime] = useState(false);
  const [openStepDetails, setOpenStepDetails] = useState<number | null>(null);
  const [stepTooltipPosition, setStepTooltipPosition] = useState<StepTooltipPosition | null>(null);
  const editingStep = project?.steps.find((step) => step.order === editingOrder);
  const editingOfferPeriod = editingStep !== undefined && isOfferPeriodMilestone(editingStep.label);
  const editingDateRange = editingStep !== undefined && isEditableDateRangeMilestone(editingStep.label);
  const newEndDate = editingDateRange && newDate
    ? addWorkingDays(newDate, selectedRangeDays - 1, holidayDates)
    : undefined;
  const calendarYears = new Set<number>();
  if (editingDateRange && rangeMonth) {
    // Include the adjacent dates shown by the calendar and the year a range may end in.
    const firstYear = Number(shiftCalendarMonth(rangeMonth, -1).slice(0, 4));
    const lastYear = Number(shiftCalendarMonth(rangeMonth, 2).slice(0, 4));
    const startYear = Number(newDate.slice(0, 4));
    const years = [firstYear, lastYear, startYear, Number(newEndDate?.slice(0, 4))]
      .filter((year) => year >= 2000 && year <= 2200);
    for (const year of years) calendarYears.add(year);
    if (!editingOfferPeriod && years.length > 0) {
      for (let year = Math.min(...years); year <= Math.max(...years); year += 1) calendarYears.add(year);
    }
    if (newDate.slice(5, 7) === "12" && startYear < 2200) calendarYears.add(startYear + 1);
  }
  const holidayYears = new Set([...(project ? collectTimelineYears(project) : []), ...calendarYears]);
  const holidayYearsKey = [...holidayYears].sort((a, b) => a - b).join(",");
  const calendarLoading = !initialProject && [...calendarYears].some((year) => !holidayCalendar.loadedYears.has(year));

  useEffect(() => {
    if (initialProject) return;
    getProject(projectId)
      .then(setProject)
      .catch((caught: unknown) => {
        if (caught instanceof ApiError && caught.code === "PROJECT_NOT_FOUND") {
          setNotFound(true);
          setError("");
          return;
        }
        setError("ไม่สามารถโหลด Timeline ได้");
      })
      .finally(() => setLoading(false));
  }, [initialProject, projectId]);

  useEffect(() => {
    if (!project || initialProject) return;
    let cancelled = false;
    const years = holidayYearsKey.split(",").filter(Boolean).map(Number);
    Promise.allSettled(
      years.map((year) =>
        fetch(`/api/holidays?year=${year}`)
          .then((response) => {
            handleSessionResponse(response);
            if (!response.ok) throw new Error("Cannot load holidays");
            return response.json() as Promise<{ holidays?: { date: string }[] }>;
          })
          .then((data) => data.holidays?.map((holiday) => holiday.date) ?? []),
      ),
    )
      .then((results) => {
        if (cancelled) return;
        setHolidayCalendar((current) => {
          const dates = new Set(current.dates);
          results.forEach((result, index) => {
            if (result.status !== "fulfilled") return;
            const year = String(years[index]);
            for (const date of dates) {
              if (date.startsWith(year + "-")) dates.delete(date);
            }
            for (const date of result.value) dates.add(date);
          });
          return { dates, loadedYears: new Set([...current.loadedYears, ...years]) };
        });
      });
    return () => {
      cancelled = true;
    };
  }, [initialProject, project, holidayYearsKey]);

  function formatStepScheduledDate(stepIndex: number, workingDays: number): string {
    if (!project) return "";
    const step = project.steps[stepIndex];
    const nextStep = project.steps[stepIndex + 1];
    const rangeDays = scheduledRangeDays(project, step, workingDays);
    if ((workingDays <= 1 && rangeDays <= 1) || (isSelectableDocumentReviewMilestone(step) && step.isDateManuallyAdjusted)) {
      return formatThaiDateWithWeekday(step.scheduledDate);
    }
    if (!nextStep && !specificMethodPresentation) {
      return formatThaiDateRangeWithWeekday(
        step.scheduledDate,
        previousWorkingDate(project.processEndDate, holidayDates),
      );
    }
    const showsDateRange = isEditableDateRangeMilestone(step.label) ||
      (!specificMethodPresentation && isDateRangeMilestone(project, step.order));
    if (!showsDateRange || rangeDays <= 1) {
      return formatThaiDateWithWeekday(step.scheduledDate);
    }

    return formatThaiDateRangeWithWeekday(
      step.scheduledDate,
      addWorkingDays(step.scheduledDate, rangeDays - 1, holidayDates),
    );
  }

  async function saveEdit(
    confirmShortening = false,
    confirmOverwrite = false,
    context?: EditContext,
  ) {
    if (!project) return;
    const editContext =
      context ??
      (editingOrder === null
        ? null
        : { order: editingOrder, date: newDate, endDate: newEndDate, version: project.version });
    if (!editContext) return;

    setEditError("");
    if (isWeekendIso(editContext.date)) {
      setEditError("เลือกไม่ได้ เพราะวันที่ใหม่ต้องไม่เป็นวันเสาร์หรือวันอาทิตย์");
      return;
    }
    if (holidayDates.has(editContext.date)) {
      setEditError("เลือกไม่ได้ เพราะวันที่ใหม่ต้องเป็นวันทำการราชการ");
      return;
    }
    const editingIndex = project.steps.findIndex(
      (step) => step.order === editContext.order,
    );
    const previousStep = project.steps[editingIndex - 1];
    if (isEditableDateRangeMilestone(project.steps[editingIndex].label) && !editContext.endDate) {
      setEditError("กรุณาเลือกวันที่เริ่มต้นและวันที่สิ้นสุด");
      return;
    }
    const isNonSla = project.projectStatusType === "SLA_NON_COMPLIANT";
    if (previousStep && (editContext.date < previousStep.scheduledDate || (!isNonSla && editContext.date === previousStep.scheduledDate))) {
      setEditError(
        `เลือกไม่ได้ เพราะวันที่ใหม่ต้อง${isNonSla ? "ไม่อยู่ก่อน" : "อยู่หลัง"}ขั้นตอนที่ ${previousStep.order} (${formatThaiDateWithWeekday(previousStep.scheduledDate)})`,
      );
      return;
    }
    setError("");
    try {
      const adjust =
        onAdjustStep ??
        ((order, date, version, shortening, overwrite, endDate) =>
          adjustProjectStep(
            projectId,
            order,
            date,
            version,
            shortening,
            overwrite,
            endDate,
          ));
      const args = [
        editContext.order,
        editContext.date,
        editContext.version,
        confirmShortening,
        confirmOverwrite,
      ] as const;
      const updatedProject = editContext.endDate
        ? await adjust(...args, editContext.endDate)
        : await adjust(...args);
      const movedSavedDates = project.steps.some((step, index) =>
        index > editingIndex && step.isDateManuallyAdjusted &&
        step.scheduledDate !== updatedProject.steps[index]?.scheduledDate,
      ) || (project.isProcessEndManuallyAdjusted && project.processEndDate !== updatedProject.processEndDate);
      const savedDateLabel = editContext.endDate && editContext.endDate !== editContext.date
        ? formatThaiDateRangeWithWeekday(editContext.date, editContext.endDate)
        : formatThaiDateWithWeekday(editContext.date);
      setProject(updatedProject);
      setEditingOrder(null);
      setEditError("");
      await Swal.fire({
        title: "แก้วันที่สำเร็จ",
        text: `ปรับขั้นตอนที่ ${editContext.order} เป็น ${savedDateLabel} แล้ว${movedSavedDates
          ? " ระบบปรับกำหนดการถัดไปให้สอดคล้องกับวันที่เลือกแล้ว"
          : ""}`,
        icon: "success",
        confirmButtonText: "ตกลง",
        confirmButtonColor: "#4338ca",
      });
    } catch (caught: unknown) {
      if (caught instanceof ApiError && (
        caught.code === "MANUAL_DATE_CONFLICT" ||
        caught.code === "OFFER_PERIOD_OUT_OF_RANGE" ||
        caught.code === "DATE_RANGE_END_BEFORE_START" ||
        caught.code === "DATE_MUST_BE_WORKING_DAY" ||
        caught.code === "INVALID_ISO_DATE"
      )) {
        setEditingOrder(editContext.order);
        setEditError(caught.message);
        return;
      }
      if (
        caught instanceof ApiError &&
        caught.code === "DURATION_SHORTER_THAN_TEMPLATE"
      ) {
        const confirmation = await Swal.fire({
          title: "ยืนยันการปรับระยะเวลา?",
          text: caught.message,
          icon: "warning",
          showCancelButton: true,
          confirmButtonText: "ยืนยัน",
          cancelButtonText: "ยกเลิก",
          confirmButtonColor: "#4338ca",
          cancelButtonColor: "#64748b",
          reverseButtons: true,
        });
        if (confirmation.isConfirmed) {
          setEditingOrder(null);
          setEditError("");
          await saveEdit(true, confirmOverwrite, editContext);
        }
        return;
      }
      if (
        caught instanceof ApiError &&
        caught.code === "DOWNSTREAM_ADJUSTMENTS_WILL_BE_REPLACED"
      ) {
        const confirmation = await Swal.fire({
          title: "ยืนยันการเขียนทับวันที่ถัดไป?",
          text: caught.message,
          icon: "warning",
          showCancelButton: true,
          confirmButtonText: "ยืนยัน",
          cancelButtonText: "ยกเลิก",
          confirmButtonColor: "#4338ca",
          cancelButtonColor: "#64748b",
          reverseButtons: true,
        });
        if (confirmation.isConfirmed) {
          setEditingOrder(null);
          setEditError("");
          await saveEdit(confirmShortening, true, editContext);
        }
        return;
      }
      setError(
        caught instanceof Error ? caught.message : "ไม่สามารถแก้วันที่ได้",
      );
    }
  }

  async function resetSchedule() {
    if (!project) return;
    const confirmation = await Swal.fire({
      title: "คืนค่าตามแม่แบบ?",
      text: "ต้องการคืนวันที่ทุกขั้นตอนตามแม่แบบใช่หรือไม่",
      icon: "question",
      showCancelButton: true,
      confirmButtonText: "ตกลง",
      cancelButtonText: "ยกเลิก",
      confirmButtonColor: "#4338ca",
      cancelButtonColor: "#64748b",
      reverseButtons: true,
    });
    if (!confirmation.isConfirmed) return;
    try {
      const reset =
        onResetSchedule ??
        ((version: number) => resetProjectSchedule(project.id, version));
      setProject(await reset(project.version));
      await Swal.fire({
        title: "คืนค่าสำเร็จ",
        text: "คืนวันที่ทุกขั้นตอนตามแม่แบบแล้ว",
        icon: "success",
        confirmButtonText: "ตกลง",
        confirmButtonColor: "#4338ca",
      });
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : "ไม่สามารถคืนค่าได้");
    }
  }

  async function saveBidSubmissionTime(timeSlot: BidSubmissionTimeSlot) {
    if (!project) return;
    setSavingBidTime(true);
    setError("");
    try {
      const update = onUpdateBidSubmissionTime ??
        ((slot, version) => updateBidSubmissionTime(project.id, slot, version));
      setProject(await update(timeSlot, project.version));
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : "ไม่สามารถบันทึกเวลาเสนอราคาได้");
    } finally {
      setSavingBidTime(false);
    }
  }

  async function removeProject() {
    if (!project) return;
    const confirmation = await Swal.fire({
      title: "ลบโครงการ?",
      text: "ต้องการลบ Timeline โครงการนี้ใช่หรือไม่",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "ลบโครงการ",
      cancelButtonText: "ยกเลิก",
      confirmButtonColor: "#be123c",
      cancelButtonColor: "#64748b",
      reverseButtons: true,
    });
    if (!confirmation.isConfirmed) return;
    try {
      const remove =
        onDeleteProject ??
        ((version: number) => deleteProject(project.id, version));
      await remove(project.version);
      await Swal.fire({
        title: "ลบโครงการสำเร็จ",
        text: "ลบ Timeline โครงการนี้แล้ว",
        icon: "success",
        confirmButtonText: "ตกลง",
        confirmButtonColor: "#4338ca",
      });
      onNavigateHome();
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : "ไม่สามารถลบได้");
    }
  }

  if (loading) return <p className="p-10 text-center text-slate-600">กำลังโหลด Timeline...</p>;
  if (notFound) {
    return (
      <main data-testid="timeline-not-found" className="timeline-detail-page mx-auto flex min-h-screen max-w-2xl items-center justify-center px-4 py-8">
        <section className="w-full rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm sm:p-10">
          <FontAwesomeIcon icon={faCircleInfo} className="text-4xl text-indigo-500" aria-hidden="true" />
          <h1 className="mt-4 text-2xl font-semibold text-slate-900">ไม่พบโครงการ</h1>
          <p className="mt-2 text-slate-600">โครงการนี้อาจถูกลบหรือไม่มีสิทธิ์เข้าถึงแล้ว</p>
          <button type="button" onClick={onNavigateHome} className="mt-6 inline-flex min-h-11 items-center justify-center rounded-xl bg-indigo-700 px-5 py-2 font-semibold text-white hover:bg-indigo-800">
            กลับหน้ารวม Timeline
          </button>
        </section>
      </main>
    );
  }
  if (!project) return <p className="p-10 text-center text-rose-700">{error || "ไม่พบโครงการ"}</p>;

  const specificMethodPresentation = usesCurrentSpecificMethodTemplate(project)
    ? SPECIFIC_METHOD_PRESENTATIONS[project.budgetCategory]
    : undefined;
  const { workingDays: totalWorkingDays, slaStatus, stepWorkingDays } = project.timelineSummary?.stepWorkingDays
    ? project.timelineSummary
    : summarizeTimeline(project, holidayDates);
  const slaStatusText = projectStatusTypeLabel(slaStatus);
  const editingPeriodWorkingDays = editingOfferPeriod && editingStep
    ? stepWorkingDays[project.steps.indexOf(editingStep)]
    : undefined;
  const previousEditingStep = editingStep ? project.steps[project.steps.indexOf(editingStep) - 1] : undefined;
  const earliestRangeStart = previousEditingStep
    ? project.projectStatusType === "SLA_NON_COMPLIANT"
      ? previousEditingStep.scheduledDate
      : addWorkingDays(previousEditingStep.scheduledDate, 1, holidayDates)
    : undefined;

  function closeProjectDetailsEditor() {
    setEditingProjectDetails(false);
    editProjectDetailsButton.current?.focus();
  }

  function formatWorkingDaysText(step: ProjectRecord["steps"][number], workingDays: number, nextDate: string): string {
    const isNonSla = project?.projectStatusType === "SLA_NON_COMPLIANT";
    if (workingDays === 0 && step.scheduledDate === nextDate) return "วันเดียวกับขั้นตอนถัดไป";
    if (
      !isNonSla &&
      project?.budgetCategory !== "SELECTIVE_METHOD" &&
      isPresentMilestone(step.label) &&
      !step.isDateManuallyAdjusted &&
      workingDays === step.workingDaysToNext
    ) {
      return `${workingDays} วันทำการจากขั้นตอนก่อนหน้า`;
    }
    return `${workingDays} วันทำการถึงขั้นตอนถัดไป`;
  }

  function toggleStepDetails(order: number, trigger: HTMLButtonElement) {
    if (openStepDetails === order) {
      setOpenStepDetails(null);
      setStepTooltipPosition(null);
      return;
    }

    const rect = trigger.getBoundingClientRect();
    const width = Math.min(288, Math.max(0, window.innerWidth - 24));
    const left = Math.max(12, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 12));
    const placement = rect.top > 180 ? "above" : "below";
    const top = placement === "above" ? rect.top - 8 : rect.bottom + 8;
    const arrowLeft = Math.max(12, Math.min(rect.left + rect.width / 2 - left, width - 12));

    setStepTooltipPosition({ left, top, width, arrowLeft, placement });
    setOpenStepDetails(order);
  }

  return (
    <main data-testid="timeline-detail-page" className="timeline-detail-page print-page mx-auto min-h-screen max-w-7xl overflow-x-clip px-4 py-5 pb-32 text-base sm:px-6 sm:py-8 sm:pb-8">
      <nav data-testid="timeline-detail-actions" className="timeline-detail-actions print-hidden mb-6 flex w-full items-center justify-between">
        <span className="inline-flex min-w-0 items-center gap-2 break-words text-lg font-bold tracking-tight text-indigo-900 sm:text-xl">
          <FontAwesomeIcon icon={faTimeline} className="shrink-0 text-indigo-600" aria-hidden="true" />
          <span className="text-lg font-bold">Timeline โครงการ</span>
        </span>
        <Link href="/" className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:border-indigo-200 hover:text-indigo-700">
          <FontAwesomeIcon icon={faArrowLeft} aria-hidden="true" />
          <span>กลับหน้าโครงการ</span>
        </Link>
      </nav>

      <header data-testid="print-header" className="timeline-summary-header print-header rounded-2xl border border-slate-200 p-4 text-slate-950 shadow-sm sm:rounded-3xl sm:p-7">
        <div className="timeline-print-masthead print-only">
          <Image src="/logo-tceb.webp" alt="TCEB" width={88} height={88} loading="eager" className="timeline-print-logo" />
          <div className="timeline-print-masthead-copy">
            <p className="timeline-print-brand"><FontAwesomeIcon icon={faCalendarCheck} aria-hidden="true" /><span>PROCUREMENT TIMELINE</span></p>
            <p className="timeline-print-document-title">ประมาณการกรอบระยะเวลาในการจัดซื้อจัดจ้าง</p>
            <p className="timeline-print-document-subtitle">วางแผนวันดำเนินงานอัตโนมัติตามวันทำการราชการไทย</p>
          </div>
        </div>
        <div className="flex min-w-0 flex-col items-center gap-3 sm:flex-row sm:justify-between">
          <div className="min-w-0">
            <h1 className="mt-1 min-w-0 break-words text-center text-xl font-semibold max-[639px]:text-lg sm:text-left sm:text-2xl">{formatProjectName(project.name)}</h1>
          </div>
          <button
            ref={editProjectDetailsButton}
            type="button"
            aria-haspopup="dialog"
            onClick={() => setEditingProjectDetails(true)}
            className="print-hidden inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg border border-indigo-200 bg-white px-3 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-600"
          >
            <FontAwesomeIcon icon={faPenToSquare} aria-hidden="true" />
            แก้ไขข้อมูลโครงการ
          </button>
        </div>
        <div data-testid="timeline-summary" className="timeline-summary print-hidden mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-[auto_auto_auto_auto] lg:items-stretch lg:justify-between">
          <div className="timeline-summary-stat timeline-summary-stat--budget">
            <span className="timeline-summary-stat-icon"><FontAwesomeIcon icon={faSackDollar} aria-hidden="true" /></span>
            <div className="min-w-0 flex-1"><p>วิธี / วงเงิน</p><strong className="break-words whitespace-normal">{budgetCategoryLabel(project.budgetCategory)}</strong></div>
          </div>
          <div className="timeline-summary-stat timeline-summary-stat--department">
            <span className="timeline-summary-stat-icon"><FontAwesomeIcon icon={faBuilding} aria-hidden="true" /></span>
            <div className="min-w-0 flex-1"><p>ฝ่าย</p><strong className="break-words whitespace-normal">{project.departmentName || "-"}</strong></div>
          </div>
          <div className="timeline-summary-stat timeline-summary-stat--duration">
            <span className="timeline-summary-stat-icon"><FontAwesomeIcon icon={faCalendarDays} aria-hidden="true" /></span>
            <div className="min-w-0 flex-1"><p>ระยะเวลาดำเนินการทั้งหมด</p><strong className="break-words whitespace-normal">{totalWorkingDays} วันทำการ</strong></div>
          </div>
          <div className="timeline-summary-stat timeline-summary-stat--status">
            <span className="timeline-summary-stat-icon"><FontAwesomeIcon icon={faShieldHalved} aria-hidden="true" /></span>
            <div className="min-w-0 flex-1"><p>สถานะโครงการ</p><strong className="break-words whitespace-normal">{slaStatusText}</strong></div>
          </div>
        </div>
        <dl className="print-summary print-only text-sm">
          <div data-testid="print-budget" className="timeline-print-summary-item timeline-print-summary-item--budget min-w-0">
            <dt><span className="timeline-print-summary-icon"><FontAwesomeIcon icon={faSackDollar} aria-hidden="true" /></span><span className="timeline-print-summary-label break-words whitespace-normal">วิธี / วงเงิน</span></dt>
            <dd className="min-w-0 break-words whitespace-normal">{budgetCategoryLabel(project.budgetCategory)}</dd>
          </div>
          <div data-testid="print-department" className="timeline-print-summary-item timeline-print-summary-item--department min-w-0">
            <dt><span className="timeline-print-summary-icon"><FontAwesomeIcon icon={faBuilding} aria-hidden="true" /></span><span className="timeline-print-summary-label break-words whitespace-normal">ฝ่าย</span></dt>
            <dd className="min-w-0 break-words whitespace-normal">{project.departmentName || "-"}</dd>
          </div>
          <div data-testid="print-total-days" className="timeline-print-summary-item timeline-print-summary-item--duration min-w-0">
            <dt><span className="timeline-print-summary-icon"><FontAwesomeIcon icon={faCalendarDays} aria-hidden="true" /></span><span className="timeline-print-summary-label break-words whitespace-normal">ระยะเวลาดำเนินการ</span></dt>
            <dd className="min-w-0 break-words whitespace-normal">{totalWorkingDays} วันทำการ</dd>
          </div>
          <div data-testid="print-status" className="timeline-print-summary-item timeline-print-summary-item--status min-w-0">
            <dt><span className="timeline-print-summary-icon"><FontAwesomeIcon icon={faShieldHalved} aria-hidden="true" /></span><span className="timeline-print-summary-label break-words whitespace-normal">สถานะโครงการ</span></dt>
            <dd className="min-w-0 break-words whitespace-normal">{slaStatusText}</dd>
          </div>
        </dl>
        <dl data-testid="print-owner" className="timeline-print-owner print-only min-w-0">
          <dt className="break-words whitespace-normal">ผู้จัดทำ Timeline</dt>
          <dd className="min-w-0 break-words whitespace-normal">{project.ownerName}</dd>
        </dl>
        {project.note ? (
          <section data-testid="timeline-project-note" className="timeline-project-note timeline-summary-stat timeline-summary-stat--note mt-5">
            <span className="timeline-project-note-icon timeline-summary-stat-icon print-hidden"><FontAwesomeIcon icon={faCircleInfo} aria-hidden="true" /></span>
            <div className="min-w-0 flex-1">
              <p className="block">หมายเหตุ</p>
              <strong className="break-words whitespace-pre-wrap">{project.note}</strong>
            </div>
          </section>
        ) : null}
      </header>

      {project.scheduleStatus === "NEEDS_REVIEW" ? (
        <p className="mt-5 rounded-xl bg-amber-50 px-4 py-3 text-amber-900">กำหนดการนี้ได้รับผลกระทบจากวันหยุด กรุณาตรวจสอบวันที่ซึ่งปรับเอง</p>
      ) : null}
      {error ? <p role="alert" className="mt-5 rounded-xl bg-rose-50 px-4 py-3 text-rose-800">{error}</p> : null}

      <section data-testid="timeline-table" className="timeline-table print-table mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div data-testid="timeline-header-row" className="timeline-header-row print-grid grid grid-cols-[1.75rem_3rem_minmax(0,1fr)_minmax(0,1.15fr)_3.5rem] items-center gap-2 border-b border-slate-100 bg-white px-2 py-3 text-[11px] font-semibold text-slate-500 sm:grid-cols-[2.5rem_3.25rem_minmax(0,1.4fr)_minmax(0,1.2fr)_6rem] sm:gap-3 sm:px-4 sm:text-[0.95rem] lg:grid-cols-[4rem_4rem_1fr_20rem_7rem]">
          <span>ลำดับ</span><span className="timeline-header-icon-slot" /><span className="timeline-step-column-heading"><span className="print-hidden">ขั้นตอน<span className="mobile-step-date-label"> / วันที่กำหนด</span></span><span className="print-only">ขั้นตอนดำเนินงาน</span></span><span className="mobile-date-header">วันที่กำหนด</span><span className="print-hidden text-center">จัดการ</span>
        </div>
        {project.steps.map((step, index) => {
          const presentation = specificMethodPresentation
            ? specificMethodPresentation.steps[step.order] ?? { title: step.label }
            : stepPresentation(step, project.budgetCategory);
          const workingDays = stepWorkingDays[index];
          const nextDate = project.steps[index + 1]?.scheduledDate ?? project.processEndDate;
          const durationText = formatWorkingDaysText(step, workingDays, nextDate);
          return (
          <div data-testid="timeline-step" data-order={step.order} key={step.order} className="timeline-step print-grid grid grid-cols-[1.75rem_3rem_minmax(0,1fr)_minmax(0,1.15fr)_3.5rem] items-center gap-2 border-t border-slate-100 px-2 py-3 text-xs sm:grid-cols-[2.5rem_3.25rem_minmax(0,1.4fr)_minmax(0,1.2fr)_6rem] sm:gap-3 sm:px-4 sm:py-4 sm:text-base lg:grid-cols-[4rem_4rem_1fr_20rem_7rem]">
            <span data-testid="timeline-step-order" className="self-center text-center font-semibold text-indigo-700"><span className="print-hidden hidden">ขั้นตอนที่ </span>{step.order}</span>
            <div className="timeline-step-main">
              <span data-testid="timeline-step-icon" className="timeline-step-icon h-12 w-12 max-[639px]:h-9 max-[639px]:w-9 self-center" aria-hidden="true"><FontAwesomeIcon icon={stepIcon(presentation)} /></span>
              <div className="timeline-step-content min-w-0">
                <div className="timeline-step-title-row flex min-w-0 items-center gap-2">
                      <p className="timeline-step-title min-w-0 flex-1 break-words text-lg font-semibold text-slate-900 max-[639px]:text-sm sm:text-lg">{presentation.title}</p>
                  <div data-testid="timeline-step-details" className="timeline-step-details timeline-step-details--inline-mobile print-hidden">
                    <button type="button" className="timeline-step-details-trigger timeline-step-details-trigger--inline-mobile timeline-step-details-trigger--aligned-mobile" aria-label={`ดูรายละเอียด ${presentation.title} ขั้นตอนที่ ${step.order}`} aria-expanded={openStepDetails === step.order} aria-controls={`timeline-step-tooltip-${step.order}`} onClick={(event) => toggleStepDetails(step.order, event.currentTarget)}>
                      <FontAwesomeIcon icon={faCircleInfo} aria-hidden="true" />
                    </button>
                    <div id={`timeline-step-tooltip-${step.order}`} data-testid="timeline-step-tooltip" role="dialog" aria-label={`รายละเอียด ${presentation.title}`} hidden={openStepDetails !== step.order} className={`timeline-step-tooltip ${stepTooltipPosition?.placement === "below" ? "timeline-step-tooltip--below" : "timeline-step-tooltip--above"}`} style={stepTooltipPosition && openStepDetails === step.order ? { left: `${stepTooltipPosition.left}px`, top: `${stepTooltipPosition.top}px`, width: `${stepTooltipPosition.width}px`, "--timeline-tooltip-arrow-left": `${stepTooltipPosition.arrowLeft}px` } as CSSProperties : undefined}>
                      <div className="timeline-step-tooltip-header">
                        <strong>รายละเอียดขั้นตอน</strong>
                        <button type="button" className="timeline-step-tooltip-close" aria-label="ปิดรายละเอียด" onClick={() => { setOpenStepDetails(null); setStepTooltipPosition(null); }}>
                          <FontAwesomeIcon icon={faXmark} aria-hidden="true" />
                        </button>
                      </div>
                      {presentation.subtitle ? (
                        <p className="break-words text-sm text-slate-500">{presentation.subtitle}</p>
                      ) : null}
                      <p className="mt-1 break-words text-sm text-slate-500">{durationText} {step.isDateManuallyAdjusted ? "· ปรับกำหนดการ" : ""}</p>
                    </div>
                  </div>
                </div>
                <div className="timeline-step-inline-details">
                  {presentation.subtitle ? (
                    <p className="mt-1 break-words text-sm text-slate-500 max-[639px]:text-[11px] sm:text-sm">{presentation.subtitle}</p>
                  ) : null}
                  <p className="print-step-hint mt-1 text-[11px] text-slate-500 sm:text-sm">{durationText} {step.isDateManuallyAdjusted ? "· ปรับกำหนดการ" : ""}</p>
                </div>
              </div>
              <div className="timeline-step-date print-date min-w-0 break-words font-medium text-slate-700">
              <span className="print-hidden hidden">วันที่กำหนด</span>
              <span>{formatStepScheduledDate(index, workingDays)}</span>
              {isBidSubmissionMilestone(step.label) ? (
                <>
                  <select
                    aria-label="เวลาเสนอราคา"
                    className="print-hidden mt-2 block min-h-9 w-full max-w-[10rem] rounded-lg border border-slate-300 bg-white px-1 text-[11px] sm:min-h-10 sm:px-3 sm:text-base"
                    value={effectiveBidSubmissionTimeSlot(step.bidSubmissionTimeSlot)}
                    disabled={savingBidTime}
                    onChange={(event) => void saveBidSubmissionTime(event.target.value as BidSubmissionTimeSlot)}
                  >
                    {Object.entries(BID_SUBMISSION_TIME_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                  <span className="print-only"> · {bidSubmissionTimeLabel(step.bidSubmissionTimeSlot)}</span>
                </>
              ) : null}
              </div>
            </div>
            <button className="timeline-step-edit-button print-hidden h-20 min-h-0 max-[639px]:h-14 max-[639px]:min-h-14 max-[639px]:w-max max-[639px]:justify-self-end sm:h-12 self-center rounded-lg border border-indigo-200 bg-white px-1 text-[11px] font-semibold leading-tight text-indigo-700 hover:bg-indigo-50 max-[639px]:px-2 max-[639px]:text-[10px] sm:px-3 sm:text-sm lg:h-9 lg:px-4 lg:text-base" type="button" aria-label={`แก้วันที่ ขั้นตอนที่ ${step.order}`} onClick={() => {
              setEditingOrder(step.order);
              setNewDate(step.scheduledDate);
              if (isOfferPeriodMilestone(step.label)) {
                setSelectedRangeDays(isOfferPeriodWorkingDays(workingDays) ? workingDays : DEFAULT_OFFER_PERIOD_WORKING_DAYS);
              } else if (isEditableDateRangeMilestone(step.label)) {
                setSelectedRangeDays(Math.max(1, scheduledRangeDays(project, step, workingDays)));
              }
              setRangeMonth(`${step.scheduledDate.slice(0, 7)}-01`);
              setEditError("");
            }}>แก้วันที่</button>
          </div>
          );
        })}
        <div className="timeline-step-end print-grid grid grid-cols-[1.75rem_3rem_minmax(0,1fr)_minmax(0,1.15fr)_3.5rem] items-center gap-2 border-t-2 border-indigo-100 bg-indigo-50/40 px-2 py-3 text-xs sm:grid-cols-[2.5rem_3.25rem_minmax(0,1.4fr)_minmax(0,1.2fr)_6rem] sm:gap-3 sm:px-4 sm:py-4 sm:text-base lg:grid-cols-[4rem_4rem_1fr_20rem_7rem]">
          <span className="self-center text-center font-semibold text-indigo-700">{specificMethodPresentation ? project.steps.length + 1 : "จบ"}</span><div className="timeline-step-main"><span className="timeline-step-icon h-12 w-12 self-center" aria-hidden="true"><FontAwesomeIcon icon={faHandshake} /></span><span className="timeline-step-title timeline-step-content break-words text-sm font-semibold text-slate-900 sm:text-lg">วันที่เริ่มลงนามในสัญญาได้</span><span className="timeline-step-date break-words font-semibold text-indigo-800">{formatThaiDateWithWeekday(project.processEndDate)}</span></div><span className="timeline-step-end-action print-hidden" />
        </div>
      </section>

      <footer className="timeline-print-footer print-only">
        <p>หมายเหตุ: กรอบระยะเวลาเป็นประมาณการตามวันทำการ โดยไม่นับวันเสาร์–อาทิตย์และวันหยุดราชการ</p>
      </footer>

      <div data-testid="timeline-bottom-actions" className="timeline-bottom-actions print-hidden mt-6 grid gap-3 sm:flex sm:flex-wrap sm:justify-end">
        <button type="button" onClick={() => window.print()} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 px-4 py-2 font-semibold"><FontAwesomeIcon icon={faPrint} aria-hidden="true" />พิมพ์ Timeline</button>
        <button type="button" onClick={resetSchedule} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 px-4 py-2 font-semibold"><FontAwesomeIcon icon={faRotateLeft} aria-hidden="true" />คืนค่าเริ่มต้น</button>
        <button type="button" onClick={removeProject} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-rose-700 px-4 py-2 font-semibold text-white hover:bg-rose-800"><FontAwesomeIcon icon={faTrashCan} aria-hidden="true" />ลบโครงการ</button>
      </div>

      {editingProjectDetails ? (
        <ProjectDetailsEditor
          project={project}
          currentWorkingDays={totalWorkingDays}
          onCancel={closeProjectDetailsEditor}
          onSaved={(updated) => {
            if (updated.budgetCategory !== project.budgetCategory) {
              setEditingOrder(null);
              setEditError("");
              setOpenStepDetails(null);
              setStepTooltipPosition(null);
            }
            setProject(updated);
            setError("");
            closeProjectDetailsEditor();
          }}
        />
      ) : null}

      {editingOrder !== null ? (
        <div className="print-hidden fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4">
          <form role="dialog" aria-modal="true" aria-labelledby="timeline-date-editor-title" className={`max-h-[calc(100dvh-2rem)] w-full overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-6 ${editingDateRange ? "max-w-2xl" : "max-w-md"}`} onSubmit={(event) => { event.preventDefault(); void saveEdit(); }}>
            <h2 id="timeline-date-editor-title" className="text-xl font-semibold">{editingDateRange ? "แก้ช่วงวันที่ขั้นตอนที่" : "แก้วันที่ขั้นตอนที่"} {editingOrder}</h2>
            {project.projectStatusType === "SLA_NON_COMPLIANT" ? <p className="mt-3 text-sm text-slate-600">เลือกวันเดียวกับขั้นตอนก่อนหน้าได้ ระบบจะปรับวันที่ของขั้นตอนถัดไปที่ได้รับผลกระทบ</p> : null}
            {editingOfferPeriod ? (
              <p className="mt-3 text-sm text-slate-600">
                เลือกช่วง {MIN_OFFER_PERIOD_WORKING_DAYS}–{MAX_OFFER_PERIOD_WORKING_DAYS} วันทำการ โดยนับวันเริ่มต้นและวันสิ้นสุด
                {editingPeriodWorkingDays !== undefined && !isOfferPeriodWorkingDays(editingPeriodWorkingDays)
                  ? ` ระยะเดิม ${editingPeriodWorkingDays} วันทำการ กรุณาเลือกช่วงใหม่ก่อนบันทึก`
                  : ""}
              </p>
            ) : editingDateRange ? (
              <p className="mt-3 text-sm text-slate-600">เลือกวันเดียวหรือช่วงหลายวันทำการ</p>
            ) : null}
            {editingDateRange && newEndDate ? (
              <DateRangeCalendar
                start={newDate}
                end={newEndDate}
                days={selectedRangeDays}
                month={rangeMonth}
                holidays={holidayDates}
                minDate={earliestRangeStart}
                minimumDays={editingOfferPeriod ? MIN_OFFER_PERIOD_WORKING_DAYS : 1}
                maximumDays={editingOfferPeriod ? MAX_OFFER_PERIOD_WORKING_DAYS : undefined}
                defaultDaysOnStart={editingOfferPeriod ? DEFAULT_OFFER_PERIOD_WORKING_DAYS : 1}
                loading={calendarLoading}
                onChange={(start, days) => { setNewDate(start); setSelectedRangeDays(days); setEditError(""); }}
                onMonthChange={setRangeMonth}
              />
            ) : (
              <label className="mt-5 block min-w-0 text-sm font-medium">
                วันที่ใหม่
                <input aria-label="วันที่ใหม่" className="mt-2 min-h-11 w-full min-w-0 max-w-full rounded-xl border border-slate-300 px-3 text-base appearance-none" type="date" value={newDate} onChange={(event) => { setNewDate(event.target.value); setEditError(""); }} required />
              </label>
            )}
            {editError ? <p role="alert" className="mt-3 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800">{editError}</p> : null}
            <div className="mt-5 grid grid-cols-2 gap-3 sm:flex sm:justify-end"><button type="button" onClick={() => { setEditingOrder(null); setEditError(""); }} className="min-h-11 rounded-xl border px-4 py-2">ยกเลิก</button><button type="submit" disabled={calendarLoading} className="min-h-11 rounded-xl bg-indigo-700 px-4 py-2 font-semibold text-white disabled:opacity-60">ตกลง</button></div>
          </form>
        </div>
      ) : null}
    </main>
  );
}
