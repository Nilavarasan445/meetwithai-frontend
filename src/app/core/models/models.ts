export interface User {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  created_at: string;
}

export interface AuthTokens {
  access: string;
  refresh: string;
}

export interface AuthResponse {
  user: User;
  tokens: AuthTokens;
}

export type TaskStatus = 'todo' | 'in_progress' | 'done';

export interface Task {
  id: number;
  title: string;
  description: string;
  assigned_to: string;
  due_date: string | null;
  estimated_minutes: number | null;
  status: TaskStatus;
  created_at: string;
  updated_at: string;
  facility?: number;
}

export interface Note {
  id: string;
  content: string;
  created_at: string;
  updated_at: string;
  pinned: boolean;
  color: string;
}

export interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}
