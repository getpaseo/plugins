// Recover open submissions that have not reached a PR, including older intake failures.
import { isSubmissionIssue } from "./lib/issue.ts";
import { AuthorError } from "./lib/problems.ts";
import { ghJson } from "./lib/shell.ts";
import { submitIssue } from "./lib/submit-issue.ts";

const issues = ghJson<Array<{ number: number; body: string; labels: Array<{ name: string }> }>>([
  "issue", "list", "--state", "open", "--limit", "1000", "--json", "number,body,labels",
]);
const branches = new Set(ghJson<Array<{ headRefName: string; state: string }>>([
  "pr", "list", "--state", "all", "--limit", "1000", "--json", "headRefName,state",
]).filter((pr) => pr.state === "OPEN" || pr.state === "MERGED").map((pr) => pr.headRefName));

for (const issue of issues.reverse()) {
  if (!issue.labels.some((label) => label.name === "submission") && !isSubmissionIssue(issue.body)) continue;
  if (branches.has(`submit/issue-${issue.number}`)) continue;
  try {
    submitIssue(String(issue.number));
  } catch (error) {
    if (error instanceof AuthorError) {
      console.warn(`Issue #${issue.number} needs author action: ${error.message}`);
    } else {
      console.error(`Issue #${issue.number} failed:`, error);
      process.exitCode = 1;
    }
  }
}
