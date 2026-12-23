import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { safeNext } from '@/features/auth/login-page';
import { initialsOf } from './logo-avatar';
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
});

describe('safeNext', () => {
  it('only allows admin paths', () => {
    expect(safeNext('/admin/incidents')).toBe('/admin/incidents');
    expect(safeNext('https://evil.example')).toBe('/admin');
    expect(safeNext('//evil.example/admin')).toBe('/admin');
    expect(safeNext(null)).toBe('/admin');
  });
});
