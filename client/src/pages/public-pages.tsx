import { Link } from "wouter";
import { ArrowRight, BookOpen, Code2, ExternalLink, Layers3 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

type PublicPageKey = "website" | "wiki" | "projects";

const pageContent: Record<PublicPageKey, {
  label: string;
  title: string;
  description: string;
  cards: { title: string; description: string; href: string; icon: LucideIcon }[];
}> = {
  website: {
    label: "Welcome",
    title: "An AI companion you own.",
    description: "Meowstik is a self-hosted, open-source AI companion platform built to grow with you across your digital life.",
    cards: [
      { title: "Explore the wiki", description: "Find guides, architecture notes, and project documentation.", href: "/wiki", icon: BookOpen },
      { title: "Browse projects", description: "See the tools and integrations that make up Meowstik.", href: "/projects", icon: Layers3 },
    ],
  },
  wiki: {
    label: "Knowledge base",
    title: "Meowstik Wiki",
    description: "A starting point for learning how to install, configure, and extend your personal AI workspace.",
    cards: [
      { title: "Documentation", description: "Browse setup guides, agent references, architecture, and roadmap.", href: "/docs", icon: BookOpen },
      { title: "Get started", description: "Open the app installation guide and prepare your own instance.", href: "/install", icon: ArrowRight },
    ],
  },
  projects: {
    label: "Open source",
    title: "Projects & experiments",
    description: "Explore the connected apps and community-built capabilities that are shaping the Meowstik ecosystem.",
    cards: [
      { title: "Meowstik on GitHub", description: "Review the source, report an issue, or contribute an improvement.", href: "https://github.com/jasonbender-c3x/Meowstik", icon: Code2 },
      { title: "Agent workspace", description: "See how specialist agents, tools, and integrations work together.", href: "/worker-dashboard", icon: Layers3 },
    ],
  },
};

export default function PublicLandingPage({ page }: { page: PublicPageKey }) {
  const content = pageContent[page];

  return (
    <main className="min-h-screen bg-background text-foreground" data-testid={`public-page-${page}`}>
      <header className="border-b">
        <nav className="container flex min-h-16 items-center justify-between gap-4" aria-label="Main navigation">
          <Link href="/website" className="font-semibold tracking-tight">Meowstik</Link>
          <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
            <Link href="/website" className={page === "website" ? "text-foreground" : undefined}>Website</Link>
            <Link href="/wiki" className={page === "wiki" ? "text-foreground" : undefined}>Wiki</Link>
            <Link href="/projects" className={page === "projects" ? "text-foreground" : undefined}>Projects</Link>
          </div>
        </nav>
      </header>

      <section className="container py-20 md:py-28">
        <p className="mb-4 text-sm font-medium uppercase tracking-[0.2em] text-primary">{content.label}</p>
        <h1 className="max-w-3xl text-4xl font-bold tracking-tight md:text-6xl">{content.title}</h1>
        <p className="mt-6 max-w-2xl text-lg text-muted-foreground">{content.description}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/landing"><Button size="lg">Explore Meowstik</Button></Link>
          <Link href="/docs"><Button size="lg" variant="outline">Read the docs</Button></Link>
        </div>
      </section>

      <section className="container grid gap-4 pb-20 md:grid-cols-2" aria-label={`${content.label} links`}>
        {content.cards.map(({ title, description, href, icon: Icon }) => {
          const external = href.startsWith("https://");
          const card = (
            <div className="h-full rounded-xl border bg-card p-6 transition-colors hover:bg-muted/40">
              <Icon className="mb-4 h-6 w-6 text-primary" aria-hidden="true" />
              <h2 className="flex items-center gap-2 text-lg font-semibold">
                {title}
                {external && <ExternalLink className="h-4 w-4" aria-hidden="true" />}
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">{description}</p>
            </div>
          );
          return external ? (
            <a key={title} href={href} target="_blank" rel="noopener noreferrer">{card}</a>
          ) : (
            <Link key={title} href={href}>{card}</Link>
          );
        })}
      </section>
    </main>
  );
}
