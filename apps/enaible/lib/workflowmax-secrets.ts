import { createHash } from "node:crypto";
import { SecretManagerServiceClient } from "@google-cloud/secret-manager";
import { z } from "zod";

const storedCredentials = z.object({
  tenantId: z.string().min(1),
  accountId: z.uuid(),
  accessToken: z.string().min(1).max(16384),
  refreshToken: z.string().min(1).max(16384),
}).strict();
export type StoredWorkflowMaxCredentials = z.infer<typeof storedCredentials>;

function config() {
  const project = z.string().regex(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/).parse(process.env.WORKFLOWMAX_SECRET_PROJECT_ID);
  const email = process.env.GOOGLE_CLIENT_EMAIL || process.env.FIREBASE_CLIENT_EMAIL;
  const key = process.env.GOOGLE_PRIVATE_KEY || process.env.FIREBASE_PRIVATE_KEY;
  if (Boolean(email) !== Boolean(key)) throw new Error("Incomplete Google service-account configuration.");
  const credentials = email && key ? { client_email: email, private_key: key.replace(/\\n/g, "\n").replace(/^"+|"+$/g, "").trim() } : undefined;
  return { project, credentials };
}

function location(tenantId: string) {
  const { project, credentials } = config();
  const id = `enaible-workflowmax-${createHash("sha256").update(tenantId).digest("hex")}`;
  return { project, id, parent: `projects/${project}`, name: `projects/${project}/secrets/${id}`, credentials };
}

export function validateWorkflowMaxSecretConfiguration(): void {
  config();
}

export async function writeWorkflowMaxSecret(input: StoredWorkflowMaxCredentials): Promise<string> {
  const value = storedCredentials.parse(input);
  const target = location(value.tenantId);
  const client = new SecretManagerServiceClient({ credentials: target.credentials });
  try {
    try {
      await client.createSecret({ parent: target.parent, secretId: target.id, secret: { replication: { automatic: {} } } });
    } catch (error) {
      if (typeof error !== "object" || error === null || !("code" in error) || error.code !== 6) throw error;
    }
    const [version] = await client.addSecretVersion({
      parent: target.name,
      payload: { data: Buffer.from(JSON.stringify(value), "utf8") },
    });
    if (!version.name || !new RegExp(`^${target.name}/versions/[0-9]+$`).test(version.name)) {
      throw new Error("Secret Manager returned an invalid version.");
    }
    return version.name;
  } finally { await client.close(); }
}

export async function readWorkflowMaxSecret(tenantId: string, version: string): Promise<StoredWorkflowMaxCredentials> {
  const target = location(tenantId);
  if (!new RegExp(`^${target.name}/versions/[0-9]+$`).test(version)) throw new Error("Invalid WorkflowMax secret reference.");
  const client = new SecretManagerServiceClient({ credentials: target.credentials });
  try {
    const [result] = await client.accessSecretVersion({ name: version });
    const bytes = result.payload?.data;
    if (!bytes) throw new Error("WorkflowMax secret is empty.");
    const raw = typeof bytes === "string" ? Buffer.from(bytes, "base64") : Buffer.from(bytes);
    if (raw.length > 65536) throw new Error("WorkflowMax secret is too large.");
    const value = storedCredentials.parse(JSON.parse(raw.toString("utf8")));
    if (value.tenantId !== tenantId) throw new Error("WorkflowMax secret tenant mismatch.");
    return value;
  } finally { await client.close(); }
}
