import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

export default function MemberAvatar({ name, image }: { name: string; image?: string | null }) {
  const initials = name.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return (
    <Avatar className="h-9 w-9 shrink-0">
      {image && <AvatarImage src={image} alt="" referrerPolicy="no-referrer" />}
      <AvatarFallback className="bg-accent text-xs font-bold text-accent-foreground">{initials || "?"}</AvatarFallback>
    </Avatar>
  );
}
