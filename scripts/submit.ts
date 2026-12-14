// Intake records a source for review. Artifact checks belong to the reviewer.
import { submitIssue } from "./lib/submit-issue.ts";

const issueNumber = process.env.ISSUE_NUMBER;
if (!issueNumber || !/^[1-9][0-9]*$/.test(issueNumber)) {
  console.error("ISSUE_NUMBER must be a positive issue number");
  process.exit(2);
}

try {
  submitIssue(issueNumber);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
