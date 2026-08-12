/**
 * @deprecated Import from `@/lib/supabase/booking-rules` instead.
 * Re-exports kept so existing imports keep working during the Supabase migration.
 */
export {
  BOOKING_RULES_CHANGE_EVENT,
  DEFAULT_BOOKING_RULES,
  formatAdvanceLabel,
  formatBufferLabel,
  formatCancellationLabel,
  nextAdvanceDays,
  nextBufferMinutes,
  nextCancellationHours,
  summarizeBookingRules,
  type BookingRulesSettings,
} from "@/lib/supabase/booking-rules";
