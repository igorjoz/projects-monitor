import type { UptimeDto, UptimeSegmentDto } from '@shared/types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { safeNext } from '@/features/auth/login-page';
import { niceTicks, thresholdInScale } from './charts/response-time-chart';
import { sparklinePaths } from './charts/sparkline';
import { barState, UptimeLegend } from './charts/uptime-bar';
import { initialsOf } from './logo-avatar';
import { HttpStatusBadge } from './status/http-status-badge';
import { StatusBadge } from './status/status-badge';

describe('StatusBadge', () => {
  it('always renders a text label (never color alone)', () => {
    render(<StatusBadge status="down" />);
    expect(screen.getByText('Down')).toBeInTheDocument();
  });
  it('shows the verifying hint for unconfirmed failures', () => {
    render(<StatusBadge status="operational" verifying />);
    expect(screen.getByText('Operational')).toBeInTheDocument();
    expect(screen.getByText('· verifying')).toBeInTheDocument();
  });
  it('labels not monitored', () => {
    render(<StatusBadge status="not_monitored" />);
    expect(screen.getByText('Not monitored')).toBeInTheDocument();
  });
});

describe('initialsOf', () => {
  it('takes up to two initials', () => {
    expect(initialsOf('Project Monitor')).toBe('PM');
    expect(initialsOf('my-cool-app')).toBe('MC');
    expect(initialsOf('żółw')).toBe('Ż');
    expect(initialsOf('  ')).toBe('?');
  });

  it('ignores the TLD and "www" of domain-like names', () => {
    expect(initialsOf('igorjoz.com')).toBe('I');
    expect(initialsOf('www.my-app.dev')).toBe('MA');
    expect(initialsOf('blog.igorjoz.com')).toBe('BI');
    expect(initialsOf('Node.js app')).toBe('NJ');
  });
});

describe('safeNext', () => {
  it('only allows admin paths', () => {
    expect(safeNext('/admin/incidents')).toBe('/admin/incidents');
    expect(safeNext('https://evil.example')).toBe('/admin');
    expect(safeNext('//evil.example/admin')).toBe('/admin');
    expect(safeNext(null)).toBe('/admin');
  });
});

describe('thresholdInScale', () => {
  it('hides the threshold line when the data is far below it', () => {
    expect(thresholdInScale(191, 1500)).toBe(false);
    expect(thresholdInScale(1000, 1500)).toBe(true);
    expect(thresholdInScale(2000, 1500)).toBe(true);
  });
});

describe('niceTicks', () => {
  it('produces round steps covering max × 1.2', () => {
    expect(niceTicks(191)).toEqual([0, 100, 200, 300]);
    expect(niceTicks(1500)).toEqual([0, 500, 1000, 1500, 2000]);
    expect(niceTicks(0)).toEqual([0, 2.5, 5, 7.5, 10]);
  });
});

describe('sparklinePaths', () => {
  it('breaks the line at failed checks and scales into the box', () => {
    const runs = sparklinePaths([100, 200, null, 150, 150], 20, 0);
    expect(runs).toEqual(['0.00,20.00 25.00,0.00', '75.00,10.00 100.00,10.00']);
    expect(sparklinePaths([null, null], 20)).toEqual([]);
  });
});

describe('uptime bar states', () => {
  const seg = (start: number, end: number, state: UptimeSegmentDto['state']): UptimeSegmentDto => ({
    start,
    end,
    state,
    uptime: state === 'up' ? 1 : null,
    downMs: 0,
    coverage: state === 'up' ? 1 : 0,
  });
  const data: UptimeDto = {
    range: '24h',
    since: 2000,
    percent: 1,
    coverage: 1,
    coveredMs: 1000,
    downMs: 0,
    degradedMs: 0,
    pausedMs: 0,
    gapMs: 0,
    segments: [seg(0, 1000, 'no_data'), seg(1000, 2000, 'no_data'), seg(2000, 3000, 'up')],
  };

  it('marks no-data segments before the first check as "before"', () => {
    expect(barState(data.segments[0]!, data.since)).toBe('before');
    expect(barState(data.segments[2]!, data.since)).toBe('up');
    expect(barState(data.segments[0]!, null)).toBe('no_data');
  });

  it('lists only the states present in the bar', () => {
    render(<UptimeLegend data={data} />);
    expect(screen.getByText('Operational')).toBeInTheDocument();
    expect(screen.getByText('Not monitored yet')).toBeInTheDocument();
    expect(screen.queryByText('Down')).not.toBeInTheDocument();
    expect(screen.queryByText('No data')).not.toBeInTheDocument();
  });
});

describe('HttpStatusBadge', () => {
  it('pairs the code with a class label', () => {
    const { rerender } = render(<HttpStatusBadge code={200} />);
    expect(screen.getByText('200')).toBeInTheDocument();
    expect(screen.getByText('OK')).toBeInTheDocument();
    rerender(<HttpStatusBadge code={503} />);
    expect(screen.getByText('Server error')).toBeInTheDocument();
    rerender(<HttpStatusBadge code={null} />);
    expect(screen.getByText('—')).toBeInTheDocument();
  });
});
