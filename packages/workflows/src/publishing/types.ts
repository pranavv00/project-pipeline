import type { Diagnostics } from "../pipeline/failure";
import type { AccountId, Platform, VideoId, VideoState } from "@studio/core";
import type { Publication } from "@studio/db";

export interface Destination {
  platform: Platform;
  status: Publication["status"];
  reason: Publication["status_reason"];
  canResume: boolean;
  slot: number;
  check: number | null;
  updated: number;
  slotReason: Publication["slot_kind"];
}

export interface PublishingResult {
  videoId: VideoId;
  state: VideoState;
  now: number;
  paused: boolean;
  blocked?: boolean;
  destinations: Destination[];
  detail: string | null;
}

export interface PublishingActivities {
  alertPublishingFailure(id: VideoId, problem?: Diagnostics & { detail: string }): Promise<void>;
  scheduleVideo(id: VideoId): Promise<PublishingResult>;
  advancePublication(id: VideoId, platform: Platform): Promise<PublishingResult>;
  healthAccounts(): Promise<AccountId[]>;
  checkAccount(id: AccountId): Promise<{ reason: string | null }>;
}

/** A local runner can yield at a timer boundary and resume from the persisted rows. */
export type WaitUntil = (at: number, delayMs: number, interruptible: boolean) => Promise<boolean>;
