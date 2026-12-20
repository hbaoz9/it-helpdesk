import type { ReactNode } from 'react';
import illustration from '../../assets/welcome-banner-illustration.png';
import './RoleWorkspace.css';

export function RoleBanner({ title, description, action }: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <header className="role-banner">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
        {action}
      </div>
      <img src={illustration} alt="" decoding="async" />
    </header>
  );
}

interface WorkspaceStatProps {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  icon?: ReactNode;
  tone?: 'attention' | 'overdue';
  onClick?: () => void;
}

export function WorkspaceStat({ label, value, detail, icon, tone, onClick }: WorkspaceStatProps) {
  const className = `role-stat${tone && value !== 0 ? ` role-stat--${tone}` : ''}`;
  const body = <>
    <span className="role-stat-label">{label}{icon && <span aria-hidden>{icon}</span>}</span>
    <strong className="role-stat-value">{value}</strong>
    {detail && <span className="role-stat-detail">{detail}</span>}
  </>;
  return onClick
    ? <button type="button" className={className} onClick={onClick}>{body}</button>
    : <div className={className}>{body}</div>;
}
