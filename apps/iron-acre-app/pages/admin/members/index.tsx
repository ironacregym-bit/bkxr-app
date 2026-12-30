import { useState } from "react";
import { useSession } from "next-auth/react";
import useSWR from "swr";
import ClientsTable, { type Client } from "../../../components/coach/ClientsTable";
import DataState from "../../../components/coach/DataState";
import FilterPanel from "../../../components/coach/FilterPanel";
import InviteButton from "../../../components/coach/InviteButton";
import PageHeader from "../../../components/coach/PageHeader";
import SearchInput from "../../../components/coach/SearchInput";
import { CLIENT_FILTERS } from "../../../lib/client-summary";

const fetcher = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Unable to load clients");
  return response.json() as Promise<{ clients: Client[]; truncated: boolean }>;
};

export default function ClientsPage() {
  const { data: session } = useSession();
  const admin = session?.user?.role === "admin";
  const { data, error, mutate } = useSWR(admin ? "/api/admin/clients" : null, fetcher);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");

  const clients = data?.clients ?? [];
  const active = CLIENT_FILTERS.find((item) => item.value === filter) ?? CLIENT_FILTERS[0];
  const query = search.trim().toLowerCase();
  const visible = clients.filter((client) =>
    active.match(client) && `${client.name} ${client.email}`.toLowerCase().includes(query));

  return (
    <main className="p-4 sm:p-6">
      <PageHeader title="Clients" description="Who is training, and who needs you." actions={<InviteButton />} />
      <div className="flex flex-col gap-4 xl:flex-row">
        <FilterPanel title="Status" value={filter} onChange={setFilter}
          options={CLIENT_FILTERS.map(({ value, label, match }) => ({ value, label, count: data && clients.filter(match).length }))} />
        <div className="min-w-0 flex-1 space-y-3">
          <SearchInput label="Search clients" value={search} onChange={setSearch} />
          {data?.truncated && <p role="status" className="text-sm text-muted-foreground">Only the first 500 accounts are shown.</p>}
          {error ? <DataState error={error.message} onRetry={() => void mutate()} />
            : !data ? <DataState loading />
              : visible.length ? <ClientsTable clients={visible} />
                : <DataState empty="No clients match." />}
        </div>
      </div>
    </main>
  );
}
