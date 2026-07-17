import { StageEnum } from "./enums/stage";
import { ActionSummary } from "./action";
import { DecisionSummary } from "./decision";
import { AssistantMessage, UserInput } from "./message";
import { NluResult } from "./nlu";
import { StateSnapshot } from "./state";

export type PerformanceMetrics = {
  total_ms: number;
  session_load_ms: number;
  nlu_ms: number;
  nlu_groq_ms?: number | null;
  nlu_provider_used?: "groq" | "openai" | "mock" | null;
  nlu_provider_timing_ms?: number | null;
  decision_ms: number;
  action_ms: number;
  state_update_ms: number;
  persist_ms: number;
  persist_deferred?: boolean;
};

export type TurnMeta = {
  trace_id: string;
  session_id: string;
  turn_index: number;
  stage_before: StageEnum;
  stage_after: StageEnum;
  timestamp: string;
};

export type TurnResult = {
  turn_meta: TurnMeta;
  user_input: UserInput;
  nlu: NluResult;
  decision: DecisionSummary;
  action: ActionSummary | null;
  state: StateSnapshot;
  message: AssistantMessage;
  performance: PerformanceMetrics;
};
