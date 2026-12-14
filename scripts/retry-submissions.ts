// Recover open submissions that have not reached a PR, including older intake failures.
import { recoverSubmissions } from "./lib/retry-submissions.ts";

if (!recoverSubmissions()) {
  process.exitCode = 1;
}
