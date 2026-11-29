import { NextRequest, NextResponse } from "next/server";
import { BUILTIN_BRIDGE_TOKEN, type BridgeSyncFile, type GradleTask } from "@/lib/bridge/client";
import {
  getLocalBridgeHealth,
  getLocalGradleJob,
  isLocalBridgeAllowed,
  probeRoboRioLocal,
  startLocalGradleJob,
  syncLocalProjectFiles,
} from "@/lib/bridge/local-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ slug: string[] }> };

function forbiddenResponse() {
  return NextResponse.json(
    { ok: false, error: "Local bridge disabled on non-local host" },
    { status: 403 },
  );
}

export async function GET(req: NextRequest, context: RouteContext) {
  if (!isLocalBridgeAllowed(req.headers)) {
    return forbiddenResponse();
  }
  const { slug } = await context.params;
  const route = slug.join("/");

  if (route === "health") {
    return NextResponse.json(await getLocalBridgeHealth());
  }

  if (route === "roborio") {
    const teamRaw = Number(req.nextUrl.searchParams.get("team") ?? "0");
    const team = Number.isFinite(teamRaw) ? Math.trunc(teamRaw) : 0;
    const host = req.nextUrl.searchParams.get("host");
    return NextResponse.json(await probeRoboRioLocal(team, host));
  }

  if (slug.length === 3 && slug[0] === "jobs" && slug[2] === "stream") {
    const job = getLocalGradleJob(slug[1]);
    if (!job) {
      return NextResponse.json({ error: "Job not found" }, { status: 404 });
    }
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        let sent = 0;
        let closed = false;
        const closeSafe = () => {
          if (closed) return;
          closed = true;
          clearInterval(timer);
          controller.close();
        };
        const flushLines = () => {
          if (closed) return;
          while (sent < job.lines.length) {
            const line = job.lines[sent++];
            controller.enqueue(encoder.encode(`event: log\ndata: ${JSON.stringify(line)}\n\n`));
          }
          if (job.done && sent >= job.lines.length) {
            controller.enqueue(
              encoder.encode(`event: done\ndata: ${JSON.stringify({ exitCode: job.exitCode })}\n\n`),
            );
            closeSafe();
          }
        };
        req.signal.addEventListener("abort", closeSafe);
        flushLines();
        const timer = setInterval(flushLines, 60);
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
      },
    });
  }

  return NextResponse.json({ error: "Not found" }, { status: 404 });
}

export async function POST(req: NextRequest, context: RouteContext) {
  if (!isLocalBridgeAllowed(req.headers)) {
    return forbiddenResponse();
  }
  const { slug } = await context.params;
  const route = slug.join("/");

  if (route === "pair") {
    return NextResponse.json({ token: BUILTIN_BRIDGE_TOKEN });
  }

  if (route === "sync") {
    const body = (await req.json().catch(() => null)) as {
      projectName?: string;
      files?: BridgeSyncFile[];
    } | null;
    if (!body || !Array.isArray(body.files)) {
      return NextResponse.json({ error: "Missing files array" }, { status: 400 });
    }
    try {
      const result = await syncLocalProjectFiles(body.projectName || "robot", body.files);
      return NextResponse.json(result);
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Sync failed" },
        { status: 400 },
      );
    }
  }

  if (route === "run") {
    const body = (await req.json().catch(() => null)) as {
      task?: string;
      projectName?: string;
    } | null;
    const task = body?.task;
    if (task !== "build" && task !== "deploy" && task !== "simulateJava") {
      return NextResponse.json({ error: "Unsupported Gradle task" }, { status: 400 });
    }
    try {
      const jobId = await startLocalGradleJob(task as GradleTask, body?.projectName || "robot");
      return NextResponse.json({ jobId });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Failed to start job" },
        { status: 400 },
      );
    }
  }

  return NextResponse.json({ error: "Not found" }, { status: 404 });
}
