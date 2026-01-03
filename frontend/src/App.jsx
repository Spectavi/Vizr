import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./App.css";

function App() {
  const [isConnected, setIsConnected] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [jobs, setJobs] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isRunOpen, setIsRunOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isStopping, setIsStopping] = useState(false);
  const [runActionError, setRunActionError] = useState("");
  const [formError, setFormError] = useState("");
  const [editError, setEditError] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [runDetailsError, setRunDetailsError] = useState("");
  const [runs, setRuns] = useState([]);
  const [runDetails, setRunDetails] = useState(null);
  const [runAssets, setRunAssets] = useState([]);
  const [stdoutText, setStdoutText] = useState("");
  const [stderrText, setStderrText] = useState("");
  const [documentText, setDocumentText] = useState("");
  const [outputBranch, setOutputBranch] = useState("");
  const [isRunLoading, setIsRunLoading] = useState(false);
  const [openAiKeyInput, setOpenAiKeyInput] = useState("");
  const [openAiConnected, setOpenAiConnected] = useState(false);
  const [openAiError, setOpenAiError] = useState("");
  const [openAiSaving, setOpenAiSaving] = useState(false);
  const [jobToDelete, setJobToDelete] = useState(null);
  const [jobToEdit, setJobToEdit] = useState(null);
  const [jobToView, setJobToView] = useState(null);
  const stdoutRef = useRef(null);
  const stderrRef = useRef(null);

  const formatter = useMemo(() => {
    try {
      return new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      });
    } catch (error) {
      return null;
    }
  }, []);

  function formatTimestamp(value) {
    if (!value) {
      return "Pending";
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      return value;
    }
    if (formatter) {
      return formatter.format(parsed);
    }
    return parsed.toLocaleString();
  }

  function stripAnsi(value) {
    return String(value || "")
      .replace(
        // eslint-disable-next-line no-control-regex
        /\u001b\[[0-?]*[ -/]*[@-~]/g,
        ""
      )
      .replace(
        // eslint-disable-next-line no-control-regex
        /\u001b\][^\u0007]*\u0007/g,
        ""
      );
  }

  function extractBranch(value) {
    if (!value) {
      return "";
    }
    const matches = [
      ...String(value).matchAll(/<VIZR_BRANCH>([\s\S]*?)<\/VIZR_BRANCH>/gi),
    ];
    if (!matches.length) {
      return "";
    }
    for (let i = matches.length - 1; i >= 0; i -= 1) {
      const branch = (matches[i][1] || "").trim();
      const normalized = branch.toLowerCase();
      if (branch && normalized !== "..." && normalized !== "n/a") {
        return branch;
      }
    }
    return "";
  }
  const [jobName, setJobName] = useState("");
  const [agent, setAgent] = useState("Codex");
  const [schedule, setSchedule] = useState("Hourly");
  const [outputType, setOutputType] = useState("document");
  const [baseBranch, setBaseBranch] = useState("main");
  const [dailyHour, setDailyHour] = useState("09");
  const [weeklyDay, setWeeklyDay] = useState("Monday");
  const [directory, setDirectory] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [prompt, setPrompt] = useState("");

  const refresh = useCallback(async () => {
    try {
      const health = await fetch("http://localhost:42424/health");
      if (!health.ok) {
        throw new Error("health_failed");
      }
      setIsConnected(true);

      const jobsResponse = await fetch("http://localhost:42424/jobs");
      if (!jobsResponse.ok) {
        throw new Error("jobs_failed");
      }
      const data = await jobsResponse.json();
      setJobs(Array.isArray(data.jobs) ? data.jobs : []);
      setIsLoading(false);
    } catch (error) {
      setIsConnected(false);
      setJobs(null);
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let isActive = true;

    async function refreshIfActive() {
      if (!isActive) {
        return;
      }
      await refresh();
    }

    refreshIfActive();
    const interval = setInterval(refreshIfActive, 5000);

    return () => {
      isActive = false;
      clearInterval(interval);
    };
  }, [refresh]);

  function openModal() {
    setFormError("");
    setJobName("");
    setAgent("Codex");
    setSchedule("Hourly");
    setOutputType("document");
    setBaseBranch("main");
    setDailyHour("09");
    setWeeklyDay("Monday");
    setDirectory("");
    setSystemPrompt("");
    setPrompt("");
    setIsModalOpen(true);
  }

  function closeModal() {
    if (!isSaving) {
      setIsModalOpen(false);
    }
  }

  function openSettings() {
    setOpenAiError("");
    setIsSettingsOpen(true);
    fetch("http://localhost:42424/settings/openai")
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (data && typeof data.connected === "boolean") {
          setOpenAiConnected(data.connected);
        }
      })
      .catch(() => {});
  }

  function closeSettings() {
    setIsSettingsOpen(false);
  }

  async function saveOpenAiKey() {
    if (!openAiKeyInput.trim() || openAiSaving) {
      return;
    }
    setOpenAiError("");
    try {
      setOpenAiSaving(true);
      const response = await fetch("http://localhost:42424/settings/openai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: openAiKeyInput.trim() }),
      });
      if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        const message =
          errorBody?.message ||
          errorBody?.error ||
          "Failed to save API key.";
        throw new Error(message);
      }
      setOpenAiConnected(true);
    } catch (error) {
      setOpenAiError(error.message);
    } finally {
      setOpenAiSaving(false);
    }
  }

  async function openHistoryModal(job) {
    setHistoryError("");
    setRuns([]);
    setJobToView(job);
    setIsHistoryOpen(true);
    try {
      const response = await fetch(
        `http://localhost:42424/jobs/${job.id}/runs`
      );
      if (!response.ok) {
        throw new Error("Failed to load run history.");
      }
      const data = await response.json();
      const sortedRuns = [...(data.runs || [])].sort((a, b) => {
        const aTime = new Date(a.startedAt).getTime();
        const bTime = new Date(b.startedAt).getTime();
        return bTime - aTime;
      });
      setRuns(sortedRuns);
    } catch (error) {
      setHistoryError(error.message);
    }
  }

  function closeHistoryModal() {
    setIsHistoryOpen(false);
    setJobToView(null);
  }

  function openEditModal(job) {
    setEditError("");
    setJobToEdit(job);
    setJobName(job.name || "");
    setAgent(job.agent || "Codex");
    setSchedule(job.schedule || "Hourly");
    setOutputType(job.outputType || "document");
    setBaseBranch(job.baseBranch || "main");
    setDailyHour(
      job.scheduleConfig?.hour !== undefined
        ? String(job.scheduleConfig.hour).padStart(2, "0")
        : "09"
    );
    setWeeklyDay(job.scheduleConfig?.weekday || "Monday");
    setDirectory(job.directory || "");
    setSystemPrompt(job.systemPrompt || "");
    setPrompt(job.prompt || "");
    setIsEditOpen(true);
  }

  function closeEditModal() {
    if (!isUpdating) {
      setIsEditOpen(false);
      setJobToEdit(null);
    }
  }

  function openDeleteModal(job) {
    setDeleteError("");
    setJobToDelete(job);
    setIsDeleteOpen(true);
  }

  function closeDeleteModal() {
    if (!isDeleting) {
      setIsDeleteOpen(false);
      setJobToDelete(null);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSaving) {
      return;
    }
    setFormError("");

    if (!jobName.trim() || !directory.trim() || !prompt.trim()) {
      setFormError("Name, directory, and prompt are required.");
      return;
    }

    const scheduleConfig = {};
    if (schedule === "Daily") {
      scheduleConfig.hour = Number(dailyHour);
    }
    if (schedule === "Weekly") {
      scheduleConfig.weekday = weeklyDay;
    }

    try {
      setIsSaving(true);
      const response = await fetch("http://localhost:42424/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: jobName.trim(),
          agent,
          directory: directory.trim(),
          schedule,
          systemPrompt: systemPrompt.trim(),
          prompt: prompt.trim(),
          outputType,
          baseBranch: outputType === "code" ? baseBranch.trim() : null,
          scheduleConfig,
        }),
      });
      if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        const message =
          errorBody?.message ||
          errorBody?.error ||
          "Failed to save job.";
        throw new Error(message);
      }
      await refresh();
      setIsModalOpen(false);
    } catch (error) {
      setFormError(error.message);
    } finally {
      setIsSaving(false);
    }
  }

  async function handleRunNow(jobId) {
    if (!jobId) {
      return;
    }
    setRunActionError("");
    try {
      const response = await fetch(`http://localhost:42424/jobs/${jobId}/run`, {
        method: "POST",
      });
      if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        const message =
          errorBody?.message ||
          errorBody?.error ||
          "Failed to run job now.";
        throw new Error(message);
      }
      await refresh();
    } catch (error) {
      setRunActionError(error.message);
    }
  }

  async function handleStopRun(jobId) {
    if (!jobId || isStopping) {
      return;
    }
    setRunActionError("");
    try {
      setIsStopping(true);
      const response = await fetch(`http://localhost:42424/jobs/${jobId}/stop`, {
        method: "POST",
      });
      if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        const message =
          errorBody?.message ||
          errorBody?.error ||
          "Failed to stop job.";
        throw new Error(message);
      }
      await refresh();
    } catch (error) {
      setRunActionError(error.message);
    } finally {
      setIsStopping(false);
    }
  }

  async function openRunDetails(runId) {
    if (!jobToView) {
      return;
    }
    setIsHistoryOpen(false);
    setRunDetailsError("");
    setRunDetails(null);
    setRunAssets([]);
    setStdoutText("");
    setStderrText("");
    setDocumentText("");
    setOutputBranch("");
    setIsRunLoading(true);
    setIsRunOpen(true);
    try {
      const [runResponse, assetsResponse] = await Promise.all([
        fetch(`http://localhost:42424/runs/${runId}`),
        fetch(`http://localhost:42424/runs/${runId}/assets`),
      ]);
      if (!runResponse.ok) {
        throw new Error("Failed to load run details.");
      }
      const runData = await runResponse.json();
      const assetsData = assetsResponse.ok
        ? await assetsResponse.json()
        : { assets: [] };
      const assets = assetsData.assets || [];
      const stdoutAsset = assets.find((asset) => asset.filename === "stdout.txt");
      const stderrAsset = assets.find((asset) => asset.filename === "stderr.txt");
      const documentAsset = assets.find(
        (asset) => asset.filename === "document.md"
      );
      const agentOutputAsset = assets.find(
        (asset) => asset.filename === "agent_output.txt"
      );
      const otherAssets = assets.filter(
        (asset) =>
          asset.filename !== "stdout.txt" &&
          asset.filename !== "stderr.txt" &&
          asset.filename !== "document.md" &&
          asset.filename !== "agent_output.txt"
      );

      setRunDetails(runData.run || null);
      setRunAssets(otherAssets);

      let branchFound = "";

      if (stdoutAsset) {
        const stdoutResponse = await fetch(
          `http://localhost:42424/jobs/${jobToView.id}/runs/${runId}/assets/${stdoutAsset.id}/download`
        );
        if (stdoutResponse.ok) {
          const stdoutContent = stripAnsi(await stdoutResponse.text());
          setStdoutText(stdoutContent);
          const branch = extractBranch(stdoutContent);
          if (branch) {
            branchFound = branch;
            setOutputBranch(branch);
          }
        }
      }

      if (stderrAsset) {
        const stderrResponse = await fetch(
          `http://localhost:42424/jobs/${jobToView.id}/runs/${runId}/assets/${stderrAsset.id}/download`
        );
        if (stderrResponse.ok) {
          const stderrContent = stripAnsi(await stderrResponse.text());
          setStderrText(stderrContent);
          if (!branchFound) {
            const branch = extractBranch(stderrContent);
            if (branch) {
              branchFound = branch;
              setOutputBranch(branch);
            }
          }
        }
      }

      if (documentAsset) {
        const documentResponse = await fetch(
          `http://localhost:42424/jobs/${jobToView.id}/runs/${runId}/assets/${documentAsset.id}/download`
        );
        if (documentResponse.ok) {
          const documentContent = await documentResponse.text();
          setDocumentText(documentContent);
          if (!branchFound) {
            const branch = extractBranch(documentContent);
            if (branch) {
              branchFound = branch;
              setOutputBranch(branch);
            }
          }
        }
      }

      if (agentOutputAsset) {
        const agentResponse = await fetch(
          `http://localhost:42424/jobs/${jobToView.id}/runs/${runId}/assets/${agentOutputAsset.id}/download`
        );
        if (agentResponse.ok) {
          const agentContent = await agentResponse.text();
          if (!branchFound) {
            const branch = extractBranch(agentContent);
            if (branch) {
              branchFound = branch;
              setOutputBranch(branch);
            }
          }
        }
      }
    } catch (error) {
      setRunDetailsError(error.message);
    } finally {
      setIsRunLoading(false);
    }
  }

  function closeRunDetails() {
    setIsRunOpen(false);
    setRunDetails(null);
    setRunAssets([]);
    setStdoutText("");
    setStderrText("");
    setDocumentText("");
    setOutputBranch("");
    setIsRunLoading(false);
  }

  function openAsset(asset) {
    if (!jobToView || !runDetails) {
      return;
    }
    const url = `http://localhost:42424/jobs/${jobToView.id}/runs/${runDetails.id}/assets/${asset.id}/download`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function copyRunCommand() {
    const commandText =
      runDetails?.userCommand || runDetails?.commandLine || runDetails?.command;
    if (!commandText) {
      return;
    }
    navigator.clipboard.writeText(commandText).catch(() => {});
  }

  useEffect(() => {
    if (stderrRef.current) {
      stderrRef.current.scrollTop = stderrRef.current.scrollHeight;
    }
  }, [stderrText]);

  useEffect(() => {
    if (stdoutRef.current) {
      stdoutRef.current.scrollTop = stdoutRef.current.scrollHeight;
    }
  }, [stdoutText]);
  async function handleUpdateJob(event) {
    event.preventDefault();
    if (!jobToEdit || isUpdating) {
      return;
    }
    setEditError("");

    if (!jobName.trim() || !directory.trim() || !prompt.trim()) {
      setEditError("Name, directory, and prompt are required.");
      return;
    }

    const scheduleConfig = {};
    if (schedule === "Daily") {
      scheduleConfig.hour = Number(dailyHour);
    }
    if (schedule === "Weekly") {
      scheduleConfig.weekday = weeklyDay;
    }

    try {
      setIsUpdating(true);
      const response = await fetch(
        `http://localhost:42424/jobs/${jobToEdit.id}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: jobName.trim(),
            agent,
            directory: directory.trim(),
            schedule,
            systemPrompt: systemPrompt.trim(),
            prompt: prompt.trim(),
            outputType,
            baseBranch: outputType === "code" ? baseBranch.trim() : null,
            scheduleConfig,
          }),
        }
      );
      if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        const message =
          errorBody?.message ||
          errorBody?.error ||
          "Failed to update job.";
        throw new Error(message);
      }
      await refresh();
      setIsEditOpen(false);
      setJobToEdit(null);
    } catch (error) {
      setEditError(error.message);
    } finally {
      setIsUpdating(false);
    }
  }

  async function handleDeleteJob() {
    if (!jobToDelete || isDeleting) {
      return;
    }
    setDeleteError("");
    try {
      setIsDeleting(true);
      const response = await fetch(
        `http://localhost:42424/jobs/${jobToDelete.id}`,
        { method: "DELETE" }
      );
      if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        const message =
          errorBody?.message ||
          errorBody?.error ||
          "Failed to delete job.";
        throw new Error(message);
      }
      await refresh();
      setIsDeleteOpen(false);
      setJobToDelete(null);
    } catch (error) {
      setDeleteError(error.message);
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <div className="app">
      <header className="top-bar">
        <div className="brand">
          <span className="brand-title">Vizr</span>
          <span className="brand-subtitle">Scheduled agent tasks</span>
        </div>
        <div className="status-stack">
          <div
            className={`status ${
              isLoading
                ? "status--loading"
                : isConnected
                ? "status--up"
                : "status--down"
            }`}
          >
            <span
              className={`status-icon ${
                isLoading
                  ? "status-icon--loading"
                  : isConnected
                  ? "status-icon--up"
                  : "status-icon--down"
              }`}
              aria-hidden="true"
            >
              {isLoading ? "…" : isConnected ? "" : "x"}
            </span>
            <span className="status-text">
              {isLoading
                ? "checking service"
                : isConnected
                ? "connected"
                : "service not running"}
            </span>
          </div>
          <button className="secondary-button" type="button" onClick={openSettings}>
            Settings
          </button>
          {jobs && jobs.length > 0 ? (
            <button className="secondary-button" type="button" onClick={openModal}>
              + Create Job
            </button>
          ) : null}
        </div>
      </header>
      <main
        className={`content ${
          jobs && jobs.length > 0 ? "content--top" : "content--center"
        }`}
      >
        {jobs && jobs.length === 0 ? (
          <button className="primary-button" type="button" onClick={openModal}>
            + Create Job
          </button>
        ) : jobs && jobs.length > 0 ? (
          <section className="jobs-list">
            <div className="jobs-header">
              <div>
                <h1>Jobs</h1>
                <p>{jobs.length} scheduled tasks</p>
              </div>
            </div>
            {runActionError ? (
              <div className="form-error">{runActionError}</div>
            ) : null}
            <div className="jobs-grid">
              {jobs.map((job) => (
                <article
                  className="job-card"
                  key={job.id}
                  onClick={() => openHistoryModal(job)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      openHistoryModal(job);
                    }
                  }}
                >
                  <div className="job-card-header">
                    <h2>{job.name}</h2>
                    <span className="job-chip">{job.schedule}</span>
                  </div>
                  <p className="job-path">{job.directory}</p>
                  <div className="job-meta">
                    <span>
                      Last success:{" "}
                      {job.lastSuccessAt
                        ? formatTimestamp(job.lastSuccessAt)
                        : "Not yet run"}
                    </span>
                    <span>Next run: {formatTimestamp(job.nextRunAt)}</span>
                  </div>
                  <div className="job-actions">
                    <button
                      className="icon-button icon-button--ghost"
                      type="button"
                      aria-label={`Delete ${job.name}`}
                      data-tooltip="Delete Job"
                      onClick={(event) => {
                        event.stopPropagation();
                        openDeleteModal(job);
                      }}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                        className="icon-svg"
                      >
                        <path
                          d="M9 3h6l1 2h4v2H4V5h4l1-2zm-1 6h2v9H8V9zm4 0h2v9h-2V9zM6.5 9h2v9h-2V9zM15.5 9h2v9h-2V9z"
                          fill="currentColor"
                        />
                      </svg>
                    </button>
                    <button
                      className="icon-button icon-button--ghost"
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        openEditModal(job);
                      }}
                      aria-label={`Edit ${job.name}`}
                      data-tooltip="Edit Job"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                        className="icon-svg"
                      >
                        <path
                          d="M3 17.25V21h3.75L17.8 9.95l-3.75-3.75L3 17.25zm18-11.5a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75L21 5.75z"
                          fill="currentColor"
                        />
                      </svg>
                    </button>
                    <button
                      className={`icon-button ${
                        job.status === "running" || job.status === "stopping"
                          ? "icon-button--stop"
                          : ""
                      }`}
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        if (job.status === "running" || job.status === "stopping") {
                          handleStopRun(job.id);
                        } else {
                          handleRunNow(job.id);
                        }
                      }}
                      aria-label={
                        job.status === "running" || job.status === "stopping"
                          ? `Stop ${job.name}`
                          : `Force run ${job.name}`
                      }
                      data-tooltip={
                        job.status === "running" || job.status === "stopping"
                          ? "Stop Run"
                          : "Force Run"
                      }
                      disabled={job.status === "stopping"}
                    >
                      {job.status === "running" || job.status === "stopping"
                        ? "■"
                        : "▶"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        ) : (
          <div className="empty-state">
            <h1>Focus on outcomes, not reruns.</h1>
            <p>
              Start the backend service to see jobs and historical output assets
              here.
            </p>
          </div>
        )}
      </main>
      {isModalOpen ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal" onSubmit={handleSubmit}>
            <div className="modal-header">
              <div>
                <h2>Create job</h2>
                <p>Set up a scheduled agent run.</p>
              </div>
              <button
                className="ghost-button"
                type="button"
                onClick={closeModal}
                aria-label="Close modal"
              >
                ×
              </button>
            </div>

            <div className="form-grid">
              <label className="form-field">
                <span>Name</span>
                <input
                  type="text"
                  value={jobName}
                  onChange={(event) => setJobName(event.target.value)}
                  placeholder="Daily research digest"
                />
              </label>

              <label className="form-field">
                <span>Agent</span>
                <select
                  value={agent}
                  onChange={(event) => setAgent(event.target.value)}
                >
                  <option value="Codex">Codex</option>
                  <option value="Claude">Claude</option>
                  <option value="Vizr Agent">Vizr Agent</option>
                </select>
              </label>

              <label className="form-field">
                <span>Recurrence</span>
                <select
                  value={schedule}
                  onChange={(event) => setSchedule(event.target.value)}
                >
                  <option value="Hourly">Hourly</option>
                  <option value="Daily">Daily</option>
                  <option value="Weekly">Weekly</option>
                </select>
              </label>

              <label className="form-field">
                <span>Output</span>
                <select
                  value={outputType}
                  onChange={(event) => setOutputType(event.target.value)}
                >
                  <option value="document">Document</option>
                  <option value="code">Code (PR)</option>
                </select>
              </label>

              {outputType === "code" ? (
                <label className="form-field">
                  <span>Base branch</span>
                  <input
                    type="text"
                    value={baseBranch}
                    onChange={(event) => setBaseBranch(event.target.value)}
                    placeholder="main"
                  />
                </label>
              ) : null}

              {schedule === "Daily" ? (
                <label className="form-field">
                  <span>Run hour</span>
                  <select
                    value={dailyHour}
                    onChange={(event) => setDailyHour(event.target.value)}
                  >
                    {Array.from({ length: 24 }, (_, hour) => {
                      const label = `${String(hour).padStart(2, "0")}:00`;
                      return (
                        <option key={label} value={String(hour).padStart(2, "0")}>
                          {label}
                        </option>
                      );
                    })}
                  </select>
                </label>
              ) : null}

              {schedule === "Weekly" ? (
                <label className="form-field">
                  <span>Run day</span>
                  <select
                    value={weeklyDay}
                    onChange={(event) => setWeeklyDay(event.target.value)}
                  >
                    {[
                      "Monday",
                      "Tuesday",
                      "Wednesday",
                      "Thursday",
                      "Friday",
                      "Saturday",
                      "Sunday",
                    ].map((day) => (
                      <option key={day} value={day}>
                        {day}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              <label className="form-field form-field--wide">
                <span>Directory</span>
                <input
                  type="text"
                  value={directory}
                  onChange={(event) => setDirectory(event.target.value)}
                  placeholder="/home/aem/agents/vizr"
                />
                <span className="field-hint">
                  Paste an initialized Claude/Codex directory path (no uploads).
                </span>
              </label>

              <label className="form-field form-field--wide">
                <span>System prompt</span>
                <textarea
                  rows={3}
                  value={systemPrompt}
                  onChange={(event) => setSystemPrompt(event.target.value)}
                  placeholder="Define how the agent should behave."
                />
              </label>

              <label className="form-field form-field--wide">
                <span>Prompt</span>
                <textarea
                  rows={4}
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  placeholder="Describe the task to run on schedule."
                />
              </label>
            </div>

            {formError ? <div className="form-error">{formError}</div> : null}

            <div className="modal-actions">
              <button
                className="secondary-button"
                type="button"
                onClick={closeModal}
                disabled={isSaving}
              >
                Cancel
              </button>
              <button className="primary-button" type="submit" disabled={isSaving}>
                {isSaving ? "Saving..." : "Save"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
      {isHistoryOpen && jobToView ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal modal--history">
            <div className="modal-header">
              <div>
                <h2>Job History</h2>
                <p>{jobToView.name}</p>
              </div>
              <button
                className="ghost-button"
                type="button"
                onClick={closeHistoryModal}
                aria-label="Close modal"
              >
                ×
              </button>
            </div>
            {historyError ? (
              <div className="form-error">{historyError}</div>
            ) : null}
            <div className="history-list">
              {runs.length === 0 ? (
                <div className="history-empty">No runs yet.</div>
              ) : (
                runs.map((run) => (
                  <button
                    className="history-row"
                    key={run.id}
                    type="button"
                    onClick={() => openRunDetails(run.id)}
                  >
                    <div
                      className={`history-status ${
                        run.status === "success"
                          ? "history-status--success"
                          : run.status === "running" || run.status === "stopping"
                          ? "history-status--pending"
                          : "history-status--failed"
                      }`}
                    >
                      {run.status === "success"
                        ? "✓"
                        : run.status === "running" || run.status === "stopping"
                        ? "…"
                        : "✕"}
                    </div>
                    <div className="history-details">
                      <div className="history-time">
                        {formatTimestamp(run.startedAt)}
                      </div>
                      <div className="history-meta">
                        {run.status === "success"
                          ? "Success"
                          : run.status === "running" || run.status === "stopping"
                          ? "Running"
                          : `Failed${run.exitCode !== null ? ` (exit ${run.exitCode})` : ""}`}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
            <div className="modal-actions">
              <button className="secondary-button" type="button" onClick={closeHistoryModal}>
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {isRunOpen && jobToView ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal modal--history">
            <div className="modal-header modal-header--split">
              <button
                className="ghost-button ghost-button--back"
                type="button"
                onClick={() => {
                  setIsRunOpen(false);
                  setIsHistoryOpen(true);
                }}
              >
                ← Back to history
              </button>
              <button
                className="ghost-button"
                type="button"
                onClick={closeRunDetails}
                aria-label="Close modal"
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              <div className="run-title">
                <h2>Run Details</h2>
                <p>{jobToView.name}</p>
              </div>
              {runDetailsError ? (
                <div className="form-error">{runDetailsError}</div>
              ) : null}
              {isRunLoading ? (
                <div className="history-empty">
                  <span className="spinner" aria-hidden="true" /> Loading run
                  data...
                </div>
              ) : null}
              {runDetails ? (
                <div className="run-meta">
                  <div>
                    <span>Run ID</span>
                    <strong>{runDetails.id}</strong>
                  </div>
                  <div>
                    <span>Status</span>
                    <strong>{runDetails.status}</strong>
                  </div>
                  <div>
                    <span>Started</span>
                    <strong>{formatTimestamp(runDetails.startedAt)}</strong>
                  </div>
                  <div>
                    <span>Ended</span>
                    <strong>
                      {runDetails.endedAt
                        ? formatTimestamp(runDetails.endedAt)
                        : "In progress"}
                    </strong>
                  </div>
                  <div>
                    <span>Exit code</span>
                    <strong>
                      {runDetails.exitCode !== null ? runDetails.exitCode : "N/A"}
                    </strong>
                  </div>
                  <div>
                    <span>Output type</span>
                    <strong>{runDetails.outputType || "document"}</strong>
                  </div>
                  {runDetails.outputType === "code" ? (
                    <div>
                      <span>Base branch</span>
                      <strong>{runDetails.baseBranch || "main"}</strong>
                    </div>
                  ) : null}
                  {runDetails.outputType === "code" ? (
                    <div>
                      <span>Output branch</span>
                      <strong>
                        {runDetails.branchName || outputBranch || "N/A"}
                      </strong>
                    </div>
                  ) : null}
                  {runDetails.outputType === "code" ? (
                    <div className="run-command">
                      <span>Pull request</span>
                      {runDetails.prUrl ? (
                        <div className="run-command-row">
                          <a
                            href={runDetails.prUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {runDetails.prUrl}
                          </a>
                        </div>
                      ) : (
                        <strong>N/A</strong>
                      )}
                    </div>
                  ) : null}
                  {runDetails.outputType === "code" && !runDetails.prUrl ? (
                    <div className="run-command">
                      <span>Branch</span>
                      {runDetails.branchName ? (
                        <strong>{runDetails.branchName}</strong>
                      ) : (
                        <strong>No branch provided.</strong>
                      )}
                    </div>
                  ) : null}
                  <div className="run-command">
                    <span>Command</span>
                    <div className="run-command-row">
                      <code className="run-command-code">
                        {runDetails.userCommand ||
                          runDetails.commandLine ||
                          runDetails.command ||
                          "Unknown"}
                      </code>
                      <button
                        className="secondary-button"
                        type="button"
                        onClick={copyRunCommand}
                      >
                        Copy
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="history-empty">Loading run metadata...</div>
              )}
              {runDetails?.outputType === "document" ? (
                <div className="run-output">
                  <div className="run-output-section">
                    <div className="run-output-title">Document</div>
                    <div className="run-output-scroll" ref={stdoutRef}>
                      {documentText || "No document output."}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="run-output">
                  <div className="run-output-section">
                    <div className="run-output-title">Stderr</div>
                    <div className="run-output-scroll" ref={stderrRef}>
                      {stderrText || "No stderr output."}
                    </div>
                  </div>
                  <div className="run-output-section">
                    <div className="run-output-title">Stdout</div>
                    <div className="run-output-scroll" ref={stdoutRef}>
                      {stdoutText || "No stdout output."}
                    </div>
                  </div>
                </div>
              )}
              <div className="history-list">
                {runAssets.length === 0 ? (
                  <div className="history-empty">No additional assets.</div>
                ) : (
                  runAssets.map((asset) => (
                    <button
                      key={asset.id}
                      className="asset-row"
                      type="button"
                      onClick={() => openAsset(asset)}
                    >
                      <span>{asset.filename}</span>
                      <span className="asset-meta">{asset.type}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
            <div className="modal-actions">
              <button className="secondary-button" type="button" onClick={closeRunDetails}>
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {isEditOpen && jobToEdit ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal" onSubmit={handleUpdateJob}>
            <div className="modal-header">
              <div>
                <h2>Edit job</h2>
                <p>Update job details and scheduling.</p>
              </div>
              <button
                className="ghost-button"
                type="button"
                onClick={closeEditModal}
                aria-label="Close modal"
              >
                ×
              </button>
            </div>

            <div className="form-grid">
              <label className="form-field">
                <span>Name</span>
                <input
                  type="text"
                  value={jobName}
                  onChange={(event) => setJobName(event.target.value)}
                  placeholder="Daily research digest"
                />
              </label>

              <label className="form-field">
                <span>Agent</span>
                <select
                  value={agent}
                  onChange={(event) => setAgent(event.target.value)}
                >
                  <option value="Codex">Codex</option>
                  <option value="Claude">Claude</option>
                  <option value="Vizr Agent">Vizr Agent</option>
                </select>
              </label>

              <label className="form-field">
                <span>Recurrence</span>
                <select
                  value={schedule}
                  onChange={(event) => setSchedule(event.target.value)}
                >
                  <option value="Hourly">Hourly</option>
                  <option value="Daily">Daily</option>
                  <option value="Weekly">Weekly</option>
                </select>
              </label>

              <label className="form-field">
                <span>Output</span>
                <select
                  value={outputType}
                  onChange={(event) => setOutputType(event.target.value)}
                >
                  <option value="document">Document</option>
                  <option value="code">Code (PR)</option>
                </select>
              </label>

              {outputType === "code" ? (
                <label className="form-field">
                  <span>Base branch</span>
                  <input
                    type="text"
                    value={baseBranch}
                    onChange={(event) => setBaseBranch(event.target.value)}
                    placeholder="main"
                  />
                </label>
              ) : null}

              {schedule === "Daily" ? (
                <label className="form-field">
                  <span>Run hour</span>
                  <select
                    value={dailyHour}
                    onChange={(event) => setDailyHour(event.target.value)}
                  >
                    {Array.from({ length: 24 }, (_, hour) => {
                      const label = `${String(hour).padStart(2, "0")}:00`;
                      return (
                        <option key={label} value={String(hour).padStart(2, "0")}>
                          {label}
                        </option>
                      );
                    })}
                  </select>
                </label>
              ) : null}

              {schedule === "Weekly" ? (
                <label className="form-field">
                  <span>Run day</span>
                  <select
                    value={weeklyDay}
                    onChange={(event) => setWeeklyDay(event.target.value)}
                  >
                    {[
                      "Monday",
                      "Tuesday",
                      "Wednesday",
                      "Thursday",
                      "Friday",
                      "Saturday",
                      "Sunday",
                    ].map((day) => (
                      <option key={day} value={day}>
                        {day}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              <label className="form-field form-field--wide">
                <span>Directory</span>
                <input
                  type="text"
                  value={directory}
                  onChange={(event) => setDirectory(event.target.value)}
                  placeholder="/home/aem/agents/vizr"
                />
                <span className="field-hint">
                  Paste an initialized Claude/Codex directory path (no uploads).
                </span>
              </label>

              <label className="form-field form-field--wide">
                <span>System prompt</span>
                <textarea
                  rows={3}
                  value={systemPrompt}
                  onChange={(event) => setSystemPrompt(event.target.value)}
                  placeholder="Define how the agent should behave."
                />
              </label>

              <label className="form-field form-field--wide">
                <span>Prompt</span>
                <textarea
                  rows={4}
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  placeholder="Describe the task to run on schedule."
                />
              </label>
            </div>

            {editError ? <div className="form-error">{editError}</div> : null}

            <div className="modal-actions">
              <button
                className="secondary-button"
                type="button"
                onClick={closeEditModal}
                disabled={isUpdating}
              >
                Cancel
              </button>
              <button className="primary-button" type="submit" disabled={isUpdating}>
                {isUpdating ? "Saving..." : "Save"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
      {isSettingsOpen ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal">
            <div className="modal-header">
              <div>
                <h2>Settings</h2>
                <p>Configure OpenAI access for Vizr Agent.</p>
              </div>
              <button
                className="ghost-button"
                type="button"
                onClick={closeSettings}
                aria-label="Close modal"
              >
                ×
              </button>
            </div>
            <div
              className={`status ${
                openAiConnected ? "status--up" : "status--down"
              }`}
            >
              <span
                className={`status-icon ${
                  openAiConnected ? "status-icon--up" : "status-icon--down"
                }`}
                aria-hidden="true"
              />
              <span className="status-text">
                {openAiConnected ? "Connected to OpenAI" : "Not connected"}
              </span>
            </div>
            <div className="form-grid">
              <label className="form-field form-field--wide">
                <span>OpenAI API key</span>
                <input
                  type="password"
                  value={openAiKeyInput}
                  onChange={(event) => setOpenAiKeyInput(event.target.value)}
                  placeholder="sk-..."
                />
                <span className="field-hint">
                  Saved to the backend settings file (not synced elsewhere).
                </span>
              </label>
            </div>
            {openAiError ? <div className="form-error">{openAiError}</div> : null}
            <div className="modal-actions">
              <button
                className="secondary-button"
                type="button"
                onClick={closeSettings}
              >
                Close
              </button>
              <button
                className="primary-button"
                type="button"
                onClick={saveOpenAiKey}
                disabled={openAiSaving}
              >
                {openAiSaving ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {isDeleteOpen && jobToDelete ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal">
            <div className="modal-header">
              <div>
                <h2>Delete job?</h2>
                <p>
                  This removes {jobToDelete.name} and all associated runs and
                  assets.
                </p>
              </div>
              <button
                className="ghost-button"
                type="button"
                onClick={closeDeleteModal}
                aria-label="Close dialog"
              >
                ×
              </button>
            </div>
            {deleteError ? <div className="form-error">{deleteError}</div> : null}
            <div className="modal-actions">
              <button
                className="secondary-button"
                type="button"
                onClick={closeDeleteModal}
                disabled={isDeleting}
              >
                Cancel
              </button>
              <button
                className="primary-button primary-button--danger"
                type="button"
                onClick={handleDeleteJob}
                disabled={isDeleting}
              >
                {isDeleting ? "Deleting..." : "Delete"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default App;
