# AGENTS.md

Rules for coding agents working in this repository.

## Sources of truth
- **ROADMAP.md**: architecture, data model, API, algorithms, milestones and acceptance criteria.
- **DESIGN.md**: visual language, tokens, components and view specs.
- If an implementation decision deviates from either document, update the document in the same change.

## Layout
- `src/server`: Fastify API, background jobs, CLI (Node ESM, relative imports end in `.js`).
- `src/web`: React SPA (Vite). Aliases: `@/` → `src/web`, `@shared/` → `src/shared`.
- `src/shared`: constants, Zod schemas, DTO types and formatters used by both sides. No Node or DOM APIs.
- `drizzle/`: generated SQL migrations. Change `src/server/db/schema.ts`, then run `npm run db:generate`.

## Rules
- Run `npm run typecheck`, `npm run lint` and `npm test` before considering work done.
- Use semantic color tokens only (`bg-surface`, `text-muted`, `text-danger`…). No hex values or raw Tailwind palette
  colors outside `src/web/styles/globals.css` (the logo initials palette is the single documented exception).
- Status is never conveyed by color alone: icon + label + color.
- No new dependencies without a written justification (in the PR/commit and ROADMAP §2.1 if it is significant).
- All outbound HTTP to user-supplied URLs goes through `safeFetch` (SSRF protection). Never call `fetch` on them directly.
- Times are stored as UTC unix milliseconds. Relative times are computed in the browser.
- Public API responses are built only by the public DTO builder (M10). Never return admin DTOs from `/api/public`.
- Never log secrets, cookies, tokens or passwords. Never commit `.env`.
- Keep the CSP strict: no inline scripts (except the hashed theme script) and no injected `<style>` elements.
