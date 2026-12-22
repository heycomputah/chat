import { createCapacitorElectronApp } from "@capawesome/capacitor-electron";

import config from "./capacitor.electron.config";

// Raise libuv's worker pool above its default of 4 so a slow filesystem call
// (network mount, FUSE, cloud storage) cannot stall every other file read or
// asset load in the main process.
process.env.UV_THREADPOOL_SIZE ??= "16";

createCapacitorElectronApp(config);
