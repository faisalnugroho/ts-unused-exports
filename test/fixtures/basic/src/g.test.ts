// Ignored by default: imports from here must NOT count as usage,
// and its own exports must NOT be reported.
import { unusedFn } from "./a";

export const testOnly = unusedFn();
