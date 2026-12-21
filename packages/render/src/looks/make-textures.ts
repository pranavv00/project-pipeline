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

const recipes = {
  // A 45 degree halftone screen, as a newspaper prints a photograph.
  photo:
    "color=gray:s=2048x2048,format=gray,geq=lum='if(lt(hypot(mod(X+Y,8)-4,mod(X-Y+4096,8)-4),2.4),40,205)'",
  // Static drawn along the scan, wider than it is tall.
  crt: "color=gray:s=256x1024,format=gray,noise=alls=100:all_seed=1958:allf=u,scale=2048:2048:flags=neighbor",
  // Frost: soft patches under fine ice.
  glass:
    "color=gray:s=64x64,format=gray,noise=alls=100:all_seed=1974:allf=u,scale=512:512:flags=bicubic,noise=alls=40:all_seed=1987:allf=u,scale=2048:2048:flags=neighbor",
};
for (const [name, recipe] of Object.entries(recipes))
  await ffmpeg([
    "-f",
    "lavfi",
    "-i",
    recipe,
    "-frames:v",
    "1",
    "-pix_fmt",
    "gray",
    "-threads",
    "1",
    fileURLToPath(new URL(name + ".png", dir)),
  ]);
