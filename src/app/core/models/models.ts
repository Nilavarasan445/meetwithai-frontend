export interface User {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  created_at: string;
}

/** Short user info embedded in tasks, notes and member lists. */
export interface UserSummary {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  full_name: string;
}

export interface AuthTokens {
  access: string;
  refresh: string;
}

export interface AuthResponse {
  user: User;
  tokens: AuthTokens;
}

export type Role = 'owner' | 'admin' | 'member';

export interface Facility {
  id: number;
  name: string;
  description: string;
  owner: number;
  owner_email: string;
  my_role: Role;
  member_count: number;
  created_at: string;
  updated_at: string;
}

export interface Member {
  user: UserSummary;
  role: Role;
  joined_at: string;
}

export interface Invitation {
  id: number;
  email: string;
  role: Role;
  invited_by_email: string | null;
  created_at: string;
}

export interface InviteResult {
  status: 'added' | 'invited';
  member?: Member;
  invitation?: Invitation;
}

export type TaskStatus = 'todo' | 'in_progress' | 'done';

export interface Task {
  id: number;
  title: string;
  description: string;
  status: TaskStatus;
  due_date: string | null;
  estimated_minutes: number | null;
  facility: number | null;
  assignee: number | null;
  assignee_detail: UserSummary | null;
  /** Free-text assignee from older tasks; read-only. */
  assigned_to: string;
  created_by: UserSummary;
  created_at: string;
  updated_at: string;
}

export type NoteColor = 'default' | 'yellow' | 'green' | 'blue' | 'purple' | 'red';

export interface Note {
  id: number;
  facility: number;
  content: string;
  pinned: boolean;
  color: NoteColor;
  author: number;
  author_detail: UserSummary;
  can_edit: boolean;
  created_at: string;
  updated_at: string;
}

export const ROLE_RANK: Record<Role, number> = { member: 0, admin: 1, owner: 2 };

export function hasRole(role: Role | null | undefined, needed: Role): boolean {
  return !!role && ROLE_RANK[role] >= ROLE_RANK[needed];
}

export function displayName(u: { first_name?: string; last_name?: string; email: string } | null | undefined): string {
  if (!u) return '';
  const name = `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim();
  return name || u.email;
}

export function initials(u: { first_name?: string; last_name?: string; email: string } | null | undefined): string {
  if (!u) return '?';
  const i = `${u.first_name?.[0] ?? ''}${u.last_name?.[0] ?? ''}`;
  return (i || u.email.slice(0, 2)).toUpperCase();
}

/** Pulls a readable message out of a DRF error response. */
export function apiError(err: any, fallback = 'Something went wrong. Please try again.'): string {
  if (err?.status === 0) return "Can't reach the server. Check your connection and try again.";
  const body = err?.error;
  if (!body) return fallback;
  if (typeof body === 'string') return fallback;
  if (body.detail) return body.detail;
  const first = Object.values(body)[0];
  if (Array.isArray(first) && first.length) return String(first[0]);
  if (typeof first === 'string') return first;
  return fallback;
}
