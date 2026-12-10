import { z } from "zod";

const API_ORIGIN = "https://api.workflowmax.com";
const OAUTH_ORIGIN = "https://oauth.workflowmax.com";
const SCOPES = "openid email profile workflowmax offline_access";
const resourceSchema = z.enum(["clients", "jobs", "contacts", "leads", "quotes", "invoices", "timesheets"]);
export type WorkflowMaxResource = z.infer<typeof resourceSchema>;

const credentialSchema = z.object({
  clientId: z.uuid(),
  clientSecret: z.string().min(1).max(4096),
  redirectUri: z.url().refine((value) => {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.hash && !url.search;
  }, "An HTTPS callback URI without credentials, query, or fragment is required."),
}).strict();
export type OAuthCredentials = z.infer<typeof credentialSchema>;

const tokenSchema = z.object({
  access_token: z.string().min(1).max(16384),
  refresh_token: z.string().min(1).max(16384),
  expires_in: z.number().int().positive(),
  token_type: z.string().refine((value) => value.toLowerCase() === "bearer"),
}).passthrough();
export type OAuthTokens = z.infer<typeof tokenSchema>;

export class WorkflowMaxError extends Error {
  constructor(
    public readonly code: "network" | "provider" | "invalid_response",
    public readonly status?: number,
    public readonly retryAfter?: string,
  ) {
    super(code === "provider" ? `WorkflowMax returned HTTP ${status}.` : `WorkflowMax ${code.replace("_", " ")}.`);
    this.name = "WorkflowMaxError";
  }
}

async function request(url: URL, init: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(15000) });
  } catch {
    throw new WorkflowMaxError("network");
  }
  if (!response.ok) {
    throw new WorkflowMaxError("provider", response.status, response.headers.get("retry-after") ?? undefined);
  }
  try {
    return await response.json();
  } catch {
    throw new WorkflowMaxError("invalid_response");
  }
}

export function authorizationUrl(input: OAuthCredentials & { state: string }): string {
  const { state, ...credentials } = input;
  const config = credentialSchema.parse(credentials);
  const checkedState = z.string().regex(/^[A-Za-z0-9_-]{32,256}$/).parse(state);
  const url = new URL("/oauth/authorize", OAUTH_ORIGIN);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: SCOPES,
    state: checkedState,
    prompt: "consent",
  }).toString();
  return url.toString();
}

async function tokenRequest(credentials: OAuthCredentials, parameters: Record<string, string>): Promise<OAuthTokens> {
  const config = credentialSchema.parse(credentials);
  const body = new URLSearchParams({
    ...parameters,
    client_id: config.clientId,
    client_secret: config.clientSecret,
  });
  const result = await request(new URL("/oauth/token", OAUTH_ORIGIN), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body,
  });
  const parsed = tokenSchema.safeParse(result);
  if (!parsed.success) throw new WorkflowMaxError("invalid_response");
  return parsed.data;
}

export function exchangeAuthorizationCode(credentials: OAuthCredentials, code: string): Promise<OAuthTokens> {
  const checkedCode = z.string().min(1).max(4096).parse(code);
  const config = credentialSchema.parse(credentials);
  return tokenRequest(config, { grant_type: "authorization_code", code: checkedCode, redirect_uri: config.redirectUri });
}

export function refreshTokens(credentials: OAuthCredentials, refreshToken: string): Promise<OAuthTokens> {
  const checkedToken = z.string().min(1).max(16384).parse(refreshToken);
  return tokenRequest(credentials, { grant_type: "refresh_token", refresh_token: checkedToken, scope: SCOPES });
}

const listResources = resourceSchema.exclude(["contacts"]);
const listInput = z.object({
  resource: listResources,
  page: z.number().int().min(1).max(100000).optional(),
  pageSize: z.number().int().min(1).max(100).optional(),
}).strict();
const getInput = z.object({
  resource: resourceSchema,
  id: z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/),
}).strict().superRefine((value, ctx) => {
  if (value.resource !== "jobs" && !z.uuid().safeParse(value.id).success) {
    ctx.addIssue({ code: "custom", path: ["id"], message: "Expected a UUID." });
  }
});
const paths: Record<WorkflowMaxResource, string> = {
  clients: "/v2/clients",
  jobs: "/v2/jobs",
  contacts: "/v2/clients/contacts",
  leads: "/v2/leads",
  quotes: "/v2/quotes",
  invoices: "/v2/invoices",
  timesheets: "/v2/timesheets",
};

export class WorkflowMaxReadClient {
  private readonly accountId: string;
  private readonly accessToken: string;

  constructor(input: { accountId: string; accessToken: string }) {
    const credentials = z.object({
      accountId: z.uuid(),
      accessToken: z.string().min(1).max(16384),
    }).strict().parse(input);
    this.accountId = credentials.accountId;
    this.accessToken = credentials.accessToken;
  }

  private get(url: URL): Promise<unknown> {
    return request(url, {
      method: "GET",
      headers: { authorization: `Bearer ${this.accessToken}`, "account-id": this.accountId, accept: "application/json" },
    });
  }

  async verifyAccount(): Promise<void> {
    const value = await this.get(new URL("/v2/me", API_ORIGIN));
    const profile = z.object({
      User: z.object({ UUID: z.uuid() }).passthrough(),
      Organization: z.object({ Name: z.string().min(1).max(500) }).passthrough(),
    }).passthrough();
    const wrapped = z.object({ data: z.union([profile, z.array(profile).length(1)]) }).passthrough();
    if (!profile.safeParse(value).success && !wrapped.safeParse(value).success) {
      throw new WorkflowMaxError("invalid_response");
    }
  }

  list(input: z.infer<typeof listInput>): Promise<unknown> {
    const data = listInput.parse(input);
    const url = new URL(paths[data.resource], API_ORIGIN);
    if (data.page !== undefined) url.searchParams.set("page", String(data.page));
    if (data.pageSize !== undefined) url.searchParams.set(data.resource === "invoices" ? "pagesize" : "pageSize", String(data.pageSize));
    return this.get(url);
  }

  getById(input: z.infer<typeof getInput>): Promise<unknown> {
    const data = getInput.parse(input);
    return this.get(new URL(`${paths[data.resource]}/${encodeURIComponent(data.id)}`, API_ORIGIN));
  }
}
