import type { ReactNode } from 'react';

/** Use a full page load where the worksheet needs its draft warning or a fresh session. */
export function DocumentLink({
  href,
  className,
  children,
}: {
  href: '/';
  className: string;
  children: ReactNode;
}) {
  return (
    <a className={className} href={href}>
      {children}
    </a>
  );
}
