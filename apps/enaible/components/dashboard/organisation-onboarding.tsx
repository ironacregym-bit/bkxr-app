import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";

import type { WorkspaceState } from "@/lib/dashboard/types";

type Props = {
  workspace: WorkspaceState;
};

export function OrganisationOnboarding({ workspace }: Props) {
  const [name, setName] = useState("");

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const created = await workspace.createOrganization(name);

    if (created) {
      setName("");
    }
  }

  return (
    <>
      <div>
        <h1 className="text-3xl font-semibold">
          Set up your organisation
        </h1>

        <p className="mt-2 text-sm text-muted-foreground">
          Create an organisation or choose one you already belong to.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Create an organisation</CardTitle>

            <CardDescription>
              You can invite your team afterwards.
            </CardDescription>
          </CardHeader>

          <CardContent>
            <form
              onSubmit={handleCreate}
              className="flex gap-3"
            >
              <Input
                aria-label="Organisation name"
                value={name}
                minLength={2}
                maxLength={80}
                required
                placeholder="Organisation name"
                onChange={(event) =>
                  setName(event.target.value)
                }
              />

              <Button
                type="submit"
                disabled={workspace.saving}
              >
                Create
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Your organisations</CardTitle>

            <CardDescription>
              Choose an organisation to continue.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-2">
            {workspace.organizations.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No organisations yet.
              </p>
            ) : (
              workspace.organizations.map((organization) => (
                <button
                  key={organization.tenantId}
                  type="button"
                  disabled={workspace.saving}
                  onClick={() =>
                    void workspace.selectOrganization(
                      organization.tenantId
                    )
                  }
                  className="block w-full rounded-md border border-border p-3 text-left text-sm hover:bg-muted"
                >
                  {organization.name}
                </button>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
