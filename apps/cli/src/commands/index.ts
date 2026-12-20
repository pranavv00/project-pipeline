import type { Command } from "../command";
import { researchCommand } from "./research";

/** Every command, in the order help lists them. Add a command with one import and one entry. */
export const COMMANDS: readonly Command[] = [researchCommand];

import { reportCommand } from "./report";
(COMMANDS as Command[]).push(reportCommand);
