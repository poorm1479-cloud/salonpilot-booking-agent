import { StageEnum } from "./enums/stage";

export type ConversationHistoryEntry = {
  role: "assistant" | "user";
  text: string;
};

export type StateSnapshot = {
  stage: StageEnum;
  booking: {
    service: string | null;
    /** Catalog-verified service name; skip re-validation while this matches service. */
    confirmed_service_name?: string | null;
    date: string | null;
    time: string | null;
    staff: string | null;
  };
  customer: {
    id: string | null;
    name: string | null;
    phone: string | null;
    phone_confirmed: boolean;
    /** Transient per-turn flag from NLU merge; optional in stored snapshots. */
    phone_format_invalid?: boolean;
  };
  offered_slots: string[];
  selected_slot_id: string | null;
  offered_cancel_bookings?: Array<{
    booking_id: string;
    service: string;
    date: string;
    time: string;
  }>;
  offered_services?: Array<{
    id: string;
    name: string;
    price_text: string;
  }>;
  pending_cancel_booking_id?: string | null;
  pending_cancel_customer_name?: string | null;
  cancel_name_retry_used?: boolean;
  conversation_history: ConversationHistoryEntry[];
};
