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
export type Priority = 'none' | 'low' | 'medium' | 'high' | 'urgent';

export interface ChecklistItem {
  text: string;
  done: boolean;
}

export const PRIORITIES: { value: Priority; label: string; rank: number }[] = [
  { value: 'urgent', label: 'Urgent', rank: 4 },
  { value: 'high', label: 'High', rank: 3 },
  { value: 'medium', label: 'Medium', rank: 2 },
  { value: 'low', label: 'Low', rank: 1 },
  { value: 'none', label: 'No priority', rank: 0 },
];
export const PRIORITY_RANK: Record<Priority, number> = { urgent: 4, high: 3, medium: 2, low: 1, none: 0 };

const LABEL_HUES = ['blue', 'violet', 'pink', 'orange', 'green', 'cyan', 'slate', 'amber'];
/** Stable colour name for a label, so the same label always looks the same. */
export function labelHue(label: string): string {
  let h = 0;
  for (const ch of label) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return LABEL_HUES[h % LABEL_HUES.length];
}

export interface Task {
  id: number;
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  labels: string[];
  checklist: ChecklistItem[];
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

export type EventColor = 'teal' | 'blue' | 'violet' | 'pink' | 'orange' | 'green' | 'slate';
export const EVENT_COLORS: EventColor[] = ['teal', 'blue', 'violet', 'pink', 'orange', 'green', 'slate'];

export interface CalendarEvent {
  id: number;
  facility: number;
  title: string;
  description: string;
  location: string;
  /** ISO datetimes. All-day events run from midnight of the first day to midnight of the last day. */
  start: string;
  end: string;
  all_day: boolean;
  color: EventColor;
  created_by: number;
  created_by_detail: UserSummary;
  can_edit: boolean;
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

// ── Discussions ─────────────────────────────────────────

export interface Thread {
  id: number;
  facility: number;
  title: string;
  pinned: boolean;
  author: number;
  author_detail: UserSummary;
  reply_count: number;
  unread_count: number;
  excerpt: string;
  last_post: { author: UserSummary; created_at: string; body: string } | null;
  /** Only in list results: what the tags in `excerpt` point to. */
  refs?: RefMap;
  created_at: string;
  last_activity_at: string;
}

export interface Post {
  id: number;
  thread: number;
  author: number;
  author_detail: UserSummary;
  body: string;
  created_at: string;
  edited_at: string | null;
}

/** What a tag like [[task:12]] points to; missing keys mean "not found in this workspace". */
export interface RefInfo {
  kind: 'task' | 'note' | 'user';
  id: number;
  title: string;
  status?: TaskStatus;
  priority?: Priority;
}
export type RefMap = Record<string, RefInfo>;

export interface PostsPayload {
  posts: Post[];
  refs: RefMap;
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

/** First line of a note, without markdown heading marks. */
export function noteTitle(content: string): string {
  const first = (content || '').trim().split('\n', 1)[0].replace(/^#+\s*/, '').trim();
  return first.slice(0, 80) || 'Untitled note';
}

/** Note text after its first line. */
export function noteBody(content: string): string {
  const parts = (content || '').trim().split('\n');
  return parts.slice(1).join('\n').trim();
}

/** Tag text as plain words, for previews. */
export function stripTags(body: string, refs: RefMap = {}): string {
  return (body || '').replace(/\[\[(task|note|user):(\d+)\]\]/g, (_m, k, id) => {
    const r = refs[`${k}:${id}`];
    if (k === 'task') return r ? `#${id} ${r.title}` : `#${id}`;
    if (k === 'note') return r ? `“${r.title}”` : 'a note';
    return r ? `@${r.title}` : '@someone';
  });
}
