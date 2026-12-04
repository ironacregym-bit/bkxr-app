// components/iron-acre/IronAcreNutritionCard.tsx
"use client";

import Link from "next/link";
import { ArrowUpRight, Utensils } from "lucide-react";

type NutritionToday = {
  logged: boolean;
  entriesCount: number;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
};

type IronAcreNutritionCardProps = {
  nutritionToday: NutritionToday;
  href?: string;
};

function fmt0(n: number | undefined | null) {
  return Number.isFinite(Number(n)) ? String(Math.round(Number(n))) : "0";
}

export default function IronAcreNutritionCard({
  nutritionToday,
  href = "/nutrition",
}: IronAcreNutritionCardProps) {
  const calories = Number(nutritionToday?.calories || 0);
  const protein = Number(nutritionToday?.protein_g || 0);
  const carbs = Number(nutritionToday?.carbs_g || 0);
  const fat = Number(nutritionToday?.fat_g || 0);

  return (
    <section className="!mb-4 rounded-3xl border !border-white/10 bg-[#1b231c] !p-5 sm:!p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-[#aebdaa]">
            <Utensils className="h-4 w-4" aria-hidden="true" /> Today&apos;s nutrition
          </div>
          <h2 className="mb-0 mt-3 text-xl font-bold text-white">Food diary</h2>
          <p className="mb-0 mt-1 text-sm text-[#b5c0b1]">
            {nutritionToday.logged ? `${nutritionToday.entriesCount} ${nutritionToday.entriesCount === 1 ? "entry" : "entries"} logged today` : "Nothing logged today yet"}
          </p>
        </div>
        <Link href={href} className="inline-flex min-h-11 items-center gap-1 rounded-full border !border-white/15 px-4 text-sm font-semibold text-white hover:bg-white/10">
          {nutritionToday.logged ? "Open diary" : "Log food"} <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>

      <div className="!mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Calories", value: fmt0(calories), unit: "kcal" },
          { label: "Protein", value: fmt0(protein), unit: "g" },
          { label: "Carbs", value: fmt0(carbs), unit: "g" },
          { label: "Fat", value: fmt0(fat), unit: "g" },
        ].map((stat) => (
          <div key={stat.label} className="rounded-2xl bg-black/20 !px-4 !py-3">
            <div className="text-xs text-[#b5c0b1]">{stat.label}</div>
            <div className="mt-1 text-lg font-bold text-white">{stat.value}<span className="ml-1 text-xs font-medium text-[#b5c0b1]">{stat.unit}</span></div>
          </div>
        ))}
      </div>
    </section>
  );
}
