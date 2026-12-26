// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { Input } from '@/components/core/Input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/core/Tooltip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

afterEach(cleanup);

describe('Base UI adapters', () => {
  it('composes a button onto an anchor through the render prop', () => {
    render(
      <Button asChild>
        <a href="#users">Open users</a>
      </Button>,
    );
    const link = screen.getByRole('link', { name: 'Open users' });
    expect(link.getAttribute('href')).toBe('#users');
    expect(link.getAttribute('data-slot')).toBe('button');
    expect(link.className).toContain('bg-primary');
  });

  it('composes a badge onto its child without losing the variant', () => {
    render(
      <Badge asChild variant="success">
        <span data-testid="badge-child">Healthy</span>
      </Badge>,
    );
    const badge = screen.getByTestId('badge-child');
    expect(badge.className).toContain('text-success');
    expect(badge.getAttribute('data-slot')).toBe('badge');
  });

  it('names the input with its label and describes the error with the alert text', () => {
    render(<Input label="Username" error="Username is taken" defaultValue="ada" />);
    const input = screen.getByLabelText('Username');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('Username is taken');
    expect(input.getAttribute('aria-describedby')).toContain(alert.id);
  });

  it('keeps the tooltip trigger as its child anchor and opens the tooltip from the keyboard', async () => {
    render(
      <Tooltip>
        <TooltipTrigger asChild>
          <a href="#users">Users</a>
        </TooltipTrigger>
        <TooltipContent side="right">Manage users</TooltipContent>
      </Tooltip>,
    );
    const trigger = screen.getByRole('link', { name: 'Users' });
    expect(trigger.getAttribute('href')).toBe('#users');
    fireEvent.focus(trigger);
    await waitFor(() => expect(screen.getByText('Manage users')).toBeTruthy());
  });
});
