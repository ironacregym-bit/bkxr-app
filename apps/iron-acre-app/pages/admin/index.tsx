import { useState } from "react";
import DataState from "../../components/coach/DataState";
import NotificationSettings from "../../components/coach/NotificationSettings";
import PageHeader from "../../components/coach/PageHeader";
import SearchInput from "../../components/coach/SearchInput";
import ToolGrid, { type Tool } from "../../components/coach/ToolGrid";

const tool = (title: string, subtitle: string, icon: string, link: string): Tool => ({ title, subtitle, icon, link });

const GROUPS: { title: string; items: Tool[] }[] = [
  {
    title: "Sessions and timetable",
    items: [
      tool("Sessions", "View, edit, cancel or delete sessions", "fas fa-calendar-alt", "/admin/sessions"),
      tool("Create session", "Add a single new class session", "fas fa-calendar-plus", "/admin/classes/create-session"),
      tool("Recurring timetable", "Build the weekly recurring timetable", "fas fa-repeat", "/admin/sessions/recurring"),
    ],
  },
  {
    title: "Coaching and programming",
    items: [
      tool("Workouts", "Browse and manage workouts", "fas fa-list-ul", "/admin/workouts"),
      tool("Create a block", "Paste the block content as text", "fas fa-dumbbell", "/admin/workouts/blocks"),
      tool("Create gym workout", "Build a gym-focused workout", "fas fa-weight-hanging", "/admin/workouts/gym-create"),
      tool("Create exercise", "Add a new exercise to the library", "fas fa-plus-circle", "/admin/exercises/create"),
      tool("Boxing combos", "Manage boxing combinations", "fas fa-hand-rock", "/admin/boxing-combos"),
      tool("Programmes", "Create and manage member programmes", "fas fa-clipboard-check", "/admin/programs/create"),
    ],
  },
  {
    title: "Members and communication",
    items: [
      tool("Clients", "Manage member accounts and access", "fas fa-address-book", "/admin/members"),
      tool("Membership requests", "Approve or remove community access", "fas fa-id-card", "/admin/community-memberships"),
      tool("Coach inbox", "Reply to member messages", "fas fa-comment", "/admin/coach-inbox"),
      tool("Notifications", "Send and manage in-app notifications", "fas fa-bell", "/admin/notifications"),
      tool("WhatsApp links", "Generate and share class links", "fab fa-whatsapp", "/admin/share"),
    ],
  },
  {
    title: "Nutrition",
    items: [
      tool("Food catalogue", "Import a shared food catalogue from JSON", "fas fa-apple-alt", "/admin/food-catalogue"),
      tool("Recipes", "Manage recipe content", "fas fa-utensils", "/admin/recipes"),
      tool("Meal plans", "Manage meal plans", "fas fa-clipboard-list", "/admin/mealplans"),
      tool("Supplements", "Manage supplements library", "fas fa-pills", "/admin/supplements"),
    ],
  },
];

export default function AllToolsPage() {
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const groups = GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => `${group.title} ${item.title} ${item.subtitle}`.toLowerCase().includes(search)),
  })).filter((group) => group.items.length > 0);

  return (
    <main className="max-w-6xl space-y-6 p-4 sm:p-6">
      <PageHeader title="All tools" description="Everything you need to run your gym." />
      <SearchInput label="Find a tool" value={query} onChange={setQuery} />
      {!groups.length && <DataState empty="No tools match your search." />}
      {groups.map((group) => (
        <section key={group.title}>
          <h2 className="mb-2 text-lg font-bold">{group.title}</h2>
          <ToolGrid tools={group.items} />
        </section>
      ))}
      <NotificationSettings />
    </main>
  );
}
