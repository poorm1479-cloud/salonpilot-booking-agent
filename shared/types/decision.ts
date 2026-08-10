import { ActionCommand, InvalidBookingField } from "./action";
import { StageEnum } from "./enums/stage";
import { StateSnapshot } from "./state";

export enum DecisionType {
  ASK_MORE_INFO = "ASK_MORE_INFO",
  EXECUTE_ACTION = "EXECUTE_ACTION",
  CONFIRM = "CONFIRM",
  END = "END",
}

export type { ActionCommand, InvalidBookingField };

export type DecisionSummary = {
  decision_type: DecisionType;
  reason: string;
  had_action: boolean;
  action_command: ActionCommand | null;
  response_prompt: string | null;
  next_stage: StageEnum | null;
  offered_slots: string[] | null;
  selected_slot_id: string | null;
  clear_offered_slots: boolean;
  clear_booking_field: InvalidBookingField | null;
  set_phone_confirmed: boolean | null;
  clear_customer_phone: boolean;
  offered_cancel_bookings?: Array<{
    booking_id: string;
    service: string;
    date: string;
    time: string;
  }> | null;
  selected_cancel_booking?: {
    booking_id: string;
    service: string;
    date: string;
    time: string;
  } | null;
  clear_offered_cancel_bookings?: boolean;
  offered_services?: Array<{
    id: string;
    name: string;
    price_text: string;
  }> | null;
  clear_offered_services?: boolean;
  set_booking_service?: string | null;
  pending_cancel_booking_id?: string | null;
  pending_cancel_customer_name?: string | null;
  clear_pending_cancel?: boolean;
  cancel_name_retry_used?: boolean | null;
  clear_cancel_name_retry?: boolean;
  next_state?: StateSnapshot | null;
};
