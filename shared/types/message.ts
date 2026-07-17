import { ChannelEnum } from "./enums/channel";

export type UserInput = {
  raw_text: string;
  channel: ChannelEnum;
};

export type AssistantMessage = {
  role: "assistant";
  text: string;
};
