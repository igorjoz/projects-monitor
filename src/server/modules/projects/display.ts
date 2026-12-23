import { hostnameOf } from '../../../shared/url.js';

interface NameSource {
  nameOverride: string | null;
  descriptionOverride: string | null;
  appUrl: string | null;
}
interface GithubSource {
  name: string | null;
  repo: string;
  description: string | null;
}

/** Display name = override ?? GitHub name ?? repo ?? URL host (ROADMAP §10.5). */
export function displayName(p: NameSource, gh: GithubSource | null | undefined): string {
  return p.nameOverride ?? gh?.name ?? gh?.repo ?? (p.appUrl ? hostnameOf(p.appUrl) : null) ?? '(unnamed)';
}

export function displayDescription(p: NameSource, gh: GithubSource | null | undefined): string | null {
  return p.descriptionOverride ?? gh?.description ?? null;
}
