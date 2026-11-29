import Link from "next/link";
import { Bot, FileText, ShieldCheck } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function WelcomePage() {
  return <main className="mx-auto max-w-4xl space-y-6 p-6">
    <Link href="/" className="text-sm text-primary">Back to dashboard</Link>
    <div><p className="text-sm font-medium text-primary">Organisation created</p>
      <h1 className="mt-2 text-3xl font-semibold">Choose how to get started</h1>
      <p className="mt-2 text-sm text-muted-foreground">Your organisation is ready. Choose an agent to configure now, or return to your dashboard.</p></div>
    <div className="grid gap-4 md:grid-cols-2">
      <Card><CardHeader><FileText className="mb-2 h-5 w-5 text-primary" /><CardTitle>Invoice processing</CardTitle>
        <CardDescription>Activate a free subscription and set your review preferences. Processing is currently limited to the configured pilot organisation.</CardDescription></CardHeader>
        <CardContent><Link className="text-sm font-medium text-primary" href="/invoice-setup">Set up invoice agent</Link></CardContent></Card>
      <Card><CardHeader><Bot className="mb-2 h-5 w-5 text-primary" /><CardTitle>Workout builder</CardTitle>
        <CardDescription>Configure an exercise catalogue and review workout drafts.</CardDescription></CardHeader>
        <CardContent><Link className="text-sm font-medium text-primary" href="/workout-agent">Open workout agent</Link></CardContent></Card>
    </div>
    <p className="flex items-start gap-2 text-sm text-muted-foreground"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />Organisation access is checked on the server. Agent-generated content requires review.</p>
  </main>;
}
