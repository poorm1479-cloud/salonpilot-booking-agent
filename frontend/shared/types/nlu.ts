import { IntentEnum } from "./enums/intent";

export type EntityValue = {
  raw_text: string;
  resolved: unknown | null;
  confidence: number;
};

export type NluResult = {
  intent: IntentEnum;
  confidence: number;
  entities: Record<string, EntityValue>;
  provider_used?: "groq" | "openai" | "mock" | null;
  provider_timing_ms?: number | null;
};
