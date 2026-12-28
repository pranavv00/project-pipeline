import { join } from "node:path";
import { runJob } from "../job";
import { editPodcast } from "./index";

let step = 0;
await runJob((folder, at) =>
  editPodcast(join(folder, "source"), join(folder, "edit.mp4"), { onStage: () => at(++step) }),
);
