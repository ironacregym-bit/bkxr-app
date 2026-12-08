// Access EnAIble through its authenticated API, never directly through Admin credentials.
import { z } from "zod";

const memberSchema = z.object({
  userId: z.string(), role: z.string(), email: z.string().nullable(),
}).strict();
export type Member = z.infer<typeof memberSchema>;

export interface MemberService {
  listMembers(): Promise<Member[]>;
  propose(requestId: string, action: unknown): Promise<{ approvalUrl: string; status: string }>;
}

export class ApiRequestError extends Error {
  constructor(public readonly status: number) {
    super(`EnAIble returned HTTP ${status}.`);
    this.name = "ApiRequestError";
  }
}

export class EnaibleService implements MemberService {
  private readonly origin: string;
  constructor(origin: string, private readonly token: string) {
    const url = new URL(origin);
    if (url.username || url.password || url.search || url.hash || url.pathname !== "/" ||
        (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))) {
      throw new Error("ENAIBLE_MCP_URL must be an HTTPS origin or a local HTTP origin.");
    }
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error("A valid EnAIble MCP connection token is required.");
    this.origin = url.origin;
  }

  private async request(path: string, init?: RequestInit): Promise<unknown> {
    const response = await fetch(`${this.origin}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${this.token}`, ...(init?.body ? { "Content-Type": "application/json" } : {}) },
      redirect: "error", signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new ApiRequestError(response.status);
    return response.json();
  }

  async listMembers(): Promise<Member[]> {
    const result = await this.request("/api/mcp/members");
    return z.object({ members: z.array(memberSchema).max(100) }).strict().parse(result).members;
  }

  async propose(requestId: string, action: unknown): Promise<{ approvalUrl: string; status: string }> {
    const result = await this.request("/api/mcp/proposals", {
      method: "POST", body: JSON.stringify({ requestId, action }),
    });
    const { id, state } = z.object({
      id: z.string().regex(/^[a-f0-9]{64}$/), state: z.enum(["pending", "executing", "completed", "expired"]),
    }).strict().parse(result);
    return { approvalUrl: `${this.origin}/mcp-approval/${id}`, status: state };
  }
}
