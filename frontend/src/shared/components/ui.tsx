import type { Person, Priority } from "@/platform/types";
import type { ReactNode } from "react";
import { Icon } from "./icon";

export function Avatar({
  person,
  size = "md",
}: {
  person: Person;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <span
      className={`avatar avatar-${size}`}
      style={{ backgroundColor: person.color }}
      title={person.name}
    >
      {person.initials}
    </span>
  );
}

export function AiAvatar({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  return (
    <span className={`avatar avatar-${size} ai-avatar`} title="AI Assistant">
      AI
    </span>
  );
}

export function AvatarStack({ people }: { people: Person[] }) {
  return (
    <span className="avatar-stack">
      {people.slice(0, 3).map((person) => (
        <Avatar key={person.id} person={person} size="sm" />
      ))}
      {people.length > 3 ? (
        <span className="avatar avatar-sm avatar-more">+{people.length - 3}</span>
      ) : null}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  return <span className={`badge priority priority-${priority.toLowerCase()}`}>{priority}</span>;
}

export function StatusBadge({
  tone,
  children,
}: {
  tone: "green" | "amber" | "red" | "gray" | "ai" | "blue";
  children: ReactNode;
}) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function PageHeading({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      {children ? <div className="page-actions">{children}</div> : null}
    </div>
  );
}

export function EmptyState({
  title,
  copy,
}: {
  title: string;
  copy: string;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon name="sparkles" size={22} />
      </span>
      <strong>{title}</strong>
      <p>{copy}</p>
    </div>
  );
}
