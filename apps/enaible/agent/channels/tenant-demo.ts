import { defineChannel, GET, POST } from "eve/channels";
import { z } from "zod";
import { ApiError } from "../../lib/server-auth";
import { createEveSessionRecord, requireEveCaller, requireEveSession, reserveEveTurn } from "../../lib/eve-access";
import { sumAmountsInput } from "../tools/sum_amounts";

async function jsonBody(request: Request) {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiError(415, "Content-Type must be application/json.");
  if (!request.body) throw new ApiError(400, "JSON body is required.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    length += part.value.byteLength;
    if (length > 8192) {
      await reader.cancel();
      throw new ApiError(413, "Request is too large.");
    }
    chunks.push(part.value);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown; } catch { throw new ApiError(400, "Invalid JSON."); }
}

function failure(error: unknown) {
  if (error instanceof ApiError) return Response.json({ error: error.message }, { status: error.statusCode, headers: { "Cache-Control": "no-store" } });
  console.error("[EnAIble Eve] Tenant demo request failed.");
  return Response.json({ error: "Eve request failed." }, { status: 500, headers: { "Cache-Control": "no-store" } });
}

function checkQuery(request: Request) {
  if (new URL(request.url).search) throw new ApiError(400, "Invalid request.");
}

export default defineChannel({
  routes: [
    POST("/eve/v1/enaible/sessions", async (request) => {
      try {
        const caller = await requireEveCaller(request);
        checkQuery(request);
        if (!z.object({}).strict().safeParse(await jsonBody(request)).success) throw new ApiError(400, "Invalid request.");
        const id = await createEveSessionRecord(caller);
        return Response.json({ id }, { status: 201, headers: { "Cache-Control": "no-store" } });
      } catch (error) { return failure(error); }
    }),
    POST("/eve/v1/enaible/sessions/:id/amounts", async (request, { from, params }) => {
      try {
        const caller = await requireEveCaller(request);
        checkQuery(request);
        await requireEveSession(caller, params.id);
        const parsed = sumAmountsInput.safeParse(await jsonBody(request));
        if (!parsed.success) throw new ApiError(400, "Invalid synthetic amounts.");
        await reserveEveTurn(caller, params.id);
        await from(params.id).send(`Add these synthetic amounts in pence using the sum_amounts tool: ${parsed.data.amountsPence.join(", ")}.`, {
          auth: { authenticator: "enaible", principalType: "user", principalId: caller.uid, attributes: { tenantId: caller.tenantId } },
          turnPolicy: "queue",
        });
        return Response.json({ accepted: true }, { status: 202, headers: { "Cache-Control": "no-store" } });
      } catch (error) { return failure(error); }
    }),
    POST("/eve/v1/enaible/sessions/:id/code-amounts", async (request, { from, params }) => {
      try {
        const caller = await requireEveCaller(request);
        if (process.env.ENAIBLE_EVE_CODE_MODE_DEMO !== "true") throw new ApiError(503, "Synthetic Code Mode is disabled.");
        checkQuery(request);
        await requireEveSession(caller, params.id);
        const parsed = sumAmountsInput.safeParse(await jsonBody(request));
        if (!parsed.success) throw new ApiError(400, "Invalid synthetic amounts.");
        await reserveEveTurn(caller, params.id);
        await from(params.id).send(`Use synthetic_code_mode with the synthetic amounts ${parsed.data.amountsPence.join(", ")}. Write an async function that calls tools.readAmounts() and tools.sumPence(values), and returns { totalPence }.`, {
          auth: { authenticator: "enaible", principalType: "user", principalId: caller.uid, attributes: { tenantId: caller.tenantId } },
          turnPolicy: "queue",
        });
        return Response.json({ accepted: true }, { status: 202, headers: { "Cache-Control": "no-store" } });
      } catch (error) { return failure(error); }
    }),
    GET("/eve/v1/enaible/sessions/:id/events", async (request, { resolveSession, params }) => {
      try {
        const caller = await requireEveCaller(request);
        checkQuery(request);
        await requireEveSession(caller, params.id);
        const session = await resolveSession(params.id);
        if (!session) throw new ApiError(404, "Session has no activity.");
        const events = [];
        for await (const event of session.stream({ follow: false })) {
          events.push(event);
          if (events.length > 500) throw new ApiError(409, "Session event limit reached. Start a new session.");
        }
        return Response.json({ events }, { headers: { "Cache-Control": "no-store" } });
      } catch (error) { return failure(error); }
    }),
  ],
});
