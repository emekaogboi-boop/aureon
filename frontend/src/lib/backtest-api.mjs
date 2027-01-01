import { ApiError, accounts, body, db, handle, json, sameOrigin, sb, session } from "./secure-api.mjs";
import { exportFiles, summaryRow, toCsv, validateBacktestParameters } from "./backtesting.mjs";
// Server-route-only handlers for the backtest queue. Never import this module from a client component.
// The browser never talks to the research worker: these routes only read and write queue rows in
// Supabase with the signed-in user's own token, and the worker polls the same queue from the VPS.
const jobFields = "id,owner_id,status,parameters,progress_completed,progress_total,timeout_seconds,error_code,error_message,created_at_utc,started_at_utc,cancel_requested_at_utc,finished_at_utc";
const resultFields = "job_id,owner_id,summary,equity_curve,monthly,yearly,trade_count,created_at_utc";
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const tradePageSize = 50;
const exportPageSize = 1000;
const maxTrades = 1500;

async function researcher(req) {
  // Fails closed anywhere the staging flag is absent, before any backend call.
  if (process.env.AUREON_BACKTESTING_ENABLED !== "true") throw new ApiError(503, "Backtesting is not enabled in this environment");
  const ctx = await session(req);
  if (!(await accounts(ctx)).length) throw new ApiError(403, "Backtesting is limited to users with an assigned account");
  return ctx;
}
function rpc(ctx, name, args = {}) {
  return sb("/rest/v1/rpc/" + name, ctx.token, { method: "POST", body: JSON.stringify(args) });
}
// A second boundary even if row-level security is configured incorrectly.
function owned(ctx, rows) {
  if (rows.some(row => row.owner_id !== ctx.user.id)) throw new ApiError(503, "Invalid backtest response");
  return rows.map(({ owner_id: _owner, ...row }) => row);
}
function jobID(value) {
  if (typeof value !== "string" || !uuidPattern.test(value)) throw new ApiError(400, "Invalid backtest id");
  return value;
}
const param = (req, name) => new URL(req.url).searchParams.get(name);
async function ownJob(ctx, id) {
  const rows = owned(ctx, await db(ctx.token, "aureon_backtest_jobs",
    { select: jobFields, id: "eq." + id, owner_id: "eq." + ctx.user.id }));
  if (rows.length !== 1 || rows[0].id !== id) throw new ApiError(404, "Backtest not found");
  return rows[0];
}
async function resultRow(ctx, id) {
  const rows = owned(ctx, await db(ctx.token, "aureon_backtest_results",
    { select: resultFields, job_id: "eq." + id, owner_id: "eq." + ctx.user.id }));
  if (rows.length !== 1 || rows[0].job_id !== id) throw new ApiError(503, "Backtest result is unavailable");
  return rows[0];
}
async function completedResult(ctx, id) {
  if ((await ownJob(ctx, id)).status !== "COMPLETED") throw new ApiError(409, "Backtest results are not available");
  return resultRow(ctx, id);
}
async function trades(ctx, id, limit, offset) {
  const rows = owned(ctx, await db(ctx.token, "aureon_backtest_trades", { select: "job_id,seq,owner_id,trade",
    job_id: "eq." + id, owner_id: "eq." + ctx.user.id, order: "seq.asc", limit: String(limit), offset: String(offset) }));
  if (rows.length > limit || rows.some((row, i) => row.job_id !== id || row.seq !== offset + i || !row.trade || typeof row.trade !== "object" || Array.isArray(row.trade) || Object.hasOwn(row.trade, "seq"))) throw new ApiError(503, "Invalid backtest response");
  return rows.map(row => ({ seq: row.seq, ...row.trade }));
}
function overviewView(data) {
  const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
  const date = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
  return {
    limits: { max_active: count(data?.limits?.max_active), max_submissions_per_hour: count(data?.limits?.max_submissions_per_hour),
      max_saved: count(data?.limits?.max_saved), timeout_seconds: count(data?.limits?.timeout_seconds) },
    usage: { active: count(data?.usage?.active), submissions_last_hour: count(data?.usage?.submissions_last_hour), saved: count(data?.usage?.saved) },
    worker: { online: data?.worker?.online === true, coverage_start: date(data?.worker?.coverage_start), coverage_end: date(data?.worker?.coverage_end), ...(date(data?.worker?.gold_coverage_start)&&date(data?.worker?.gold_coverage_end)?{gold_coverage_start:date(data.worker.gold_coverage_start),gold_coverage_end:date(data.worker.gold_coverage_end)}:{}), ...(date(data?.worker?.gc_coverage_start)&&date(data?.worker?.gc_coverage_end)?{gc_coverage_start:date(data.worker.gc_coverage_start),gc_coverage_end:date(data.worker.gc_coverage_end)}:{}), ...(typeof data?.worker?.engine === "string" ? {engine:data.worker.engine} : {}) },
  };
}

export function backtestsGET(req) {
  return handle(async () => {
    const ctx = await researcher(req);
    const id = param(req, "id");
    if (id !== null) {
      const job = await ownJob(ctx, jobID(id));
      return json({ job, result: job.status === "COMPLETED" ? await resultRow(ctx, job.id) : null });
    }
    // The overview call also ends runs that outlived their deadline, so it goes first.
    const overview = overviewView(await rpc(ctx, "aureon_backtest_overview"));
    const jobs = owned(ctx, await db(ctx.token, "aureon_backtest_jobs",
      { select: jobFields, owner_id: "eq." + ctx.user.id, order: "created_at_utc.desc", limit: "30" }));
    return json({ jobs, overview });
  });
}
export function backtestsPOST(req) {
  return handle(async () => {
    sameOrigin(req);
    const ctx = await researcher(req);
    const checked = validateBacktestParameters(await body(req, 2048));
    if (!checked.ok) throw new ApiError(400, checked.error);
    const outcome = await rpc(ctx, "aureon_backtest_submit", { p_parameters: checked.value });
    switch (outcome?.status) {
      case "ACCEPTED":
        if (!uuidPattern.test(outcome.job?.id ?? "")) throw new ApiError(503, "Backtest was not queued");
        return json({ job: outcome.job }, 201);
      case "INVALID":
        throw new ApiError(400, typeof outcome.reason === "string" ? outcome.reason.slice(0, 200) : "Invalid backtest parameters");
      case "RATE_LIMITED": {
        const seconds = Number.isSafeInteger(outcome.retry_after_seconds) ? Math.min(3600, Math.max(1, outcome.retry_after_seconds)) : 3600;
        return json({ error: "Hourly backtest limit reached. Try again in about " + Math.ceil(seconds / 60) + " minutes." }, 429, { "Retry-After": String(seconds) });
      }
      case "TOO_MANY_ACTIVE": throw new ApiError(409, "You already have the maximum number of backtests in progress");
      case "STORAGE_FULL": throw new ApiError(409, "Saved backtest limit reached. Delete an old run first.");
      case "QUEUE_FULL": return json({ error: "The research queue is full. Try again shortly." }, 503, { "Retry-After": "60" });
      default: throw new ApiError(503, "Backtest was not queued");
    }
  });
}
export function backtestsDELETE(req) {
  return handle(async () => {
    sameOrigin(req);
    const ctx = await researcher(req);
    const outcome = await rpc(ctx, "aureon_backtest_delete", { p_job_id: jobID(param(req, "id")) });
    if (outcome?.status === "NOT_FOUND") throw new ApiError(404, "Backtest not found");
    if (outcome?.status === "STILL_ACTIVE") throw new ApiError(409, "Cancel the backtest before deleting it");
    if (outcome?.status !== "OK") throw new ApiError(503, "Backtest was not deleted");
    return json({ ok: true });
  });
}
export function backtestCancelPOST(req) {
  return handle(async () => {
    sameOrigin(req);
    const ctx = await researcher(req);
    const id = jobID((await body(req, 256)).id);
    const outcome = await rpc(ctx, "aureon_backtest_cancel", { p_job_id: id });
    if (outcome?.status === "NOT_FOUND") throw new ApiError(404, "Backtest not found");
    if (outcome?.status === "NOT_CANCELLABLE") throw new ApiError(409, "This backtest has already finished");
    if (outcome?.status !== "OK" || outcome.job?.id !== id) throw new ApiError(503, "Cancellation was not confirmed");
    return json({ job: outcome.job });
  });
}
export function backtestTradesGET(req) {
  return handle(async () => {
    const ctx = await researcher(req);
    const id = jobID(param(req, "id"));
    const page = Number(param(req, "page") ?? "0");
    if (!Number.isInteger(page) || page < 0 || page >= maxTrades / tradePageSize) throw new ApiError(400, "Invalid page");
    const result = await completedResult(ctx, id);
    const offset = page * tradePageSize;
    const rows = await trades(ctx, id, tradePageSize, offset);
    if (rows.length !== Math.max(0, Math.min(tradePageSize, result.trade_count - offset))) throw new ApiError(503, "Backtest trade history is incomplete");
    return json({ page, page_size: tradePageSize, total: result.trade_count, trades: rows });
  });
}
export function backtestExportGET(req) {
  return handle(async () => {
    const ctx = await researcher(req);
    const id = jobID(param(req, "id"));
    const file = param(req, "file");
    if (!exportFiles.includes(file)) throw new ApiError(400, "Unknown export");
    const result = await completedResult(ctx, id);
    let rows;
    if (file === "summary") rows = [summaryRow(result.summary)];
    else if (file === "trades") {
      rows = [];
      const expected = result.trade_count;
      if (!Number.isInteger(expected) || expected < 0 || expected > maxTrades) throw new ApiError(503, "Invalid backtest trade count");
      while (rows.length < expected) {
        const chunk = await trades(ctx, id, exportPageSize, rows.length);
        if (!chunk.length || rows.length + chunk.length > expected) throw new ApiError(503, "Backtest trade history is incomplete");
        rows.push(...chunk);
      }
    } else rows = result[file];
    if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== "object" || Array.isArray(row))) throw new ApiError(503, "Invalid backtest response");
    return new Response(toCsv(rows), { status: 200, headers: {
      "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "private, no-store", "Vary": "Cookie",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": 'attachment; filename="aureon-backtest-' + id.slice(0, 8) + "-" + file + '.csv"' } });
  });
}
