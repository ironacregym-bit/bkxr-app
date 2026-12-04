import Head from "next/head";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useState } from "react";
import BottomNav from "../../components/BottomNav";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { catalogImportSchema } from "../../lib/food-catalog";

export default function FoodCatalogue() {
  const { data: session, status } = useSession();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function importFile() {
    if (!file) return;
    setBusy(true);
    setMessage("");
    try {
      if (file.size > 512 * 1024) throw new Error("The file must be smaller than 512 KB.");
      const parsed = catalogImportSchema.safeParse(JSON.parse(await file.text()));
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new Error(`${issue.path.join(".") || "File"}: ${issue.message}`);
      }
      const response = await fetch("/api/foods/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Import failed.");
      setMessage(`Imported ${result.imported} foods. Search results may take up to an hour to refresh.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Head><title>Food catalogue | Iron Acre</title></Head>
      <main className="mx-auto max-w-2xl space-y-5 px-4 pb-28 pt-6 text-white">
        <Link href="/admin" className="text-sm text-orange-300 hover:underline">Back to admin</Link>
        <div>
          <h1 className="text-2xl font-bold">Food catalogue</h1>
          <p className="mt-2 text-sm text-slate-300">Import up to 500 shared foods. Reusing a code updates that catalogue item.</p>
        </div>
        {status === "loading" ? <p>Checking access…</p> : (session?.user as { role?: string } | undefined)?.role !== "admin" ? (
          <p>Administrator access required.</p>
        ) : (
          <section className="space-y-4 rounded-xl border border-white/10 bg-white/5 p-4">
            <p className="text-sm text-slate-300">The starter file contains 500 curated CoFID 2021 foods, with nutrients per 100 g. It is not a popularity ranking or a source of current branded-product values.</p>
            <p className="text-xs text-slate-300">
              Adapted from <a className="underline" href="https://www.gov.uk/government/publications/composition-of-foods-integrated-dataset-cofid">CoFID 2021</a>
              {" "}&copy; Crown copyright, under the <a className="underline" href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/">Open Government Licence v3.0</a>.
            </p>
            <a className="block text-sm text-orange-300 underline" href="/uk-foods-cofid-2021.json" download>Download the UK starter file</a>
            <label htmlFor="food-file" className="block text-sm font-medium">JSON catalogue</label>
            <Input id="food-file" type="file" accept=".json,application/json" onChange={(event) => {
              setFile(event.target.files?.[0] || null);
              setMessage("");
            }} />
            <Button type="button" disabled={!file || busy} onClick={importFile}>{busy ? "Importing…" : "Import foods"}</Button>
            {message && <p role="status" className="text-sm">{message}</p>}
          </section>
        )}
      </main>
      <BottomNav />
    </>
  );
}
