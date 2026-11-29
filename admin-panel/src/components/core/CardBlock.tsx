import type { ReactNode } from 'react';

import { Card, CardContent, CardHeader } from '@/components/ui/card';

export interface CardBlockProps {
  /** The block's name. One block, one name: a card without a title is a strip, not a card. */
  readonly title: ReactNode;
  /** What the block is (a kind, a scope, a count). Where an action would sit is topic 16's call. */
  readonly aside?: ReactNode;
  /** Rows and tables carry their own padding, so the body sits flush under the header rule. */
  readonly flush?: boolean;
  readonly children: ReactNode;
  readonly className?: string;
}

/**
 * A titled block, as topic 15 decided it: one card, one header bar with the title, one body.
 *
 * WHY it exists: the board, the settings page and a record tab each drew this shape by hand, and
 * three drawings of one card is how a panel ends up with three depths. They now differ only in what
 * they put inside it.
 */
export function CardBlock({
  title,
  aside,
  flush = false,
  children,
  className,
}: CardBlockProps): React.JSX.Element {
  return (
    <Card className={className}>
      <CardHeader>
        <h3 className="text-lg font-medium text-foreground">{title}</h3>
        {aside}
      </CardHeader>
      {flush ? children : <CardContent>{children}</CardContent>}
    </Card>
  );
}
