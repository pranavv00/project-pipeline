import { registerRoot } from "remotion";
import { RemotionRoot } from "./Root";

// The bundler's entry point. registerRoot lives apart from the compositions: https://www.remotion.dev/docs/register-root
registerRoot(RemotionRoot);
