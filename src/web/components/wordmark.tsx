import { Link } from 'react-router';

export function Wordmark({ to = '/', sub = 'Software Engineer · Web & AI' }: { to?: string; sub?: string }) {
  return (
    <Link to={to} className="group flex flex-col rounded-sm leading-tight">
      <span className="font-semibold text-[15px] tracking-[-0.01em]">Igor Józefowicz</span>
      <span className="text-muted text-xs">{sub}</span>
    </Link>
  );
}
