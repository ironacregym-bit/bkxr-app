import { createHash } from "node:crypto";
import firestore from "./firestoreClient";

// This application serves the Iron Acre community, not a browser-selected gym.
export const COMMUNITY_TENANT_ID = "iron-acre";

export function memberId(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

export function memberRef(email: string) {
  return firestore.collection("community_memberships").doc(memberId(email));
}
