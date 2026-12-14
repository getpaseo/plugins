import { isSubmissionIssue } from "./issue.ts";
import { AuthorError } from "./problems.ts";
import { ghJson } from "./shell.ts";
import { submitIssue } from "./submit-issue.ts";

interface OpenIssueNode {
  number: number;
  body: string;
  labels: { nodes: Array<{ name: string }> };
}

interface OpenIssuesPage {
  data: {
    repository: {
      issues: { nodes: OpenIssueNode[] };
    };
  };
}

interface PullRequestNode {
  headRefName: string;
  state: string;
}

interface OpenPullRequestsPage {
  data: {
    repository: {
      pullRequests: { nodes: PullRequestNode[] };
    };
  };
}

const OPEN_ISSUES_QUERY =
  'query($endCursor:String){repository(owner:"getpaseo",name:"plugins"){issues(states:OPEN,first:100,after:$endCursor,orderBy:{field:CREATED_AT,direction:ASC}){nodes{number body labels(first:100){nodes{name}}}pageInfo{hasNextPage endCursor}}}}';

const OPEN_PRS_QUERY =
  'query($endCursor:String){repository(owner:"getpaseo",name:"plugins"){pullRequests(states:OPEN,first:100,after:$endCursor){nodes{headRefName state}pageInfo{hasNextPage endCursor}}}}';

function paginateGraphql<T>(query: string): T[] {
  const raw = ghJson<T | T[]>(["api", "graphql", "--paginate", "--slurp", "-f", `query=${query}`]);
  return Array.isArray(raw) ? raw : [raw];
}

/** Recover open submissions that have not reached a PR, paginating all open issues and PRs. */
export function recoverSubmissions(
  processIssue: (issueNumber: string) => void = submitIssue,
): boolean {
  const issuePages = paginateGraphql<OpenIssuesPage>(OPEN_ISSUES_QUERY);
  const issues = issuePages.flatMap((page) => page.data.repository.issues.nodes);

  const prPages = paginateGraphql<OpenPullRequestsPage>(OPEN_PRS_QUERY);
  const openBranches = new Set(
    prPages
      .flatMap((page) => page.data.repository.pullRequests.nodes)
      .filter((pr) => pr.state === "OPEN" || pr.state === "MERGED")
      .map((pr) => pr.headRefName),
  );

  let failed = false;
  for (const issue of issues) {
    const hasLabel = issue.labels.nodes.some((label) => label.name === "submission");
    if (!hasLabel && !isSubmissionIssue(issue.body)) continue;
    if (openBranches.has(`submit/issue-${issue.number}`)) continue;
    try {
      processIssue(String(issue.number));
    } catch (error) {
      if (error instanceof AuthorError) {
        console.warn(`Issue #${issue.number} needs author action: ${error.message}`);
      } else {
        console.error(`Issue #${issue.number} failed:`, error);
        failed = true;
      }
    }
  }
  return !failed;
}
