const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");

const port = Number(process.env.PORT) || 42424;

const dataRoot = path.join(__dirname, "..", "data");
const assetsRoot = path.join(dataRoot, "assets");
const jobsFile = path.join(dataRoot, "jobs.json");
const runsFile = path.join(dataRoot, "runs.json");
const settingsFile = path.join(dataRoot, "settings.json");

function ensureDataDirs() {
  fs.mkdirSync(assetsRoot, { recursive: true });
}

function loadJson(filePath, fallback) {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    return JSON.parse(raw);
  } catch (error) {
    return fallback;
  }
}

function saveJson(filePath, payload) {
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2));
}

ensureDataDirs();

let jobs = loadJson(jobsFile, []).map((job) => ({
  status: "idle",
  currentRunId: null,
  ...job,
}));
let runs = loadJson(runsFile, []);
let settings = loadJson(settingsFile, { openaiApiKey: "" });

function persist() {
  saveJson(jobsFile, jobs);
  saveJson(runsFile, runs);
}

function persistSettings() {
  saveJson(settingsFile, settings);
}

function nextRunAtFor(schedule, scheduleConfig = {}, fromDate = new Date()) {
  const base = new Date(fromDate);
  if (schedule === "Hourly") {
    base.setHours(base.getHours() + 1);
  } else if (schedule === "Daily") {
    const hour = Number(scheduleConfig.hour);
    if (Number.isNaN(hour) || hour < 0 || hour > 23) {
      return null;
    }
    const next = new Date(base);
    next.setHours(hour, 0, 0, 0);
    if (next <= base) {
      next.setDate(next.getDate() + 1);
    }
    return next.toISOString();
  } else if (schedule === "Weekly") {
    const weekdayMap = {
      Sunday: 0,
      Monday: 1,
      Tuesday: 2,
      Wednesday: 3,
      Thursday: 4,
      Friday: 5,
      Saturday: 6,
    };
    const targetDay = weekdayMap[scheduleConfig.weekday];
    if (targetDay === undefined) {
      return null;
    }
    const next = new Date(base);
    next.setHours(9, 0, 0, 0);
    const currentDay = next.getDay();
    let dayOffset = targetDay - currentDay;
    if (dayOffset < 0 || (dayOffset === 0 && next <= base)) {
      dayOffset += 7;
    }
    next.setDate(next.getDate() + dayOffset);
    return next.toISOString();
  } else {
    return null;
  }
  return base.toISOString();
}

function createRun(job) {
  const runId = crypto.randomUUID();
  const startedAt = new Date().toISOString();
  const run = {
    id: runId,
    jobId: job.id,
    status: "running",
    startedAt,
    endedAt: null,
    exitCode: null,
    outputType: job.outputType || "document",
    baseBranch: job.baseBranch || "main",
    prUrl: null,
    branchName: null,
    assets: [],
  };
  job.status = "running";
  job.currentRunId = runId;
  console.log(
    `[vizr] job ${job.id} "${job.name}" started run ${runId} (${job.agent})`
  );
  runs.push(run);
  return run;
}

function writeRunAsset(run, filename, contents) {
  const assetId = crypto.randomUUID();
  const assetDir = path.join(assetsRoot, run.jobId, run.id);
  fs.mkdirSync(assetDir, { recursive: true });
  const assetPath = path.join(assetDir, filename);
  fs.writeFileSync(assetPath, contents);
  const asset = {
    id: assetId,
    runId: run.id,
    type: "text/plain",
    path: assetPath,
    filename,
  };
  run.assets.push(asset);
  return asset;
}

function buildCommand(job) {
  const systemPrompt = buildSystemPrompt(job);
  if (job.agent === "Claude") {
    return {
      command: "claude",
      args: [
        "--dangerously-skip-permission",
        "--system-prompt",
        systemPrompt,
        "-p",
        job.prompt || "",
      ],
      env: {},
    };
  }
  if (job.agent === "Vizr Agent") {
    return null;
  }
  const combinedPrompt = [systemPrompt, job.prompt]
    .map((value) => (value || "").trim())
    .filter(Boolean)
    .join("\n\n");
  const escapedPrompt = escapeShellArg(combinedPrompt);
  const codexCommand = `codex exec ${escapedPrompt}`;
  return {
    command: "script",
    args: ["-q", "-c", codexCommand, "/dev/null"],
    env: {
      TERM: "dumb",
      COLUMNS: "120",
      LINES: "40",
    },
  };
}

function escapeShellArg(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function buildUserCommand(job) {
  const systemPrompt = buildSystemPrompt(job);
  if (job.agent === "Claude") {
    return `claude --dangerously-skip-permission --system-prompt "${systemPrompt}" -p "${job.prompt || ""}"`;
  }
  if (job.agent === "Vizr Agent") {
    const model = process.env.OPENAI_MODEL || "gpt-4.1-mini";
    return `vizr-agent --model ${model} (OpenAI Agent SDK)`;
  }
  const combinedPrompt = [systemPrompt, job.prompt]
    .map((value) => (value || "").trim())
    .filter(Boolean)
    .join("\n\n");
  return `codex exec "${combinedPrompt}"`;
}

function buildSystemPrompt(job) {
  const base = (job.systemPrompt || "").trim();
  const baseBranch = job.baseBranch || "main";
  const outputInstruction =
    job.outputType === "code"
      ? [
          "Output format:",
          `Attempt to create a pull request against ${baseBranch}. If you cannot create a PR, create a new branch off ${baseBranch} and provide the branch name.`,
          "Respond with either a PR URL wrapped in <VIZR_PR_URL>...</VIZR_PR_URL> or a branch name wrapped in <VIZR_BRANCH>...</VIZR_BRANCH>.",
        ].join(" ")
      : [
          "Output format:",
          "Respond with markdown wrapped in <VIZR_DOCUMENT>...</VIZR_DOCUMENT>.",
        ].join(" ");
  return [base, outputInstruction].filter(Boolean).join("\n\n");
}

function parseAgentOutput(job, outputText) {
  if (!outputText) {
    return { document: "", prUrl: null, branchName: null, raw: "" };
  }
  const raw = String(outputText);
  if (job.outputType === "code") {
    const match = raw.match(/<VIZR_PR_URL>([\s\S]*?)<\/VIZR_PR_URL>/i);
    const prUrl = (match ? match[1] : extractFirstUrl(raw) || "").trim();
    if (prUrl) {
      return { document: "", prUrl, branchName: null, raw };
    }
    const branchName = extractBranchFromText(raw);
    return { document: "", prUrl: null, branchName: branchName || null, raw };
  }
  const match = raw.match(/<VIZR_DOCUMENT>([\s\S]*?)<\/VIZR_DOCUMENT>/i);
  const document = (match ? match[1] : raw).trim();
  return { document, prUrl: null, branchName: null, raw };
}

function extractFirstUrl(text) {
  if (!text) {
    return null;
  }
  const match = text.match(/https?:\/\/[^\s)]+/);
  if (!match) {
    return null;
  }
  if (match[0].includes("localhost")) {
    return null;
  }
  return match[0];
}

function extractBranchFromText(text) {
  if (!text) {
    return "";
  }
  const matches = [...String(text).matchAll(/<VIZR_BRANCH>([\s\S]*?)<\/VIZR_BRANCH>/gi)];
  if (!matches.length) {
    return "";
  }
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const value = (matches[i][1] || "").trim();
    const normalized = value.toLowerCase();
    if (value && normalized !== "..." && normalized !== "n/a") {
      return value;
    }
  }
  return "";
}

function finalizeRun(job, run, status, exitCode = null) {
  const vizrDir = path.join(job.directory, ".vizr");
  try {
    fs.mkdirSync(vizrDir, { recursive: true });
  } catch (error) {
    // ignore metadata directory creation failures
  }

  run.status = status;
  run.endedAt = new Date().toISOString();
  run.exitCode = exitCode;
  job.status = "idle";
  job.currentRunId = null;
  if (status === "success") {
    job.lastSuccessAt = run.endedAt;
  }
  job.nextRunAt = nextRunAtFor(
    job.schedule,
    job.scheduleConfig,
    new Date(run.endedAt)
  );
  persist();

  const runHistoryPath = path.join(vizrDir, "run_history.json");
  const history = loadJson(runHistoryPath, []);
  history.push({
    jobName: job.name,
    agent: job.agent,
    directory: job.directory,
    startedAt: run.startedAt,
    endedAt: run.endedAt,
    command: buildUserCommand(job),
    exitCode,
    status,
    systemPrompt: job.systemPrompt || "",
    prompt: job.prompt || "",
    assets: run.assets.map((asset) => asset.path),
  });
  try {
    saveJson(runHistoryPath, history);
  } catch (error) {
    // ignore metadata write failures
  }
}

const activeRuns = new Map();

async function executeVizrAgent(job, run) {
  const apiKey = process.env.OPENAI_API_KEY || settings.openaiApiKey;
  if (!apiKey) {
    writeRunAsset(
      run,
      "error.txt",
      "OpenAI API key is not set in settings or OPENAI_API_KEY."
    );
    finalizeRun(job, run, "failed", 1);
    return;
  }

  let OpenAIClient = null;
  try {
    // eslint-disable-next-line global-require
    OpenAIClient = require("openai");
  } catch (error) {
    writeRunAsset(
      run,
      "error.txt",
      "Missing OpenAI SDK dependency. Install with: npm install openai"
    );
    finalizeRun(job, run, "failed", 1);
    return;
  }

  const model = process.env.OPENAI_MODEL || "gpt-4.1-mini";
  run.command = "vizr-agent";
  run.args = [`--model=${model}`];
  run.commandLine = `vizr-agent --model ${model}`;
  run.userCommand = buildUserCommand(job);

  try {
    const client = new OpenAIClient({ apiKey });
    const response = await client.responses.create({
      model,
      instructions: buildSystemPrompt(job),
      input: job.prompt || "",
      tools: [{ type: "code_interpreter" }, { type: "web_search" }],
    });
    const outputText = response.output_text || "";
      if (outputText) {
        const parsed = parseAgentOutput(job, outputText);
        if (parsed.document) {
          writeRunAsset(run, "document.md", parsed.document);
        } else {
          writeRunAsset(run, "agent_output.txt", parsed.raw);
        }
        run.prUrl = parsed.prUrl;
        run.branchName = parsed.branchName;
      }
    finalizeRun(job, run, "success", 0);
  } catch (error) {
    writeRunAsset(run, "error.txt", String(error));
    finalizeRun(job, run, "failed", 1);
  }
}

function executeRun(job, run) {
  if (job.agent === "Vizr Agent") {
    return executeVizrAgent(job, run);
  }
  const { command, args, env } = buildCommand(job);
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;

    run.command = command;
    run.args = args;
    run.commandLine = [command, ...args].join(" ");
    run.userCommand = buildUserCommand(job);
    const child = spawn(command, args, {
      cwd: job.directory,
      env: { ...process.env, ...env },
    });
    activeRuns.set(job.id, { child, runId: run.id });
    console.log(
      `[vizr] run ${run.id} executing: ${command} ${args
        .map((arg) => JSON.stringify(arg))
        .join(" ")}`
    );

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.on("error", (error) => {
      if (settled) {
        return;
      }
      settled = true;
      writeRunAsset(run, "error.txt", String(error));
      activeRuns.delete(job.id);
      console.log(`[vizr] run ${run.id} spawn error: ${error.message}`);
      finalizeRun(job, run, "failed", null);
      resolve();
    });

    child.on("close", (code, signal) => {
      if (settled) {
        return;
      }
      settled = true;
      activeRuns.delete(job.id);
      console.log(
        `[vizr] run ${run.id} completed: status=${
          signal ? "stopped" : code === 0 ? "success" : "failed"
        } exitCode=${code ?? "n/a"} signal=${signal || "none"}`
      );
      if (stdout) {
        writeRunAsset(run, "stdout.txt", stdout);
        const parsed = parseAgentOutput(job, stdout);
        if (parsed.document) {
          writeRunAsset(run, "document.md", parsed.document);
        }
        if (job.outputType === "code") {
          run.prUrl = parsed.prUrl;
          run.branchName = parsed.branchName;
        }
      }
      if (stderr) {
        writeRunAsset(run, "stderr.txt", stderr);
      }
      const status = signal ? "stopped" : code === 0 ? "success" : "failed";
      finalizeRun(job, run, status, code);
      resolve();
    });
  });
}

function scheduleDueJobs() {
  const now = new Date();
  for (const job of jobs) {
    if (!job.nextRunAt) {
      continue;
    }
    const due = new Date(job.nextRunAt);
    if (Number.isNaN(due.getTime()) || due > now) {
      continue;
    }
    console.log(`[vizr] job ${job.id} due; starting scheduled run`);
    const run = createRun(job);
    executeRun(job, run);
  }
}

setInterval(scheduleDueJobs, 30 * 1000);

function respondJson(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(payload));
}

const allowedOrigins = new Set(
  (process.env.CORS_ALLOW_ORIGINS || "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
);

function applyCors(req, res) {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1024 * 1024) {
        reject(new Error("payload_too_large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!body) {
        resolve(null);
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch (error) {
        reject(new Error("invalid_json"));
      }
    });
  });
}

function isValidDirectoryPath(directory) {
  if (directory.includes("~")) {
    return { ok: false, reason: "tilde_path" };
  }
  try {
    const stats = fs.statSync(directory);
    if (!stats.isDirectory()) {
      return { ok: false, reason: "not_directory" };
    }
  } catch (error) {
    return { ok: false, reason: "not_found" };
  }
  return { ok: true };
}

function findAsset(jobId, runId, assetId) {
  const run = runs.find((entry) => entry.id === runId && entry.jobId === jobId);
  if (!run) {
    return null;
  }
  return run.assets.find((item) => item.id === assetId) || null;
}

function deleteJobData(jobId) {
  const jobIndex = jobs.findIndex((job) => job.id === jobId);
  if (jobIndex === -1) {
    return false;
  }
  jobs.splice(jobIndex, 1);
  runs = runs.filter((run) => run.jobId !== jobId);
  const jobAssetPath = path.join(assetsRoot, jobId);
  try {
    fs.rmSync(jobAssetPath, { recursive: true, force: true });
  } catch (error) {
    // ignore filesystem cleanup failures
  }
  persist();
  return true;
}

const routes = [
  { method: "GET", pattern: /^\/health$/, handler: () => ({ ok: true }) },
  {
    method: "GET",
    pattern: /^\/settings\/openai$/,
    handler: () => ({
      connected: Boolean(process.env.OPENAI_API_KEY || settings.openaiApiKey),
    }),
  },
  {
    method: "POST",
    pattern: /^\/settings\/openai$/,
    handler: async (req) => {
      const payload = await readJsonBody(req);
      if (!payload) {
        return { status: 400, body: { error: "missing_body" } };
      }
      const apiKey = String(payload.apiKey || "").trim();
      if (!apiKey) {
        return { status: 400, body: { error: "missing_api_key" } };
      }
      settings.openaiApiKey = apiKey;
      persistSettings();
      return { status: 200, body: { connected: true } };
    },
  },
  { method: "GET", pattern: /^\/jobs$/, handler: () => ({ jobs }) },
  {
    method: "POST",
    pattern: /^\/jobs$/,
    handler: async (req) => {
      const payload = await readJsonBody(req);
      if (!payload) {
        return { status: 400, body: { error: "missing_body" } };
      }
      const {
        name,
        agent,
        directory,
        schedule,
        prompt,
        systemPrompt,
        scheduleConfig,
        outputType,
        baseBranch,
      } = payload;
      const resolvedOutputType = outputType || "document";
      const resolvedBaseBranch = baseBranch || "main";
      if (!name || !agent || !directory || !schedule || !prompt) {
        return { status: 400, body: { error: "missing_fields" } };
      }
      if (!["document", "code"].includes(resolvedOutputType)) {
        return { status: 400, body: { error: "invalid_output_type" } };
      }
      const directoryCheck = isValidDirectoryPath(directory);
      if (!directoryCheck.ok) {
        if (directoryCheck.reason === "tilde_path") {
          return {
            status: 400,
            body: {
              error: "invalid_directory",
              message: "Use a fully qualified path instead of ~.",
            },
          };
        }
        return {
          status: 400,
          body: {
            error: "invalid_directory",
            message: "Directory does not exist or is not accessible.",
          },
        };
      }
      const nextRunAt = nextRunAtFor(schedule, scheduleConfig);
      if (!nextRunAt) {
        return { status: 400, body: { error: "invalid_schedule" } };
      }
      const job = {
        id: crypto.randomUUID(),
        name,
        agent,
        directory,
        schedule,
        scheduleConfig: scheduleConfig || {},
        systemPrompt: systemPrompt || "",
        prompt,
        outputType: resolvedOutputType,
        baseBranch: resolvedOutputType === "code" ? resolvedBaseBranch : null,
        createdAt: new Date().toISOString(),
        lastSuccessAt: null,
        nextRunAt,
      };
      jobs.push(job);
      persist();
      return { status: 201, body: job };
    },
  },
  {
    method: "GET",
    pattern: /^\/jobs\/([^/]+)$/,
    handler: (_req, matches) => ({
      jobId: matches[1],
      job: jobs.find((job) => job.id === matches[1]) || null,
    }),
  },
  {
    method: "DELETE",
    pattern: /^\/jobs\/([^/]+)$/,
    handler: (_req, matches) => {
      const deleted = deleteJobData(matches[1]);
      if (!deleted) {
        return { status: 404, body: { error: "job_not_found" } };
      }
      return { status: 200, body: { ok: true } };
    },
  },
  {
    method: "PUT",
    pattern: /^\/jobs\/([^/]+)$/,
    handler: async (req, matches) => {
      const job = jobs.find((entry) => entry.id === matches[1]);
      if (!job) {
        return { status: 404, body: { error: "job_not_found" } };
      }
      const payload = await readJsonBody(req);
      if (!payload) {
        return { status: 400, body: { error: "missing_body" } };
      }
      const {
        name,
        agent,
        directory,
        schedule,
        prompt,
        systemPrompt,
        scheduleConfig,
        outputType,
        baseBranch,
      } = payload;
      const resolvedOutputType = outputType || "document";
      const resolvedBaseBranch = baseBranch || "main";
      if (!name || !agent || !directory || !schedule || !prompt) {
        return { status: 400, body: { error: "missing_fields" } };
      }
      if (!["document", "code"].includes(resolvedOutputType)) {
        return { status: 400, body: { error: "invalid_output_type" } };
      }
      const directoryCheck = isValidDirectoryPath(directory);
      if (!directoryCheck.ok) {
        if (directoryCheck.reason === "tilde_path") {
          return {
            status: 400,
            body: {
              error: "invalid_directory",
              message: "Use a fully qualified path instead of ~.",
            },
          };
        }
        return {
          status: 400,
          body: {
            error: "invalid_directory",
            message: "Directory does not exist or is not accessible.",
          },
        };
      }
      const nextRunAt = nextRunAtFor(schedule, scheduleConfig);
      if (!nextRunAt) {
        return { status: 400, body: { error: "invalid_schedule" } };
      }
      job.name = name;
      job.agent = agent;
      job.directory = directory;
      job.schedule = schedule;
      job.scheduleConfig = scheduleConfig || {};
      job.systemPrompt = systemPrompt || "";
      job.prompt = prompt;
      job.outputType = resolvedOutputType;
      job.baseBranch = resolvedOutputType === "code" ? resolvedBaseBranch : null;
      job.nextRunAt = nextRunAt;
      persist();
      return { status: 200, body: job };
    },
  },
  {
    method: "GET",
    pattern: /^\/jobs\/([^/]+)\/runs$/,
    handler: (_req, matches) => ({
      jobId: matches[1],
      runs: runs.filter((run) => run.jobId === matches[1]),
    }),
  },
  {
    method: "POST",
    pattern: /^\/jobs\/([^/]+)\/run$/,
    handler: (_req, matches) => {
      const job = jobs.find((entry) => entry.id === matches[1]);
      if (!job) {
        return { status: 404, body: { error: "job_not_found" } };
      }
      if (job.status === "running") {
        return { status: 409, body: { error: "job_already_running" } };
      }
      console.log(`[vizr] job ${job.id} manual run triggered`);
      const run = createRun(job);
      executeRun(job, run);
      return { status: 201, body: run };
    },
  },
  {
    method: "POST",
    pattern: /^\/jobs\/([^/]+)\/stop$/,
    handler: (_req, matches) => {
      const job = jobs.find((entry) => entry.id === matches[1]);
      if (!job) {
        return { status: 404, body: { error: "job_not_found" } };
      }
      if (job.status !== "running") {
        return { status: 409, body: { error: "job_not_running" } };
      }
      const active = activeRuns.get(job.id);
      if (!active) {
        return { status: 409, body: { error: "job_not_running" } };
      }
      job.status = "stopping";
      persist();
      console.log(`[vizr] job ${job.id} stop requested`);
      active.child.kill("SIGTERM");
      return { status: 202, body: { ok: true } };
    },
  },
  {
    method: "GET",
    pattern: /^\/runs\/([^/]+)$/,
    handler: (_req, matches) => ({
      runId: matches[1],
      run: runs.find((run) => run.id === matches[1]) || null,
    }),
  },
  {
    method: "GET",
    pattern: /^\/runs\/([^/]+)\/assets$/,
    handler: (_req, matches) => {
      const run = runs.find((entry) => entry.id === matches[1]);
      return { runId: matches[1], assets: run ? run.assets : [] };
    },
  },
  {
    method: "GET",
    pattern: /^\/jobs\/([^/]+)\/runs\/([^/]+)\/assets\/([^/]+)\/download$/,
    handler: (_req, matches) => {
      const asset = findAsset(matches[1], matches[2], matches[3]);
      if (!asset) {
        return { status: 404, body: { error: "asset_not_found" } };
      }
      return { status: 200, file: asset };
    },
  },
  {
    method: "GET",
    pattern: /^\/jobs\/([^/]+)\/runs\/([^/]+)\/assets\/([^/]+)$/,
    handler: (_req, matches) => {
      const asset = findAsset(matches[1], matches[2], matches[3]);
      if (!asset) {
        return { status: 404, body: { error: "asset_not_found" } };
      }
      return { status: 200, body: asset };
    },
  },
  {
    method: "GET",
    pattern: /^\/assets\/([^/]+)$/,
    handler: (_req, matches) => {
      for (const run of runs) {
        const asset = run.assets.find((item) => item.id === matches[1]);
        if (asset) {
          return { assetId: matches[1], asset };
        }
      }
      return { assetId: matches[1], asset: null };
    },
  },
];

const server = http.createServer(async (req, res) => {
  const { method, url } = req;
  const startedAt = Date.now();

  applyCors(req, res);
  if (method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  for (const route of routes) {
    if (route.method !== method) {
      continue;
    }

    const matches = url.match(route.pattern);
    if (!matches) {
      continue;
    }

    try {
      const result = await route.handler(req, matches);
      if (
        result &&
        typeof result === "object" &&
        typeof result.status === "number"
      ) {
        if (result.file) {
          res.writeHead(result.status, {
            "Content-Type": result.file.type || "application/octet-stream",
            "Content-Disposition": `attachment; filename="${result.file.filename}"`,
          });
          const stream = fs.createReadStream(result.file.path);
          stream.on("error", () => {
            respondJson(res, 500, { error: "asset_read_failed" });
          });
          stream.pipe(res);
          return;
        }
        respondJson(
          res,
          result.status,
          "body" in result ? result.body : null
        );
        console.log(
          `${method} ${url} ${result.status} ${Date.now() - startedAt}ms`
        );
        return;
      }
      respondJson(res, 200, result);
      console.log(`${method} ${url} 200 ${Date.now() - startedAt}ms`);
      return;
    } catch (error) {
      if (error.message === "payload_too_large") {
        respondJson(res, 413, { error: "payload_too_large" });
        console.log(`${method} ${url} 413 ${Date.now() - startedAt}ms`);
        return;
      }
      if (error.message === "invalid_json") {
        respondJson(res, 400, { error: "invalid_json" });
        console.log(`${method} ${url} 400 ${Date.now() - startedAt}ms`);
        return;
      }
      respondJson(res, 500, { error: "server_error" });
      console.log(`${method} ${url} 500 ${Date.now() - startedAt}ms`);
      return;
    }
  }

  respondJson(res, 404, { error: "not_found" });
  console.log(`${method} ${url} 404 ${Date.now() - startedAt}ms`);
});

server.listen(port, () => {
  console.log(`Vizr backend listening on http://localhost:${port}`);
});
