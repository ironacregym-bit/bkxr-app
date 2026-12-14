import { useCallback, useEffect, useRef, useState } from "react";

import { useRouter } from "next/router";
import { signOut } from "next-auth/react";

import {
  getWorkspaceData,
  selectActiveOrganization,
  createNewOrganization,
} from "@/lib/dashboard/api";

import type {
  WorkspaceData,
  WorkspaceState,
} from "@/lib/dashboard/types";

const EMPTY_WORKSPACE: WorkspaceData = {
  user: null as never,
  organizations: [],
  activeOrganization: null,
  agents: {
    workout: null,
    invoice: null,
  },
  platformAdmin: false,
  warnings: [],
};

export function useWorkspace(): WorkspaceState {
  const router = useRouter();

  const requestId = useRef(0);

  const [data, setData] = useState<WorkspaceData>(EMPTY_WORKSPACE);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    const currentRequest = ++requestId.current;

    setLoading(true);
    setError("");
    setData(EMPTY_WORKSPACE);

    try {
      const workspace = await getWorkspaceData();

      if (requestId.current !== currentRequest) {
        return;
      }

      setData(workspace);
    } catch (error) {
      if (requestId.current !== currentRequest) {
        return;
      }

      const message =
        error instanceof Error
          ? error.message
          : "Could not load your workspace.";

      if (message.includes("session has expired")) {
        await router.replace("/login");
        return;
      }

      setError(message);
    } finally {
      if (requestId.current === currentRequest) {
        setLoading(false);
      }
    }
  }, [router]);

  useEffect(() => {
    void reload();

    return () => {
      requestId.current += 1;
    };
  }, [reload]);

  const selectOrganization = useCallback(
    async (tenantId: string): Promise<boolean> => {
      setSaving(true);
      setError("");

      // Invalidate any requests belonging to the previous tenant.
      requestId.current += 1;
      setData(EMPTY_WORKSPACE);
      setLoading(true);

      try {
        await selectActiveOrganization(tenantId);
        await reload();
        return true;
      } catch (error) {
        setError(
          error instanceof Error
            ? error.message
            : "Could not select organisation."
        );

        setLoading(false);
        return false;
      } finally {
        setSaving(false);
      }
    },
    [reload]
  );

  const createOrganization = useCallback(
    async (name: string): Promise<boolean> => {
      setSaving(true);
      setError("");

      try {
        const tenantId = await createNewOrganization(name);

        const selected = await selectOrganization(tenantId);

        if (!selected) {
          return false;
        }

        await router.push("/welcome");

        return true;
      } catch (error) {
        setError(
          error instanceof Error
            ? error.message
            : "Could not create organisation."
        );

        return false;
      } finally {
        setSaving(false);
      }
    },
    [router, selectOrganization]
  );

  const handleSignOut = useCallback(async () => {
    setSaving(true);
    setError("");

    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
      });

      if (!response.ok) {
        throw new Error("Could not complete server sign-out.");
      }

      await signOut({ redirect: false });

      await router.replace("/login");
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not sign out."
      );
    } finally {
      setSaving(false);
    }
  }, [router]);

  return {
    ...data,
    loading,
    saving,
    error,
    reload,
    selectOrganization,
    createOrganization,
    signOut: handleSignOut,
  };
}
