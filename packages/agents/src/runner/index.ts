import { routedRunner } from "../providers/index";
export { manageProviders, ProviderFailure } from "../providers/index";
import type { Config } from "@studio/core";
import { createOfflineRunner, type OfflineRunnerOptions } from "./offline-runner";
import { type LiveRunnerOptions } from "./sdk-runner";
import type { AgentRunner } from "./types";

export * from "./types";
export * from "./prompt";
export * from "./fixture-key";
export { MAX_ATTEMPTS } from "./attempts";
export {
  createOfflineRunner,
  DEFAULT_FIXTURES_DIR,
  type OfflineRunnerOptions,
  type ScriptStep,
} from "./offline-runner";
export {
  createLiveRunner,
  DEFAULT_MODEL,
  TOOL_ALLOWANCE,
  type LiveRunnerOptions,
  type QueryFn,
} from "./sdk-runner";

/** The runner `AGENT_MODE` asks for. Fixture mode is the default and costs nothing. */
export function createAgentRunner(
  config: Pick<Config, "agentMode" | "providersFile">,
  options: OfflineRunnerOptions & Partial<Omit<LiveRunnerOptions, "query">>,
): AgentRunner {
  if (config.agentMode === "live") return routedRunner(config.providersFile, options);
  return createOfflineRunner(options);
}
