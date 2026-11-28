// Run only with all old and new EnAIble writers stopped.
const { initializeApp, cert, applicationDefault } = require("firebase-admin/app");
const { getFirestore, DocumentReference } = require("firebase-admin/firestore");
const { isDeepStrictEqual } = require("node:util");

async function main() {
  const [projectId, tenantId, mode] = process.argv.slice(2);
  if (!projectId || !/^[A-Za-z0-9_-]{1,128}$/.test(tenantId || "") ||
      !["--check", "--copy"].includes(mode) || process.argv.length !== 5) {
    throw new Error("Usage: node migrate-tenant.cjs <project-id> <tenant-id> --check|--copy");
  }
  const email = process.env.GOOGLE_CLIENT_EMAIL;
  const key = process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, "\n").replace(/^"+|"+$/g, "").trim();
  if (Boolean(email) !== Boolean(key)) throw new Error("Provide both GOOGLE_CLIENT_EMAIL and GOOGLE_PRIVATE_KEY, or neither for application default credentials.");
  if (process.env.GOOGLE_PROJECT_ID && process.env.GOOGLE_PROJECT_ID !== projectId) throw new Error("Project ID does not match GOOGLE_PROJECT_ID");
  const app = initializeApp({ projectId, credential: email && key ? cert({ projectId, clientEmail: email, privateKey: key }) : applicationDefault() });
  const db = getFirestore(app);
  const source = db.collection("tenants").doc(tenantId);
  const destination = db.collection("enaible_tenants").doc(tenantId);
  const root = await source.get();
  if (!root.exists || root.get("tenantId") !== tenantId || typeof root.get("createdBy") !== "string") {
    throw new Error("Source is not a recognised EnAIble tenant. No documents copied.");
  }
  const owner = await source.collection("members").doc(root.get("createdBy")).get();
  if (!owner.exists || owner.get("tenantId") !== tenantId || owner.get("userId") !== root.get("createdBy") || owner.get("role") !== "owner") {
    throw new Error("Source owner membership did not match. No documents copied.");
  }

  function rejectReferences(value) {
    if (value instanceof DocumentReference) throw new Error("Document references require a reviewed migration; no documents copied.");
    if (Array.isArray(value)) return value.forEach(rejectReferences);
    if (value && Object.getPrototypeOf(value) === Object.prototype) Object.values(value).forEach(rejectReferences);
  }
  async function collect(ref, prefix, output) {
    const snapshot = await ref.get();
    if (snapshot.exists) {
      const data = snapshot.data();
      rejectReferences(data);
      if (prefix && data.tenantId !== tenantId) throw new Error(`Tenant mismatch at ${ref.path}. No documents copied.`);
      output.set(prefix, data);
      if (output.size > 20000) throw new Error("Tenant exceeds 20,000 documents; use a reviewed bulk migration.");
    }
    for (const collection of await ref.listCollections()) {
      for (const child of await collection.listDocuments()) {
        await collect(child, `${prefix}/${collection.id}/${child.id}`, output);
      }
    }
  }
  const original = new Map();
  const existing = new Map();
  await collect(source, "", original);
  await collect(destination, "", existing);
  for (const [path, data] of existing) {
    if (!original.has(path) || !isDeepStrictEqual(original.get(path), data)) {
      throw new Error(`Destination conflict at ${destination.path}${path}. No documents copied.`);
    }
  }
  console.log(`Project ${projectId}; tenant ${tenantId}; ${original.size} source documents; ${existing.size} matching destination documents.`);
  if (mode === "--check") return;
  for (const [path, data] of original) {
    if (!existing.has(path)) await db.doc(`${destination.path}${path}`).create(data);
  }
  const verified = new Map();
  await collect(destination, "", verified);
  if (verified.size !== original.size || [...original].some(([path, data]) => !isDeepStrictEqual(verified.get(path), data))) {
    throw new Error("Verification failed. Keep the application offline and investigate.");
  }
  console.log("Copy verified. Source was not deleted; keep it until cutover is independently confirmed.");
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
