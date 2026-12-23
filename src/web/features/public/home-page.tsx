import { Sparkles } from 'lucide-react';
import { useEffect } from 'react';
import { EmptyState } from '@/components/states';

/** Public dashboard. The public API and project grid arrive in M10; until then this is the hero + empty state. */
export function HomePage() {
  useEffect(() => {
    document.title = 'Igor Józefowicz — Projects';
  }, []);
  return (
    <div className="grid gap-12 pt-10 sm:pt-16">
      <section className="max-w-2xl">
        <p className="font-mono text-muted text-xs tracking-[0.08em]">01 — PROJECTS</p>
        <h1 className="mt-4 font-semibold text-[40px] leading-[1.1] tracking-[-0.02em] sm:text-[56px]">
          Always building.
        </h1>
        <p className="mt-4 text-lg text-muted">
          A live view of the things I build: what they're made of, whether they're up, and when they last
          changed.
        </p>
      </section>
      <section className="rounded-xl border border-border border-dashed">
        <EmptyState
          icon={Sparkles}
          title="Projects are on their way"
          hint="Nothing is public yet. Check back soon."
        />
      </section>
    </div>
  );
}
