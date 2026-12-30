import Link from "next/link";
import useSWR from "swr";
import DataState from "./DataState";

export type LibraryItem = { id: string; title: string; detail?: string; href: string };

const fetcher = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Unable to load this list");
  return response.json();
};

/** One library tab: loads an existing list endpoint and links each row to its editor. */
export default function LibraryList({ url, toItems, search, noun }: {
  url: string; toItems: (body: any) => LibraryItem[]; search: string; noun: string;
}) {
  const { data, error, mutate } = useSWR(url, fetcher, { revalidateOnFocus: false });
  if (error) return <DataState error={error.message} onRetry={() => void mutate()} />;
  if (!data) return <DataState loading />;

  const query = search.trim().toLowerCase();
  const items = toItems(data).filter((item) => `${item.title} ${item.detail ?? ""}`.toLowerCase().includes(query));
  if (!items.length) return <DataState empty={query ? `No ${noun} match your search.` : `No ${noun} yet.`} />;

  return (
    <ul className="divide-y divide-border rounded-xl border border-border bg-card">
      {items.map((item) => (
        <li key={item.id}>
          <Link href={item.href} className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="font-semibold text-foreground">{item.title}</span>
            {item.detail && <span className="text-right text-sm text-muted-foreground">{item.detail}</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}
