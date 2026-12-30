import { useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import LibraryList, { type LibraryItem } from "../../components/coach/LibraryList";
import PageHeader from "../../components/coach/PageHeader";
import SearchInput from "../../components/coach/SearchInput";

const SECTIONS: {
  value: string; label: string; url: string; createHref: string; createLabel: string;
  toItems: (body: any) => LibraryItem[];
}[] = [
  {
    value: "workouts", label: "Workouts", url: "/api/workouts/admin/list",
    createHref: "/admin/workouts/gym-create", createLabel: "New workout",
    toItems: (body) => body.workouts.map((w: any) => ({
      id: w.workout_id, title: w.workout_name || "Untitled workout", href: `/admin/workouts/gym-edit/${encodeURIComponent(w.workout_id)}`,
    })),
  },
  {
    value: "exercises", label: "Exercises", url: "/api/exercises?limit=500",
    createHref: "/admin/exercises/create", createLabel: "New exercise",
    toItems: (body) => body.exercises.map((e: any) => ({
      id: e.id, title: e.exercise_name, detail: [e.type, e.equipment].filter(Boolean).join(" · "), href: "/admin/exercises",
    })),
  },
  {
    value: "programs", label: "Programmes", url: "/api/programs/admin/list",
    createHref: "/admin/programs/create", createLabel: "New programme",
    toItems: (body) => body.programs.map((p: any) => ({
      id: p.program_id, title: p.name || "Untitled programme", detail: p.weeks ? `${p.weeks} weeks` : "", href: "/admin/programs",
    })),
  },
  {
    value: "recipes", label: "Recipes", url: "/api/recipes/list?limit=100",
    createHref: "/admin/recipes", createLabel: "Manage recipes",
    toItems: (body) => body.recipes.map((r: any) => ({
      id: r.id, title: r.title || "Untitled recipe", detail: r.meal_type || "", href: "/admin/recipes",
    })),
  },
];

export default function LibraryPage() {
  const [tab, setTab] = useState(SECTIONS[0].value);
  const [search, setSearch] = useState("");
  const section = SECTIONS.find((item) => item.value === tab) ?? SECTIONS[0];

  return (
    <main className="p-4 sm:p-6">
      <PageHeader title="Library" description="Everything you programme from."
        actions={<Link href={section.createHref} className={buttonVariants()}><Plus className="h-4 w-4" aria-hidden="true" />{section.createLabel}</Link>} />
      <Tabs value={tab} onValueChange={(value) => { setTab(value); setSearch(""); }} className="max-w-4xl">
        <TabsList className="h-auto flex-wrap justify-start">
          {SECTIONS.map((item) => <TabsTrigger key={item.value} value={item.value}>{item.label}</TabsTrigger>)}
        </TabsList>
        <div className="my-3">
          <SearchInput label={`Search ${section.label.toLowerCase()}`} value={search} onChange={setSearch} />
        </div>
        {SECTIONS.map((item) => (
          <TabsContent key={item.value} value={item.value}>
            <LibraryList url={item.url} toItems={item.toItems} search={search} noun={item.label.toLowerCase()} />
          </TabsContent>
        ))}
      </Tabs>
    </main>
  );
}
