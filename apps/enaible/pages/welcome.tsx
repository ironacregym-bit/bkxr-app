import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function WelcomePage() {
  return <main className="mx-auto max-w-3xl space-y-6 p-6">
    <p className="text-sm font-medium text-primary">Organisation created</p>
    <h1 className="text-3xl font-semibold">Welcome to EnAIble</h1>
    <p className="text-sm text-muted-foreground">Your workspace is ready. Choose what you would like to do first.</p>
    <div className="grid gap-4 sm:grid-cols-2">
      <Card><CardHeader><CardTitle>Explore the marketplace</CardTitle><CardDescription>Find an agent for your organisation and see how to get access.</CardDescription></CardHeader>
        <CardContent><Link href="/marketplace" className="text-sm font-medium text-primary">Explore agents</Link></CardContent></Card>
      <Card><CardHeader><CardTitle>Set up your organisation</CardTitle><CardDescription>Invite your team and connect your tools.</CardDescription></CardHeader>
        <CardContent><Link href="/organization-settings" className="text-sm font-medium text-primary">Open settings</Link></CardContent></Card>
    </div>
    <Link href="/" className="text-sm text-primary">Go to dashboard</Link>
  </main>;
}
