import Link from "next/link";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export function NextSteps() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Next steps</CardTitle>

        <CardDescription>
          Manage your workspace and available agents.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3">
        <Link
          href="/marketplace"
          className="block text-sm text-primary hover:underline"
        >
          Explore available agents
        </Link>

        <Link
          href="/organization-settings"
          className="block text-sm text-primary hover:underline"
        >
          Manage your organisation
        </Link>
      </CardContent>
    </Card>
  );
}
