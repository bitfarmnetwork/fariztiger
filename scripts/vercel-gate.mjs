#!/usr/bin/env node
/**
 * Vercel Deployment Gate — the only sanctioned path to a Vercel production deploy.
 * Rules: skills/SKILL_RELEASE_QA_GATE.md §5. Every gate fails closed: a missing tool,
 * missing config, or zero collected tests is a FAIL, never a skip ("Real failure > fake success").
 *
 *   node scripts/vercel-gate.mjs                       # Gates 0–3, report only
 *   node scripts/vercel-gate.mjs --fail-fast           # stop at first failing gate
 *   node scripts/vercel-gate.mjs --deploy-prod --milestone M1-devnet-demo
 *                                                      # Gates 0–4, then `vercel deploy --prod`
 *
 * Gate 0  Integrity : no placeholder / skipped / focused tests; no fixtures imported by runtime code
 * Gate 1  Types     : tsc --noEmit for tsconfig.json (protocol) and tsconfig.web.json (terminal)
 * Gate 2  Tests     : vitest run (>0 tests, 0 failed/skipped) + anchor build + cargo test (LiteSVM/Mollusk)
 * Gate 3  Build     : next build apps/web
 * Gate 4  Approval  : committed governance/approvals/<milestone>.json for HEAD + interactive TTY confirmation
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { createInterface } from "node:readline/promises";

const EXIT_GATE_FAILED = 1;
const EXIT_USAGE = 2;
// Large builds (next build, cargo) can emit tens of MB of logs.
const MAX_CAPTURED_OUTPUT_BYTES = 256 * 1024 * 1024;
const LOG_TAIL_LINES = 40;
const SKIPPED_DIRECTORIES = new Set([
  ".git", "node_modules", "target", ".next", "dist", "build", "out", "coverage", ".gate", ".anchor", ".vercel",
]);
const RUNTIME_DIRECTORIES = [
  "app", "src", "components", "lib", "pages",
  // unified monorepo runtime code (Tray 2 terminal + Tray 1 SDK)
  join("apps", "web", "app"), join("apps", "web", "src"), join("packages", "sdk", "src"),
];
const MILESTONE_NAME_PATTERN = /^[A-Za-z0-9._-]+$/;
const APPROVALS_DIRECTORY = "governance/approvals";

// In JS it's possible to throw *anything*. A sensible programmer
// will only throw Errors but we must still check to satisfy
// TypeScript (and flag any craziness)
const ensureError = function (thrownObject) {
  if (thrownObject instanceof Error) {
    return thrownObject;
  }
  return new Error(`Non-Error thrown: ${String(thrownObject)}`);
};

const parseArguments = function (argv) {
  const options = { deployProd: false, milestone: null, failFast: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--deploy-prod") options.deployProd = true;
    else if (argument === "--fail-fast") options.failFast = true;
    else if (argument === "--help" || argument === "-h") options.help = true;
    else if (argument === "--milestone") {
      options.milestone = argv[index + 1] ?? null;
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  if (options.deployProd && !options.milestone) {
    throw new Error("--deploy-prod requires --milestone <name>");
  }
  if (options.milestone && !MILESTONE_NAME_PATTERN.test(options.milestone)) {
    throw new Error(`Invalid milestone name "${options.milestone}" (allowed: ${MILESTONE_NAME_PATTERN})`);
  }
  return options;
};

const runCommand = function (command, commandArguments, { cwd, env } = {}) {
  const result = spawnSync(command, commandArguments, {
    cwd,
    // Captured logs go into .gate/report.json, so strip ANSI colour codes.
    env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", ...env },
    encoding: "utf8",
    maxBuffer: MAX_CAPTURED_OUTPUT_BYTES,
  });
  return {
    exitCode: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    spawnError: result.error ? result.error.message : null,
  };
};

const getLogTail = function (text) {
  return text.trim().split("\n").slice(-LOG_TAIL_LINES).join("\n");
};

const getRepositoryRoot = function () {
  const result = runCommand("git", ["rev-parse", "--show-toplevel"]);
  return result.exitCode === 0 ? result.stdout.trim() : process.cwd();
};

const ROOT = getRepositoryRoot();

const runGit = function (gitArguments) {
  const result = runCommand("git", gitArguments, { cwd: ROOT });
  return { ok: result.exitCode === 0, output: result.stdout.trim(), error: result.stderr.trim() };
};

const isPackageInstalled = function (packageName) {
  return existsSync(join(ROOT, "node_modules", packageName, "package.json"));
};

const listFiles = function (directory) {
  const files = [];
  const walk = function (currentDirectory) {
    for (const entry of readdirSync(currentDirectory, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRECTORIES.has(entry.name)) walk(join(currentDirectory, entry.name));
      } else if (entry.isFile()) {
        files.push(join(currentDirectory, entry.name));
      }
    }
  };
  walk(directory);
  return files;
};

const isTestFile = function (relativePath) {
  const segments = relativePath.split(sep);
  const isInTestDirectory = segments.includes("tests") || segments.includes("__tests__");
  return /\.(test|spec)\.[cm]?[jt]sx?$/.test(relativePath) || (isInTestDirectory && /\.([cm]?[jt]sx?|rs)$/.test(relativePath));
};

const PLACEHOLDER_TEST_PATTERNS = [
  { pattern: /\b(?:it|test|describe|suite)\s*\.\s*(?:skip|only|todo)\b/, reason: "skipped/focused/todo test" },
  { pattern: /\bx(?:it|test|describe)\s*\(/, reason: "disabled test (x-prefix)" },
  { pattern: /\bassert(?:\.ok)?\s*\(\s*true\s*\)/, reason: "placeholder assert(true)" },
  { pattern: /\bexpect\s*\(\s*true\s*\)\s*\.\s*toBe(?:Truthy)?\s*\(\s*(?:true)?\s*\)/, reason: "placeholder expect(true)" },
  { pattern: /\b(?:it|test)\s*\(\s*(["'`]).*?\1\s*,\s*(?:async\s*)?\(\s*\)\s*=>\s*\{\s*\}\s*\)/, reason: "empty test body" },
  { pattern: /#\[\s*ignore\s*\]/, reason: "ignored Rust test" },
  { pattern: /\bassert!\s*\(\s*true\s*\)/, reason: "placeholder assert!(true)" },
];
const RUNTIME_FIXTURE_IMPORT_PATTERN = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)["'][^"']*(?:\/|^)(?:fixtures|__mocks__|mocks)\//;

const runIntegrityGate = function () {
  const findings = [];
  const files = listFiles(ROOT);
  const testFiles = [];
  for (const absolutePath of files) {
    const relativePath = relative(ROOT, absolutePath);
    if (relativePath.startsWith(`scripts${sep}vercel-gate`)) continue;
    const isTest = isTestFile(relativePath);
    const isRuntime = RUNTIME_DIRECTORIES.some((directory) => relativePath.startsWith(`${directory}${sep}`));
    if (!isTest && !isRuntime) continue;
    if (!/\.([cm]?[jt]sx?|rs)$/.test(relativePath)) continue;
    const lines = readFileSync(absolutePath, "utf8").split("\n");
    if (isTest) {
      testFiles.push(relativePath);
      lines.forEach((line, lineIndex) => {
        for (const { pattern, reason } of PLACEHOLDER_TEST_PATTERNS) {
          if (pattern.test(line)) findings.push(`${relativePath}:${lineIndex + 1} ${reason}`);
        }
      });
    } else {
      lines.forEach((line, lineIndex) => {
        if (RUNTIME_FIXTURE_IMPORT_PATTERN.test(line)) {
          findings.push(`${relativePath}:${lineIndex + 1} runtime code imports fixtures/mocks (mock-as-live)`);
        }
      });
    }
  }
  if (testFiles.length === 0) findings.push("no test files found (tests/**, *.test.*, *.spec.*)");
  return {
    passed: findings.length === 0,
    details: findings.length === 0 ? `${testFiles.length} test files scanned, no findings` : findings.join("\n"),
  };
};

const runTypesGate = function () {
  if (!existsSync(join(ROOT, "tsconfig.json"))) return { passed: false, details: "tsconfig.json not found" };
  if (!isPackageInstalled("typescript")) return { passed: false, details: "typescript not installed locally (run npm ci)" };
  // Unified repo: tsconfig.json = Tray 1 protocol (NodeNext), tsconfig.web.json = Tray 2 terminal (bundler/JSX).
  const projects = ["tsconfig.json", "tsconfig.web.json"].filter((project) => existsSync(join(ROOT, project)));
  const failures = [];
  for (const project of projects) {
    const result = runCommand("npx", ["--no-install", "tsc", "--noEmit", "-p", project], { cwd: ROOT });
    if (result.exitCode !== 0) failures.push(`[${project}]\n${getLogTail(result.stdout + result.stderr) || result.spawnError}`);
  }
  return {
    passed: failures.length === 0,
    details: failures.length === 0 ? `tsc --noEmit: 0 errors (${projects.join(", ")})` : failures.join("\n"),
  };
};

const runVitest = function () {
  if (!isPackageInstalled("vitest")) return { passed: false, details: "vitest not installed locally (run npm ci)" };
  const reportPath = join(ROOT, ".gate", "vitest.json");
  const result = runCommand(
    "npx",
    ["--no-install", "vitest", "run", "--reporter=default", "--reporter=json", `--outputFile.json=${reportPath}`],
    { cwd: ROOT },
  );
  if (!existsSync(reportPath)) {
    return { passed: false, details: `vitest produced no JSON report (exit ${result.exitCode})\n${getLogTail(result.stdout + result.stderr)}` };
  }
  const report = JSON.parse(readFileSync(reportPath, "utf8"));
  const counts = {
    total: report.numTotalTests ?? 0,
    passed: report.numPassedTests ?? 0,
    failed: report.numFailedTests ?? 0,
    skipped: report.numPendingTests ?? 0,
    todo: report.numTodoTests ?? 0,
  };
  const problems = [];
  if (result.exitCode !== 0) problems.push(`vitest exited ${result.exitCode}`);
  if (counts.total === 0) problems.push("zero tests collected");
  if (counts.failed > 0) problems.push(`${counts.failed} failed`);
  if (counts.skipped > 0 || counts.todo > 0) problems.push(`${counts.skipped} skipped, ${counts.todo} todo`);
  const summary = `vitest: ${counts.passed}/${counts.total} passed, ${counts.failed} failed, ${counts.skipped} skipped, ${counts.todo} todo`;
  return {
    passed: problems.length === 0,
    details: problems.length === 0 ? summary : `${summary}\n${problems.join("; ")}\n${getLogTail(result.stdout + result.stderr)}`,
    counts,
  };
};

const runProgramTests = function () {
  if (!existsSync(join(ROOT, "Anchor.toml"))) {
    return { passed: false, details: "Anchor.toml not found: protocol workspace missing (Tray 1 deliverable)" };
  }
  const agentFriendlyEnvironment = { NO_DNA: "1" };
  const build = runCommand("anchor", ["build"], { cwd: ROOT, env: agentFriendlyEnvironment });
  if (build.exitCode !== 0) {
    return { passed: false, details: `anchor build failed\n${getLogTail(build.stdout + build.stderr) || build.spawnError}` };
  }
  const cargoTest = runCommand("cargo", ["test", "--workspace"], { cwd: ROOT, env: agentFriendlyEnvironment });
  const output = cargoTest.stdout + cargoTest.stderr;
  const resultLinePattern = /test result: \w+\. (\d+) passed; (\d+) failed; (\d+) ignored/g;
  const counts = { passed: 0, failed: 0, ignored: 0 };
  for (const match of output.matchAll(resultLinePattern)) {
    counts.passed += Number(match[1]);
    counts.failed += Number(match[2]);
    counts.ignored += Number(match[3]);
  }
  const problems = [];
  if (cargoTest.exitCode !== 0) problems.push(`cargo test exited ${cargoTest.exitCode}`);
  if (counts.passed === 0) problems.push("zero Rust tests passed (LiteSVM/Mollusk suite missing?)");
  if (counts.failed > 0) problems.push(`${counts.failed} failed`);
  if (counts.ignored > 0) problems.push(`${counts.ignored} ignored`);
  const summary = `cargo test: ${counts.passed} passed, ${counts.failed} failed, ${counts.ignored} ignored`;
  return {
    passed: problems.length === 0,
    details: problems.length === 0 ? summary : `${summary}\n${problems.join("; ")}\n${getLogTail(output)}`,
    counts,
  };
};

const runTestsGate = function () {
  // Program first: `anchor build` produces target/deploy/*.so, which the LiteSVM
  // vitest suite loads. Running vitest first would test a stale or missing binary.
  const program = runProgramTests();
  const vitest = runVitest();
  return {
    passed: vitest.passed && program.passed,
    details: `[vitest] ${vitest.details}\n[anchor/litesvm] ${program.details}`,
    counts: { vitest: vitest.counts ?? null, cargo: program.counts ?? null },
  };
};

const runBuildGate = function () {
  if (!isPackageInstalled("next")) return { passed: false, details: "next not installed locally (run npm ci)" };
  // The Next.js app lives in apps/web (npm workspace); fall back to the root for single-app layouts.
  const appDirectory = existsSync(join(ROOT, "apps", "web", "next.config.ts")) ? join("apps", "web") : ".";
  const result = runCommand("npx", ["--no-install", "next", "build", appDirectory], { cwd: ROOT, env: { NEXT_TELEMETRY_DISABLED: "1" } });
  return {
    passed: result.exitCode === 0,
    details: result.exitCode === 0 ? `next build ${appDirectory}: success` : getLogTail(result.stdout + result.stderr) || result.spawnError,
  };
};

const runApprovalGate = async function (milestone, earlierGatesPassed) {
  const problems = [];
  if (!earlierGatesPassed) problems.push("Gates 0–3 did not all pass in this run");

  const headCommit = runGit(["rev-parse", "HEAD"]);
  if (!headCommit.ok) return { passed: false, details: "not a git repository / no HEAD" };

  const dirtyEntries = runGit(["status", "--porcelain"]).output.split("\n").filter((line) => line.trim() !== "");
  if (dirtyEntries.length > 0) problems.push(`worktree not clean:\n${dirtyEntries.join("\n")}`);

  const remoteBranchesWithHead = runGit(["branch", "-r", "--contains", "HEAD"]);
  if (!remoteBranchesWithHead.ok || remoteBranchesWithHead.output === "") problems.push("HEAD is not pushed to any remote branch");

  const approvalPath = `${APPROVALS_DIRECTORY}/${milestone}.json`;
  if (!runGit(["ls-files", "--error-unmatch", approvalPath]).ok) {
    problems.push(`${approvalPath} is not a committed file`);
  } else {
    try {
      const approval = JSON.parse(readFileSync(join(ROOT, approvalPath), "utf8"));
      if (approval.milestone !== milestone) problems.push(`approval.milestone "${approval.milestone}" != "${milestone}"`);
      if (approval.scope !== "vercel-prod") problems.push(`approval.scope must be "vercel-prod"`);
      if (typeof approval.approved_by !== "string" || approval.approved_by.trim() === "") problems.push("approval.approved_by is empty");
      if (typeof approval.approved_at_utc !== "string" || Number.isNaN(Date.parse(approval.approved_at_utc))) {
        problems.push("approval.approved_at_utc is not a valid UTC timestamp");
      }
      const approvedCommit = runGit(["rev-parse", "--verify", `${approval.commit}^{commit}`]);
      if (!approvedCommit.ok || !/^[0-9a-f]{40}$/.test(String(approval.commit))) {
        problems.push("approval.commit must be a full 40-char commit SHA present in this repository");
      } else if (approvedCommit.output !== headCommit.output) {
        // The approval file cannot contain the SHA of the commit that adds it, so the approved
        // commit may be an ancestor provided nothing but approval records changed since.
        const isAncestor = runGit(["merge-base", "--is-ancestor", approvedCommit.output, "HEAD"]).ok;
        const changedSinceApproval = runGit(["diff", "--name-only", approvedCommit.output, "HEAD"]).output
          .split("\n").filter((path) => path !== "" && !path.startsWith(`${APPROVALS_DIRECTORY}/`));
        if (!isAncestor) problems.push("approved commit is not an ancestor of HEAD");
        if (changedSinceApproval.length > 0) {
          problems.push(`files changed since the approved commit (re-approval required):\n${changedSinceApproval.join("\n")}`);
        }
      }
    } catch (thrownObject) {
      problems.push(`cannot parse ${approvalPath}: ${ensureError(thrownObject).message}`);
    }
  }

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    problems.push("non-interactive session: production deploys require a human at a TTY (agents/CI are refused)");
  }
  if (problems.length > 0) return { passed: false, details: problems.join("\n") };

  const shortCommit = headCommit.output.slice(0, 7);
  const expectedConfirmation = `DEPLOY ${shortCommit}`;
  const readline = createInterface({ input: process.stdin, output: process.stdout });
  const typedConfirmation = await readline.question(
    `\nMilestone "${milestone}" approved for ${headCommit.output}.\nType "${expectedConfirmation}" to deploy to Vercel PRODUCTION: `,
  );
  readline.close();
  if (typedConfirmation.trim() !== expectedConfirmation) {
    return { passed: false, details: "confirmation text did not match; deploy aborted" };
  }
  return { passed: true, details: `approved by committed record ${approvalPath} and TTY confirmation` };
};

const printSummary = function (gateResults) {
  console.log("\n================ VERCEL GATE SUMMARY ================");
  for (const gate of gateResults) {
    console.log(`${gate.status.padEnd(8)} Gate ${gate.id} ${gate.name}`);
    if (gate.status !== "PASS" && gate.details) {
      console.log(gate.details.split("\n").map((line) => `           ${line}`).join("\n"));
    }
  }
};

const main = async function () {
  let options;
  try {
    options = parseArguments(process.argv.slice(2));
  } catch (thrownObject) {
    console.error(ensureError(thrownObject).message);
    process.exit(EXIT_USAGE);
  }
  if (options.help) {
    console.log(readFileSync(new URL(import.meta.url), "utf8").split("*/")[0]);
    return;
  }

  mkdirSync(join(ROOT, ".gate"), { recursive: true });
  const startedAt = new Date().toISOString();
  const gates = [
    { id: 0, name: "Integrity (no placeholder/skipped tests, no mock-as-live)", run: runIntegrityGate },
    { id: 1, name: "Types (tsc --noEmit)", run: runTypesGate },
    { id: 2, name: "Tests (vitest + anchor build + cargo test)", run: runTestsGate },
    { id: 3, name: "Build (next build)", run: runBuildGate },
  ];
  const gateResults = [];
  let stopRemaining = false;
  for (const gate of gates) {
    if (stopRemaining) {
      gateResults.push({ id: gate.id, name: gate.name, status: "NOT_RUN", details: "skipped by --fail-fast after an earlier failure" });
      continue;
    }
    console.log(`\n--- Gate ${gate.id}: ${gate.name}`);
    const gateStartedAt = Date.now();
    let outcome;
    try {
      outcome = await gate.run();
    } catch (thrownObject) {
      outcome = { passed: false, details: `gate crashed: ${ensureError(thrownObject).message}` };
    }
    const status = outcome.passed ? "PASS" : "FAIL";
    console.log(`${status}: ${outcome.details}`);
    gateResults.push({ id: gate.id, name: gate.name, status, details: outcome.details, counts: outcome.counts, durationMs: Date.now() - gateStartedAt });
    if (!outcome.passed && options.failFast) stopRemaining = true;
  }

  const earlierGatesPassed = gateResults.every((gate) => gate.status === "PASS");
  let deployment = null;
  if (options.deployProd) {
    console.log("\n--- Gate 4: Human milestone approval");
    const approval = await runApprovalGate(options.milestone, earlierGatesPassed);
    gateResults.push({ id: 4, name: "Human milestone approval", status: approval.passed ? "PASS" : "FAIL", details: approval.details });
    if (approval.passed) {
      console.log("\nAll gates passed. Running: vercel deploy --prod");
      const deployResult = spawnSync("npx", ["--no-install", "vercel", "deploy", "--prod"], { cwd: ROOT, stdio: "inherit" });
      deployment = { command: "vercel deploy --prod", exitCode: deployResult.status };
    }
  } else {
    gateResults.push({ id: 4, name: "Human milestone approval", status: "NOT_RUN", details: "report-only mode (no --deploy-prod)" });
  }

  const allPassed = gateResults.filter((gate) => gate.status !== "NOT_RUN").every((gate) => gate.status === "PASS");
  const deploymentSucceeded = deployment === null || deployment.exitCode === 0;
  const verdict = allPassed && deploymentSucceeded ? (options.deployProd ? "DEPLOYED" : "READY_FOR_APPROVAL") : "BLOCKED";
  const report = {
    startedAt,
    finishedAt: new Date().toISOString(),
    commit: runGit(["rev-parse", "HEAD"]).output || null,
    branch: runGit(["rev-parse", "--abbrev-ref", "HEAD"]).output || null,
    mode: options.deployProd ? "deploy-prod" : "report-only",
    milestone: options.milestone,
    gates: gateResults,
    deployment,
    verdict,
  };
  writeFileSync(join(ROOT, ".gate", "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  printSummary(gateResults);
  console.log(`\nVERDICT: ${verdict}   (report: .gate/report.json)`);
  if (verdict === "BLOCKED") process.exit(EXIT_GATE_FAILED);
};

await main();
