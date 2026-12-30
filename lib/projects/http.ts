import { ZodError } from "zod";
import { OFFER_PERIOD_LABEL } from "@/lib/schedule/milestone-kind";

type ErrorBody = {
  code: string;
  message: string;
  fieldErrors?: Record<string, string[]>;
};

export type MappedProjectError = { status: number; body: ErrorBody };

const knownErrors: Record<string, MappedProjectError> = {
  PROJECT_VERSION_CONFLICT: {
    status: 409,
    body: {
      code: "PROJECT_VERSION_CONFLICT",
      message: "ข้อมูลนี้ถูกแก้ไขจากผู้ใช้อื่น กรุณาโหลดข้อมูลล่าสุด",
    },
  },
  PROJECT_NOT_FOUND: {
    status: 404,
    body: { code: "PROJECT_NOT_FOUND", message: "ไม่พบโครงการที่ต้องการ" },
  },
  MILESTONE_NOT_FOUND: {
    status: 404,
    body: { code: "MILESTONE_NOT_FOUND", message: "ไม่พบขั้นตอนที่ต้องการ" },
  },
  START_DATE_MUST_BE_WORKING_DAY: {
    status: 422,
    body: {
      code: "START_DATE_MUST_BE_WORKING_DAY",
      message: "วันที่เริ่มต้นต้องเป็นวันทำการราชการ",
    },
  },
  DATE_MUST_BE_WORKING_DAY: {
    status: 422,
    body: {
      code: "DATE_MUST_BE_WORKING_DAY",
      message: "วันที่เลือกต้องเป็นวันทำการราชการ",
    },
  },
  INVALID_ISO_DATE: {
    status: 422,
    body: { code: "INVALID_ISO_DATE", message: "รูปแบบวันที่ไม่ถูกต้อง" },
  },
  DATE_MUST_BE_AFTER_PREVIOUS: {
    status: 422,
    body: {
      code: "DATE_MUST_BE_AFTER_PREVIOUS",
      message: "วันที่เลือกต้องตรงกับหรืออยู่หลังขั้นตอนก่อนหน้า",
    },
  },
  OFFER_PERIOD_OUT_OF_RANGE: {
    status: 422,
    body: {
      code: "OFFER_PERIOD_OUT_OF_RANGE",
      message: `${OFFER_PERIOD_LABEL}ต้องอยู่ระหว่าง 3–5 วันทำการ`,
    },
  },
  DATE_RANGE_NOT_SUPPORTED: {
    status: 422,
    body: { code: "DATE_RANGE_NOT_SUPPORTED", message: "ขั้นตอนนี้ไม่รองรับการแก้ไขช่วงวันที่" },
  },
  DATE_RANGE_END_BEFORE_START: {
    status: 422,
    body: { code: "DATE_RANGE_END_BEFORE_START", message: "วันที่สิ้นสุดต้องไม่อยู่ก่อนวันที่เริ่มต้น" },
  },
  SIGNING_DATE_MUST_FOLLOW_WINNER_ANNOUNCEMENT: {
    status: 422,
    body: {
      code: "SIGNING_DATE_MUST_FOLLOW_WINNER_ANNOUNCEMENT",
      message: "วันที่เริ่มลงนามในสัญญาได้ต้องเป็นวันทำการถัดจากวันประกาศผู้ชนะ",
    },
  },
  DURATION_SHORTER_THAN_TEMPLATE: {
    status: 422,
    body: {
      code: "DURATION_SHORTER_THAN_TEMPLATE",
      message: "ระยะใหม่สั้นกว่าค่าแม่แบบ กรุณายืนยันก่อนบันทึก",
    },
  },
  DOWNSTREAM_ADJUSTMENTS_WILL_BE_REPLACED: {
    status: 422,
    body: {
      code: "DOWNSTREAM_ADJUSTMENTS_WILL_BE_REPLACED",
      message: "วันที่ซึ่งเคยปรับในขั้นตอนหลังจะถูกคำนวณใหม่",
    },
  },
  MANUAL_DATE_CONFLICT: {
    status: 422,
    body: {
      code: "MANUAL_DATE_CONFLICT",
      message: "วันที่ใหม่ทำให้ลำดับขั้นตอนขัดกับวันที่ที่ตั้งไว้ในขั้นตอนถัดไป กรุณาปรับวันที่ให้สอดคล้องกันก่อนบันทึก",
    },
  },
  SCHEDULE_RESET_CONFIRMATION_REQUIRED: {
    status: 422,
    body: {
      code: "SCHEDULE_RESET_CONFIRMATION_REQUIRED",
      message: "การเปลี่ยนครั้งนี้จะคำนวณกำหนดการใหม่ กรุณายืนยันก่อนบันทึก",
    },
  },
};

export function mapProjectError(error: unknown): MappedProjectError {
  if (error instanceof ZodError) {
    return {
      status: 422,
      body: {
        code: "VALIDATION_ERROR",
        message: "ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง",
        fieldErrors: error.flatten().fieldErrors as Record<string, string[]>,
      },
    };
  }

  if (error instanceof Error && knownErrors[error.message]) {
    return knownErrors[error.message];
  }

  if (error instanceof Error && error.message.startsWith("GOOGLE_DRIVE_")) {
    const code = error.message.split(":")[0] ?? "GOOGLE_DRIVE_ERROR";
    return {
      status: 500,
      body: {
        code,
        message: `Google Drive storage error: ${code}`,
      },
    };
  }

  return {
    status: 500,
    body: {
      code: "INTERNAL_ERROR",
      message: "ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง",
    },
  };
}
