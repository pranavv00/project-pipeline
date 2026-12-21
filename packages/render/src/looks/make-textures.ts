import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { ffmpeg } from "@studio/media/ffmpeg";

const dir = new URL("../../public/textures/", import.meta.url);
await mkdir(dir, { recursive: true });
// Stretch coarse fibres horizontally before adding fine grain. https://ffmpeg.org/ffmpeg-filters.html#noise
await ffmpeg([
  "-f",
  "lavfi",
  "-i",
  "color=gray:s=512x2048,format=gray,noise=alls=85:all_seed=1703:allf=u,scale=2048:2048,noise=alls=100:all_seed=1854:allf=u",
  "-frames:v",
  "1",
  "-pix_fmt",
  "gray",
  "-threads",
  "1",
  fileURLToPath(new URL("paper.png", dir)),
]);
