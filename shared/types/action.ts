import { ActionEnum } from "./enums/action";

export type ActionErrorCode =
  | "SLOT_CONFLICT"
  | "VALIDATION_FAILED"
  | "SYSTEM_ERROR";

export type InvalidBookingField =
  | "service"
  | "date"
  | "time"
  | "staff"
  | "phone";

export type ActionCommand = {
  command_type: ActionEnum;
};

export type ActionSummary = {
  command_type: ActionEnum;
  input: Record<string, unknown>;
  success: boolean;
  result_summary: unknown;
  duration_ms: number;
  error: string | null;
  error_code: ActionErrorCode | null;
  invalid_field: InvalidBookingField | null;
};
