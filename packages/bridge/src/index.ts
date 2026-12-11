import { fileURLToPath } from "node:url";

// Absolute path of the browser script the engine injects into the drawio page.
export const bridgeScriptPath = fileURLToPath(new URL("./bridge.js", import.meta.url));
