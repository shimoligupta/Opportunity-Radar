import { NextRequest } from "next/server";
import { runOpportunityRadarPipeline } from "@/lib/pipeline";
import { FriendlyApiError } from "@/lib/tinyfish";
import type { RadarRequestInput, RadarSSEEvent } from "@/lib/types";

export const maxDuration = 300;

function formatSSE(event: RadarSSEEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

export async function POST(req: NextRequest) {
  let body: Partial<RadarRequestInput>;
  try {
    body = await req.json();
  } catch {
    return new Response(
      JSON.stringify({ error: "Invalid JSON request body." }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const lookingFor = typeof body.lookingFor === "string" ? body.lookingFor.trim() : "";
  const profile = typeof body.profile === "string" ? body.profile.trim() : "";
  const categories = Array.isArray(body.categories) ? body.categories : [];

  if (!lookingFor) {
    return new Response(
      JSON.stringify({ error: "Please tell us what opportunities you are looking for." }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const emit = (event: RadarSSEEvent) => {
        try {
          controller.enqueue(encoder.encode(formatSSE(event)));
        } catch {
          // Stream already closed by client
        }
      };

      try {
        await runOpportunityRadarPipeline(
          { lookingFor, profile, categories },
          emit
        );
      } catch (err) {
        console.error("[/api/radar] Pipeline error:", err);
        const friendlyMessage =
          err instanceof FriendlyApiError
            ? err.friendlyMessage
            : "Something went wrong while scanning opportunities. Please try again.";
        emit({ type: "error", message: friendlyMessage });
      } finally {
        try {
          controller.close();
        } catch {
          // Already closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
