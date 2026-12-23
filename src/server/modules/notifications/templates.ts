import { ERROR_KIND_LABELS, type ErrorKind } from '../../../shared/constants.js';
import { formatDuration } from '../../../shared/format.js';

export interface IncidentEmailInput {
  event: 'down' | 'recovered';
  projectName: string;
  projectId: number;
  appUrl: string | null;
  appOrigin: string;
  startedAt: number;
  confirmedAt: number;
  resolvedAt: number | null;
  causeKind: ErrorKind;
  causeHttpStatus: number | null;
  causeDetail: string | null;
  /** The down email was never delivered (recovery arrived first). */
  downNotReported?: boolean;
}

export function causeLabel(kind: ErrorKind, httpStatus: number | null, detail?: string | null): string {
  if (kind === 'http_status' && httpStatus) return `HTTP ${httpStatus}`;
  if (kind === 'tls' && detail) return detail;
  return ERROR_KIND_LABELS[kind];
}

function fmt(t: number): string {
  const utc = new Date(t).toISOString().replace('T', ' ').slice(0, 19);
  const warsaw = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Warsaw',
    dateStyle: 'medium',
    timeStyle: 'medium',
  }).format(t);
  return `${utc} UTC (${warsaw} Europe/Warsaw)`;
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function renderIncidentEmail(i: IncidentEmailInput) {
  const cause = causeLabel(i.causeKind, i.causeHttpStatus, i.causeDetail);
  const link = `${i.appOrigin}/admin/projects/${i.projectId}`;
  const duration = i.resolvedAt ? formatDuration(i.resolvedAt - i.startedAt) : null;
  const subject =
    i.event === 'down'
      ? `[DOWN] ${i.projectName} — ${cause}`
      : `[RECOVERED] ${i.projectName} — down for ${duration}`;

  const rows: [string, string][] = [
    ['Project', i.projectName],
    ['URL', i.appUrl ?? '—'],
    ['Event', i.event === 'down' ? 'DOWN' : 'RECOVERED'],
    ['Cause', cause],
    ['Started', fmt(i.startedAt)],
  ];
  if (i.event === 'down') rows.push(['Confirmed', fmt(i.confirmedAt)]);
  if (i.resolvedAt) rows.push(['Resolved', fmt(i.resolvedAt)]);
  if (duration) rows.push(['Duration', duration]);

  const note =
    i.downNotReported && i.event === 'recovered'
      ? 'This outage was not reported earlier because email delivery failed.'
      : null;

  const text = [
    ...(note ? [note, ''] : []),
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    `Details: ${link}`,
    '',
    '— Project Monitor',
  ].join('\n');

  const color = i.event === 'down' ? '#BE123C' : '#047857';
  const html = `<!doctype html><html><body style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#0F1426;background:#F7F8FC;padding:24px">
<div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #D9DEEA;border-radius:12px;padding:24px">
<p style="margin:0 0 4px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:${color};font-weight:600">${i.event === 'down' ? 'Down' : 'Recovered'}</p>
<h1 style="margin:0 0 16px;font-size:20px">${esc(i.projectName)}</h1>
${note ? `<p style="margin:0 0 16px;color:#B45309">${esc(note)}</p>` : ''}
<table style="border-collapse:collapse;font-size:14px;width:100%">
${rows.map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;color:#5B6380;white-space:nowrap;vertical-align:top">${esc(k)}</td><td style="padding:6px 0;font-family:ui-monospace,monospace">${esc(v)}</td></tr>`).join('\n')}
</table>
<p style="margin:20px 0 0"><a href="${esc(link)}" style="color:#4F46E5">Open in Project Monitor →</a></p>
</div></body></html>`;

  return { subject, text, html };
}
