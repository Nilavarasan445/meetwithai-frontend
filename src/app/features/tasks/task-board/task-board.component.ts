import { Component, ElementRef, HostListener, ViewChild, computed, effect, inject, signal, untracked } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../../core/services/auth.service';
import { FacilityService } from '../../../core/services/facility.service';
import { TaskInput, TaskService } from '../../../core/services/task.service';
import { Member, Task, TaskStatus, apiError, displayName, hasRole, initials } from '../../../core/models/models';
import { AutofocusDirective } from '../../../shared/autofocus.directive';
import { IconComponent } from '../../../shared/icon.component';
import { ToastService } from '../../../shared/toast';

interface Column { status: TaskStatus; label: string; icon: string; }
type AssigneeFilter = 'all' | 'mine' | 'none';

interface Draft {
  id: number | null;
  title: string;
  description: string;
  status: TaskStatus;
  assignee: number | null;
  due_date: string;
  estimated_minutes: number | null;
}

@Component({
  selector: 'app-task-board',
  standalone: true,
  imports: [FormsModule, DatePipe, IconComponent, AutofocusDirective],
  template: `
    <div class="page board-page">
      <div class="page-header">
        <div>
          <h1>Board</h1>
          <p>{{ openCount() }} open · {{ doneCount() }} done</p>
        </div>
        <div class="toolbar">
          <div class="input-icon search">
            <app-icon name="search" />
            <input #searchBox class="input input-sm" type="search" placeholder="Search tasks" aria-label="Search tasks"
                   [ngModel]="query()" (ngModelChange)="query.set($event)" />
            <kbd class="kbd" aria-hidden="true">/</kbd>
          </div>
          <div class="segmented" role="group" aria-label="Filter by assignee">
            <button [attr.aria-pressed]="assigneeFilter() === 'all'" (click)="assigneeFilter.set('all')">All</button>
            <button [attr.aria-pressed]="assigneeFilter() === 'mine'" (click)="assigneeFilter.set('mine')">Mine</button>
            <button [attr.aria-pressed]="assigneeFilter() === 'none'" (click)="assigneeFilter.set('none')">Unassigned</button>
          </div>
          <button class="btn btn-primary" (click)="openNew('todo')" title="New task (C)">
            <app-icon name="plus" /> New task
          </button>
        </div>
      </div>

      @if (loadError()) {
        <div class="alert alert-error" role="alert">
          <app-icon name="alert" /> {{ loadError() }}
          <button class="btn btn-sm retry" (click)="load()">Retry</button>
        </div>
      }

      <div class="columns">
        @for (col of columns; track col.status) {
          <section class="column" [class.drop-target]="dragOver() === col.status"
                   (dragover)="onDragOver($event, col.status)" (dragleave)="onDragLeave(col.status)"
                   (drop)="onDrop($event, col.status)" [attr.aria-labelledby]="'col-' + col.status">
            <header class="col-head">
              <app-icon [name]="col.icon" [class]="'st-' + col.status" />
              <h2 [id]="'col-' + col.status">{{ col.label }}</h2>
              <span class="col-count">{{ byStatus()[col.status].length }}</span>
              <button class="btn btn-ghost btn-icon btn-sm add" (click)="openNew(col.status)" [attr.aria-label]="'Add task to ' + col.label">
                <app-icon name="plus" />
              </button>
            </header>

            <div class="cards">
              @if (loading()) {
                @for (i of [1, 2]; track i) { <div class="skeleton sk"></div> }
              } @else {
                @for (t of byStatus()[col.status]; track t.id) {
                  <button class="task card" draggable="true" (click)="openEdit(t)"
                          (dragstart)="onDragStart($event, t)" (dragend)="dragging.set(null); dragOver.set(null)"
                          [class.dragging]="dragging()?.id === t.id" [class.is-done]="t.status === 'done'">
                    <span class="task-top">
                      <span class="task-id mono">#{{ t.id }}</span>
                      @if (t.due_date) {
                        <span class="badge" [class.badge-danger]="dueState(t) === 'overdue'" [class.badge-warning]="dueState(t) === 'today'">
                          <app-icon name="calendar" [size]="12" />
                          {{ dueState(t) === 'today' ? 'Today' : (t.due_date | date: 'MMM d') }}
                        </span>
                      }
                    </span>
                    <span class="task-title">{{ t.title }}</span>
                    @if (t.description) { <span class="task-desc">{{ t.description }}</span> }
                    <span class="task-foot">
                      @if (t.estimated_minutes) {
                        <span class="meta"><app-icon name="clock" [size]="12" /> {{ formatMinutes(t.estimated_minutes) }}</span>
                      }
                      <span class="spacer"></span>
                      @if (t.assignee_detail) {
                        <span class="avatar avatar-sm" [title]="name(t.assignee_detail)">{{ ini(t.assignee_detail) }}</span>
                        <span class="sr-only">Assigned to {{ name(t.assignee_detail) }}</span>
                      } @else if (t.assigned_to) {
                        <span class="meta legacy" title="Old free-text assignee">{{ t.assigned_to }}</span>
                      }
                    </span>
                  </button>
                } @empty {
                  <button class="col-empty" (click)="openNew(col.status)">
                    <app-icon name="plus" [size]="14" /> {{ emptyText(col.status) }}
                  </button>
                }
              }
            </div>
          </section>
        }
      </div>
    </div>

    <!-- Create / edit task -->
    @if (draft(); as d) {
      <div class="overlay" (click)="closeModal()">
        <form class="modal" role="dialog" aria-modal="true" aria-labelledby="task-modal-title"
              (click)="$event.stopPropagation()" (ngSubmit)="save()">
          <div class="modal-header">
            <h2 id="task-modal-title">
              @if (d.id) { <span class="mono subtle">#{{ d.id }}</span> Edit task } @else { New task }
            </h2>
            <button type="button" class="btn btn-ghost btn-icon btn-sm" (click)="closeModal()" aria-label="Close">
              <app-icon name="x" />
            </button>
          </div>
          <div class="modal-body">
            @if (saveError()) {
              <div class="alert alert-error" role="alert"><app-icon name="alert" /> {{ saveError() }}</div>
            }
            <div class="field">
              <label class="label" for="t-title">Title <span class="req">*</span></label>
              <input id="t-title" class="input" name="title" [(ngModel)]="d.title" maxlength="255" required appAutofocus
                     placeholder="e.g. Fix token refresh on 401" />
            </div>
            <div class="field">
              <label class="label" for="t-desc">Description</label>
              <textarea id="t-desc" class="textarea" name="description" [(ngModel)]="d.description" rows="4"
                        placeholder="Context, steps to reproduce, links…"></textarea>
            </div>
            <div class="field">
              <span class="label" id="t-status-label">Status</span>
              <div class="segmented status-seg" role="group" aria-labelledby="t-status-label">
                @for (col of columns; track col.status) {
                  <button type="button" [attr.aria-pressed]="d.status === col.status" (click)="d.status = col.status">
                    <app-icon [name]="col.icon" [size]="14" [class]="'st-' + col.status" /> {{ col.label }}
                  </button>
                }
              </div>
            </div>
            <div class="field-row">
              <div class="field">
                <label class="label" for="t-assignee">Assignee</label>
                <select id="t-assignee" class="select" name="assignee" [(ngModel)]="d.assignee">
                  <option [ngValue]="null">Unassigned</option>
                  @for (m of members(); track m.user.id) {
                    <option [ngValue]="m.user.id">{{ name(m.user) }}{{ m.user.id === me()?.id ? ' (you)' : '' }}</option>
                  }
                </select>
              </div>
              <div class="field">
                <label class="label" for="t-due">Due date</label>
                <input id="t-due" class="input" type="date" name="due" [(ngModel)]="d.due_date" />
              </div>
            </div>
            <div class="field">
              <label class="label" for="t-est">Estimate (minutes)</label>
              <input id="t-est" class="input est" type="number" min="0" step="15" name="est"
                     [(ngModel)]="d.estimated_minutes" placeholder="e.g. 90" aria-describedby="t-est-hint" />
              <span id="t-est-hint" class="hint">
                @if (d.estimated_minutes) { About {{ formatMinutes(d.estimated_minutes) }}. } @else { Optional. }
              </span>
            </div>
            @if (editing(); as t) {
              <p class="created hint">Created by {{ name(t.created_by) }} · {{ t.created_at | date: 'MMM d, y' }}</p>
            }
          </div>
          <div class="modal-footer">
            @if (editing(); as t) {
              @if (canDelete(t)) {
                @if (confirmDelete()) {
                  <span class="confirm">Delete this task?</span>
                  <button type="button" class="btn btn-danger btn-sm" (click)="remove(t)">Delete</button>
                  <button type="button" class="btn btn-sm" (click)="confirmDelete.set(false)">Keep</button>
                } @else {
                  <button type="button" class="btn btn-danger-ghost btn-sm" (click)="confirmDelete.set(true)">
                    <app-icon name="trash" /> Delete
                  </button>
                }
              }
            }
            <span class="spacer"></span>
            <button type="button" class="btn" (click)="closeModal()">Cancel</button>
            <button type="submit" class="btn btn-primary" [disabled]="saving() || !d.title.trim()">
              @if (saving()) { <span class="spinner"></span> } {{ d.id ? 'Save changes' : 'Create task' }}
            </button>
          </div>
        </form>
      </div>
    }
  `,
  styles: [`
    .board-page { max-width: 1440px; }
    .search { width: 220px; }
    .search .input { padding-right: 30px; }
    .kbd {
      position: absolute; right: 8px; top: 50%; transform: translateY(-50%);
      font-family: var(--font-mono); font-size: 11px; color: var(--text-3);
      border: 1px solid var(--border); border-radius: 4px; padding: 0 5px; line-height: 18px; background: var(--surface-2);
    }
    .retry { margin-left: auto; }
    .alert { margin-bottom: 16px; }

    .columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; align-items: start; }
    .column {
      background: var(--surface-2); border: 1px solid var(--border); border-radius: var(--radius-lg);
      padding: 10px; min-height: 240px; transition: background var(--dur-fast), border-color var(--dur-fast);
    }
    .column.drop-target { background: var(--primary-soft); border-color: var(--primary); border-style: dashed; }
    .col-head { display: flex; align-items: center; gap: 8px; padding: 2px 4px 10px; }
    .col-head h2 { font-size: var(--text-sm); font-weight: 650; }
    .col-count {
      font-size: 11px; font-weight: 600; color: var(--text-2); background: var(--surface);
      border: 1px solid var(--border); border-radius: 999px; padding: 0 7px; line-height: 18px;
    }
    .add { margin-left: auto; }
    .st-todo { color: var(--text-3); }
    .st-in_progress { color: #d97706; }
    .st-done { color: var(--success); }

    .cards { display: flex; flex-direction: column; gap: 8px; }
    .sk { height: 84px; border-radius: var(--radius); }
    .task {
      display: flex; flex-direction: column; gap: 6px; width: 100%; padding: 12px;
      text-align: left; border-radius: var(--radius); cursor: grab;
      transition: border-color var(--dur-fast), box-shadow var(--dur-fast), opacity var(--dur-fast);
    }
    .task:hover { border-color: var(--border-strong); box-shadow: var(--shadow); }
    .task:active { cursor: grabbing; }
    .task.dragging { opacity: 0.45; }
    .task.is-done .task-title { color: var(--text-2); text-decoration: line-through; text-decoration-color: var(--border-strong); }
    .task-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .task-id { color: var(--text-3); font-size: 11.5px; }
    .task-title { font-weight: 600; font-size: var(--text-base); line-height: 1.4; overflow-wrap: anywhere; }
    .task-desc {
      color: var(--text-2); font-size: var(--text-sm); overflow-wrap: anywhere;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    }
    .task-foot { display: flex; align-items: center; gap: 8px; min-height: 22px; }
    .meta { display: inline-flex; align-items: center; gap: 4px; font-size: var(--text-xs); color: var(--text-3); }
    .legacy { font-style: italic; }
    .spacer { flex: 1; }
    .col-empty {
      display: flex; align-items: center; justify-content: center; gap: 6px; width: 100%;
      padding: 18px 8px; border: 1px dashed var(--border-strong); border-radius: var(--radius);
      background: transparent; color: var(--text-3); font-size: var(--text-sm); font-weight: 500;
    }
    .col-empty:hover { color: var(--primary); border-color: var(--primary); background: var(--surface); }

    .status-seg { width: 100%; }
    .status-seg button { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 32px; }
    .est { max-width: 200px; }
    .created { margin-top: 16px; }
    .confirm { font-size: var(--text-sm); font-weight: 600; color: var(--danger); }
    .modal-footer { flex-wrap: wrap; }

    @media (max-width: 1023px) {
      .columns { grid-template-columns: 1fr; }
      .column { min-height: 0; }
    }
    @media (max-width: 640px) {
      .toolbar { width: 100%; }
      .search { width: 100%; }
      .toolbar .segmented { flex: 1; }
      .toolbar .segmented button { flex: 1; }
      .kbd { display: none; }
    }
  `],
})
export class TaskBoardComponent {
  private taskService = inject(TaskService);
  private facilities = inject(FacilityService);
  private auth = inject(AuthService);
  private toast = inject(ToastService);

  @ViewChild('searchBox') searchBox?: ElementRef<HTMLInputElement>;

  readonly columns: Column[] = [
    { status: 'todo', label: 'To do', icon: 'circle' },
    { status: 'in_progress', label: 'In progress', icon: 'circle-half' },
    { status: 'done', label: 'Done', icon: 'circle-check' },
  ];

  me = this.auth.user;
  tasks = signal<Task[]>([]);
  members = signal<Member[]>([]);
  loading = signal(true);
  loadError = signal('');
  query = signal('');
  assigneeFilter = signal<AssigneeFilter>('all');

  draft = signal<Draft | null>(null);
  editing = signal<Task | null>(null);
  saving = signal(false);
  saveError = signal('');
  confirmDelete = signal(false);

  dragging = signal<Task | null>(null);
  dragOver = signal<TaskStatus | null>(null);

  private filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    const f = this.assigneeFilter();
    const myId = this.me()?.id;
    return this.tasks().filter((t) => {
      if (f === 'mine' && t.assignee !== myId) return false;
      if (f === 'none' && t.assignee !== null) return false;
      if (!q) return true;
      return t.title.toLowerCase().includes(q) || t.description.toLowerCase().includes(q) || `#${t.id}` === q;
    });
  });

  byStatus = computed(() => {
    const groups: Record<TaskStatus, Task[]> = { todo: [], in_progress: [], done: [] };
    for (const t of this.filtered()) groups[t.status].push(t);
    const due = (t: Task) => (t.due_date ? new Date(t.due_date).getTime() : Infinity);
    groups.todo.sort((a, b) => due(a) - due(b) || b.id - a.id);
    groups.in_progress.sort((a, b) => due(a) - due(b) || b.id - a.id);
    groups.done.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
    return groups;
  });
  openCount = computed(() => this.tasks().filter((t) => t.status !== 'done').length);
  doneCount = computed(() => this.tasks().filter((t) => t.status === 'done').length);

  constructor() {
    // Reload whenever the selected workspace changes.
    effect(() => {
      const id = this.facilities.selectedFacility()?.id;
      if (id) untracked(() => this.load());
    });
  }

  load() {
    const id = this.facilities.selectedId();
    if (!id) return;
    this.loading.set(true);
    this.loadError.set('');
    this.taskService.list(id).subscribe({
      next: (t) => { this.tasks.set(t); this.loading.set(false); },
      error: (err) => { this.loadError.set(apiError(err, 'Could not load tasks.')); this.loading.set(false); },
    });
    this.facilities.members(id).subscribe({ next: (m) => this.members.set(m) });
  }

  // ── Modal ────────────────────────────────────────────────
  openNew(status: TaskStatus) {
    this.editing.set(null);
    this.saveError.set('');
    this.confirmDelete.set(false);
    this.draft.set({ id: null, title: '', description: '', status, assignee: null, due_date: '', estimated_minutes: null });
  }

  openEdit(t: Task) {
    this.editing.set(t);
    this.saveError.set('');
    this.confirmDelete.set(false);
    this.draft.set({
      id: t.id, title: t.title, description: t.description, status: t.status, assignee: t.assignee,
      due_date: t.due_date ?? '', estimated_minutes: t.estimated_minutes,
    });
  }

  closeModal() { this.draft.set(null); this.editing.set(null); }

  save() {
    const d = this.draft();
    if (!d || !d.title.trim()) return;
    const body: TaskInput = {
      title: d.title.trim(), description: d.description.trim(), status: d.status, assignee: d.assignee,
      due_date: d.due_date || null, estimated_minutes: d.estimated_minutes || null,
    };
    this.saving.set(true);
    const req = d.id
      ? this.taskService.update(d.id, body)
      : this.taskService.create({ ...body, facility: this.facilities.selectedId() });
    req.subscribe({
      next: (t) => {
        this.tasks.update((list) => (d.id ? list.map((x) => (x.id === t.id ? t : x)) : [t, ...list]));
        this.saving.set(false);
        this.closeModal();
        this.toast.show(d.id ? 'Task updated' : `Created #${t.id}`);
      },
      error: (err) => { this.saveError.set(apiError(err)); this.saving.set(false); },
    });
  }

  canDelete(t: Task) {
    return t.created_by?.id === this.me()?.id || hasRole(this.facilities.myRole(), 'admin');
  }

  remove(t: Task) {
    this.taskService.delete(t.id).subscribe({
      next: () => {
        this.tasks.update((list) => list.filter((x) => x.id !== t.id));
        this.closeModal();
        this.toast.show(`Deleted #${t.id}`);
      },
      error: (err) => this.saveError.set(apiError(err)),
    });
  }

  // ── Drag and drop (the status field in the modal is the keyboard alternative) ──
  onDragStart(e: DragEvent, t: Task) {
    this.dragging.set(t);
    e.dataTransfer?.setData('text/plain', String(t.id));
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
  }

  onDragOver(e: DragEvent, status: TaskStatus) {
    if (!this.dragging()) return;
    e.preventDefault();
    this.dragOver.set(status);
  }

  onDragLeave(status: TaskStatus) {
    if (this.dragOver() === status) this.dragOver.set(null);
  }

  onDrop(e: DragEvent, status: TaskStatus) {
    e.preventDefault();
    const t = this.dragging();
    this.dragging.set(null);
    this.dragOver.set(null);
    if (!t || t.status === status) return;
    const previous = t.status;
    this.setStatusLocally(t.id, status);
    this.taskService.update(t.id, { status }).subscribe({
      next: (updated) => this.tasks.update((list) => list.map((x) => (x.id === updated.id ? updated : x))),
      error: (err) => {
        this.setStatusLocally(t.id, previous);
        this.toast.error(apiError(err, 'Could not move the task.'));
      },
    });
  }

  private setStatusLocally(id: number, status: TaskStatus) {
    this.tasks.update((list) => list.map((x) => (x.id === id ? { ...x, status } : x)));
  }

  // ── Helpers ──────────────────────────────────────────────
  name = displayName;
  ini = initials;

  dueState(t: Task): 'overdue' | 'today' | 'later' {
    if (!t.due_date || t.status === 'done') return 'later';
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    if (t.due_date < today) return 'overdue';
    return t.due_date === today ? 'today' : 'later';
  }

  formatMinutes(m: number): string {
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r ? `${h}h ${r}m` : `${h}h`;
  }

  emptyText(s: TaskStatus) {
    if (this.query() || this.assigneeFilter() !== 'all') return 'No matching tasks';
    return s === 'todo' ? 'Add a task' : s === 'in_progress' ? 'Nothing in progress' : 'Nothing done yet';
  }

  @HostListener('document:keydown.escape')
  onEscape() { if (this.draft()) this.closeModal(); }

  /** Shortcuts: C = new task, / = search. Ignored while typing. */
  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent) {
    const el = e.target as HTMLElement;
    if (this.draft() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (el.closest('input, textarea, select, [contenteditable]')) return;
    if (e.key === 'c') { e.preventDefault(); this.openNew('todo'); }
    if (e.key === '/') { e.preventDefault(); this.searchBox?.nativeElement.focus(); }
  }
}
