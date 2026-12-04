import { Component, DestroyRef, ElementRef, HostListener, ViewChild, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { DiscussionService } from '../../../core/services/discussion.service';
import { FacilityService } from '../../../core/services/facility.service';
import { TaskInput, TaskService } from '../../../core/services/task.service';
import {
  ChecklistItem, Member, PRIORITIES, PRIORITY_RANK, Priority, Task, TaskStatus, Thread,
  apiError, displayName, hasRole, initials, labelHue,
} from '../../../core/models/models';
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
  priority: Priority;
  labels: string[];
  checklist: ChecklistItem[];
  assignee: number | null;
  due_date: string;
  estimated_minutes: number | null;
}

@Component({
  selector: 'app-task-board',
  standalone: true,
  imports: [FormsModule, DatePipe, RouterLink, IconComponent, AutofocusDirective],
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
          <select class="select select-sm filter" aria-label="Filter by priority"
                  [ngModel]="priorityFilter()" (ngModelChange)="priorityFilter.set($event)">
            <option value="">Any priority</option>
            @for (p of priorities; track p.value) { <option [value]="p.value">{{ p.label }}</option> }
          </select>
          @if (allLabels().length) {
            <select class="select select-sm filter" aria-label="Filter by label"
                    [ngModel]="labelFilter()" (ngModelChange)="labelFilter.set($event)">
              <option value="">Any label</option>
              @for (l of allLabels(); track l) { <option [value]="l">{{ l }}</option> }
            </select>
          }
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
                      @if (t.priority !== 'none') {
                        <app-icon name="flag" [size]="13" [class]="'prio-' + t.priority" />
                        <span class="sr-only">{{ priorityLabel(t.priority) }} priority</span>
                      }
                      <span class="task-id mono">#{{ t.id }}</span>
                      <span class="spacer"></span>
                      @if (t.due_date) {
                        <span class="badge" [class.badge-danger]="dueState(t) === 'overdue'" [class.badge-warning]="dueState(t) === 'today'">
                          <app-icon name="calendar" [size]="12" />
                          {{ dueState(t) === 'today' ? 'Today' : (t.due_date | date: 'MMM d') }}
                        </span>
                      }
                    </span>
                    <span class="task-title">{{ t.title }}</span>
                    @if (t.description) { <span class="task-desc">{{ t.description }}</span> }
                    @if (t.labels.length) {
                      <span class="task-labels">
                        @for (l of t.labels; track l) { <span class="label-chip" [class]="'hue-' + hue(l)">{{ l }}</span> }
                      </span>
                    }
                    <span class="task-foot">
                      @if (t.checklist.length) {
                        <span class="meta" [class.all-done]="checkedCount(t) === t.checklist.length">
                          <app-icon name="list-checks" [size]="12" /> {{ checkedCount(t) }}/{{ t.checklist.length }}
                        </span>
                      }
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
        <form class="modal modal-wide" role="dialog" aria-modal="true" aria-labelledby="task-modal-title"
              (click)="$event.stopPropagation()" (ngSubmit)="save()">
          <div class="modal-header">
            <h2 id="task-modal-title">
              @if (d.id) { <span class="mono subtle">#{{ d.id }}</span> Edit task } @else { New task }
            </h2>
            @if (d.id) {
              <button type="button" class="btn btn-ghost btn-icon btn-sm" (click)="copyLink(d.id)" aria-label="Copy link to this task" title="Copy link">
                <app-icon name="link" />
              </button>
            }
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
                <label class="label" for="t-priority">Priority</label>
                <select id="t-priority" class="select" name="priority" [(ngModel)]="d.priority">
                  @for (p of priorities; track p.value) { <option [value]="p.value">{{ p.label }}</option> }
                </select>
              </div>
              <div class="field">
                <label class="label" for="t-assignee">Assignee</label>
                <select id="t-assignee" class="select" name="assignee" [(ngModel)]="d.assignee">
                  <option [ngValue]="null">Unassigned</option>
                  @for (m of members(); track m.user.id) {
                    <option [ngValue]="m.user.id">{{ name(m.user) }}{{ m.user.id === me()?.id ? ' (you)' : '' }}</option>
                  }
                </select>
              </div>
            </div>
            <div class="field-row">
              <div class="field">
                <label class="label" for="t-due">Due date</label>
                <input id="t-due" class="input" type="date" name="due" [(ngModel)]="d.due_date" />
              </div>
              <div class="field">
                <label class="label" for="t-est">Estimate (minutes)</label>
                <input id="t-est" class="input" type="number" min="0" step="15" name="est"
                       [(ngModel)]="d.estimated_minutes" placeholder="e.g. 90" aria-describedby="t-est-hint" />
                <span id="t-est-hint" class="hint">
                  @if (d.estimated_minutes) { About {{ formatMinutes(d.estimated_minutes) }}. } @else { Optional. }
                </span>
              </div>
            </div>

            <!-- Labels -->
            <div class="field">
              <label class="label" for="t-label">Labels</label>
              <div class="labels-box">
                @for (l of d.labels; track l) {
                  <span class="label-chip" [class]="'hue-' + hue(l)">
                    {{ l }}
                    <button type="button" class="chip-x" (click)="removeLabel(d, l)" [attr.aria-label]="'Remove label ' + l">
                      <app-icon name="x" [size]="11" />
                    </button>
                  </span>
                }
                @if (d.labels.length < 10) {
                  <input id="t-label" class="label-input" name="newLabel" list="label-options" maxlength="30"
                         [(ngModel)]="newLabel" (keydown)="onLabelKey($event, d)" (blur)="addLabel(d)"
                         [placeholder]="d.labels.length ? 'Add…' : 'e.g. bug, frontend'" autocomplete="off" />
                  <datalist id="label-options">
                    @for (l of allLabels(); track l) { @if (!d.labels.includes(l)) { <option [value]="l"></option> } }
                  </datalist>
                }
              </div>
              <span class="hint">Press Enter or comma to add.</span>
            </div>

            <!-- Checklist -->
            <div class="field">
              <span class="label" id="t-check-label">
                Checklist
                @if (d.checklist.length) {
                  <span class="subtle">· {{ draftDone(d) }}/{{ d.checklist.length }}</span>
                }
              </span>
              @if (d.checklist.length) {
                <div class="progress" role="progressbar" [attr.aria-valuenow]="draftDone(d)" aria-valuemin="0"
                     [attr.aria-valuemax]="d.checklist.length" aria-labelledby="t-check-label">
                  <span [style.width.%]="(draftDone(d) / d.checklist.length) * 100"></span>
                </div>
              }
              <ul class="checklist" aria-labelledby="t-check-label">
                @for (item of d.checklist; track item; let i = $index) {
                  <li>
                    <label class="check">
                      <input type="checkbox" [name]="'chk' + i" [(ngModel)]="item.done" />
                      <span [class.struck]="item.done">{{ item.text }}</span>
                    </label>
                    <button type="button" class="btn btn-ghost btn-icon btn-xs" (click)="removeItem(d, i)" [attr.aria-label]="'Remove ' + item.text">
                      <app-icon name="x" [size]="13" />
                    </button>
                  </li>
                }
              </ul>
              @if (d.checklist.length < 50) {
                <div class="add-item">
                  <input class="input input-sm" name="newItem" [(ngModel)]="newItem" maxlength="300"
                         placeholder="Add an item and press Enter" aria-label="New checklist item"
                         (keydown.enter)="$event.preventDefault(); addItem(d)" />
                  <button type="button" class="btn btn-sm" (click)="addItem(d)" [disabled]="!newItem.trim()">Add</button>
                </div>
              }
            </div>

            @if (editing(); as t) {
              <div class="discussed">
                <div class="discussed-head">
                  <span class="label"><app-icon name="messages" [size]="14" /> Discussions</span>
                  <button type="button" class="btn btn-sm" (click)="discuss(t)">
                    <app-icon name="plus" [size]="14" /> Start a discussion
                  </button>
                </div>
                @if (threads().length) {
                  <ul class="thread-links">
                    @for (th of threads(); track th.id) {
                      <li>
                        <a [routerLink]="['/discussions', th.id]">{{ th.title }}</a>
                        <span class="hint">{{ th.reply_count }} {{ th.reply_count === 1 ? 'reply' : 'replies' }} · {{ th.last_activity_at | date: 'MMM d' }}</span>
                      </li>
                    }
                  </ul>
                } @else {
                  <p class="hint">Not mentioned in any discussion yet. Tag it in a message with <span class="mono">#{{ t.id }}</span>.</p>
                }
              </div>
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
    .search { width: 200px; }
    .search .input { padding-right: 30px; }
    .filter { width: auto; min-width: 120px; }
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
    .task-top { display: flex; align-items: center; gap: 6px; min-height: 22px; }
    .task-id { color: var(--text-3); font-size: 11.5px; }
    .task-title { font-weight: 600; font-size: var(--text-base); line-height: 1.4; overflow-wrap: anywhere; }
    .task-desc {
      color: var(--text-2); font-size: var(--text-sm); overflow-wrap: anywhere;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    }
    .task-labels { display: flex; flex-wrap: wrap; gap: 4px; }
    .task-foot { display: flex; align-items: center; gap: 10px; min-height: 22px; }
    .meta { display: inline-flex; align-items: center; gap: 4px; font-size: var(--text-xs); color: var(--text-3); }
    .meta.all-done { color: var(--success); }
    .legacy { font-style: italic; }
    .spacer { flex: 1; }
    .col-empty {
      display: flex; align-items: center; justify-content: center; gap: 6px; width: 100%;
      padding: 18px 8px; border: 1px dashed var(--border-strong); border-radius: var(--radius);
      background: transparent; color: var(--text-3); font-size: var(--text-sm); font-weight: 500;
    }
    .col-empty:hover { color: var(--primary); border-color: var(--primary); background: var(--surface); }

    .modal-wide { max-width: 640px; }
    .modal-header h2 { flex: 1; }
    .status-seg { width: 100%; }
    .status-seg button { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 32px; }

    .labels-box {
      display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-height: 38px; padding: 6px 8px;
      border: 1px solid var(--border-strong); border-radius: var(--radius); background: var(--surface);
    }
    .labels-box:focus-within { border-color: var(--primary); box-shadow: 0 0 0 3px var(--ring); }
    .label-input { flex: 1; min-width: 120px; border: 0; outline: none; background: transparent; font-size: var(--text-sm); height: 24px; }
    .chip-x { display: inline-flex; border: 0; background: transparent; padding: 0; color: inherit; opacity: 0.6; cursor: pointer; }
    .chip-x:hover { opacity: 1; }

    .progress { height: 4px; border-radius: 999px; background: var(--surface-2); overflow: hidden; margin-bottom: 6px; }
    .progress span { display: block; height: 100%; background: var(--success); transition: width var(--dur) var(--ease-out); }
    .checklist { list-style: none; margin: 0 0 6px; padding: 0; display: flex; flex-direction: column; gap: 2px; }
    .checklist li { display: flex; align-items: center; gap: 6px; padding: 2px 4px; border-radius: 6px; }
    .checklist li:hover { background: var(--surface-2); }
    .check { display: flex; align-items: flex-start; gap: 8px; flex: 1; font-size: var(--text-sm); cursor: pointer; padding: 4px 0; }
    .check input { margin-top: 3px; accent-color: var(--primary); width: 15px; height: 15px; flex-shrink: 0; }
    .struck { text-decoration: line-through; color: var(--text-3); }
    .btn-xs { width: 24px; height: 24px; padding: 0; }
    .add-item { display: flex; gap: 6px; }
    .add-item .input { flex: 1; }

    .discussed { border-top: 1px solid var(--border); padding-top: 14px; margin-top: 4px; }
    .discussed-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
    .discussed-head .label { display: inline-flex; align-items: center; gap: 6px; margin: 0; }
    .thread-links { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
    .thread-links li { display: flex; justify-content: space-between; gap: 8px; font-size: var(--text-sm); }
    .thread-links a { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .thread-links .hint { white-space: nowrap; }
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
      .filter { flex: 1; }
      .toolbar .segmented { flex: 1; }
      .toolbar .segmented button { flex: 1; }
      .kbd { display: none; }
    }
  `],
})
export class TaskBoardComponent {
  private taskService = inject(TaskService);
  private facilities = inject(FacilityService);
  private discussions = inject(DiscussionService);
  private auth = inject(AuthService);
  private toast = inject(ToastService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);

  @ViewChild('searchBox') searchBox?: ElementRef<HTMLInputElement>;

  readonly columns: Column[] = [
    { status: 'todo', label: 'To do', icon: 'circle' },
    { status: 'in_progress', label: 'In progress', icon: 'circle-half' },
    { status: 'done', label: 'Done', icon: 'circle-check' },
  ];
  readonly priorities = PRIORITIES;

  me = this.auth.user;
  tasks = signal<Task[]>([]);
  members = signal<Member[]>([]);
  loading = signal(true);
  loadError = signal('');
  query = signal('');
  assigneeFilter = signal<AssigneeFilter>('all');
  priorityFilter = signal<Priority | ''>('');
  labelFilter = signal('');

  draft = signal<Draft | null>(null);
  editing = signal<Task | null>(null);
  saving = signal(false);
  saveError = signal('');
  confirmDelete = signal(false);
  threads = signal<Thread[]>([]);
  newLabel = '';
  newItem = '';

  /** Task id from ?task=, opened once the tasks have loaded. */
  private linkedTask = signal<number | null>(null);

  dragging = signal<Task | null>(null);
  dragOver = signal<TaskStatus | null>(null);

  allLabels = computed(() => [...new Set(this.tasks().flatMap((t) => t.labels))].sort());

  private filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    const f = this.assigneeFilter();
    const p = this.priorityFilter();
    const l = this.labelFilter();
    const myId = this.me()?.id;
    return this.tasks().filter((t) => {
      if (f === 'mine' && t.assignee !== myId) return false;
      if (f === 'none' && t.assignee !== null) return false;
      if (p && t.priority !== p) return false;
      if (l && !t.labels.includes(l)) return false;
      if (!q) return true;
      return t.title.toLowerCase().includes(q) || t.description.toLowerCase().includes(q)
        || t.labels.some((x) => x.includes(q)) || `#${t.id}` === q;
    });
  });

  byStatus = computed(() => {
    const groups: Record<TaskStatus, Task[]> = { todo: [], in_progress: [], done: [] };
    for (const t of this.filtered()) groups[t.status].push(t);
    const due = (t: Task) => (t.due_date ? new Date(t.due_date).getTime() : Infinity);
    // Most urgent first, then the earliest due date.
    const open = (a: Task, b: Task) =>
      PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority] || due(a) - due(b) || b.id - a.id;
    groups.todo.sort(open);
    groups.in_progress.sort(open);
    groups.done.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
    return groups;
  });
  openCount = computed(() => this.tasks().filter((t) => t.status !== 'done').length);
  doneCount = computed(() => this.tasks().filter((t) => t.status === 'done').length);

  constructor() {
    // Reload whenever the selected workspace changes.
    effect(() => {
      const id = this.facilities.currentId();
      if (id) untracked(() => this.load());
    });

    // Deep link: /tasks?task=12 opens that task.
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const id = Number(params.get('task')) || null;
      if (id && this.draft()?.id !== id) this.linkedTask.set(id);
      if (!id && this.draft()?.id) { this.draft.set(null); this.editing.set(null); }
    });
    effect(() => {
      const id = this.linkedTask();
      if (!id || this.loading()) return;
      untracked(() => {
        this.linkedTask.set(null);
        const t = this.tasks().find((x) => x.id === id);
        if (t) this.openEdit(t);
        else {
          this.toast.error(`Task #${id} isn't in this workspace.`);
          this.setTaskParam(null);
        }
      });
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
    this.resetModal();
    this.draft.set({
      id: null, title: '', description: '', status, priority: 'none', labels: [], checklist: [],
      assignee: null, due_date: '', estimated_minutes: null,
    });
  }

  openEdit(t: Task) {
    this.editing.set(t);
    this.resetModal();
    this.draft.set({
      id: t.id, title: t.title, description: t.description, status: t.status, priority: t.priority,
      labels: [...t.labels], checklist: t.checklist.map((c) => ({ ...c })),
      assignee: t.assignee, due_date: t.due_date ?? '', estimated_minutes: t.estimated_minutes,
    });
    this.setTaskParam(t.id);
    const fid = this.facilities.selectedId();
    if (fid) {
      this.discussions.list(fid, { mentions: `task:${t.id}` }).subscribe({
        next: (list) => { if (this.editing()?.id === t.id) this.threads.set(list); },
        error: () => {},
      });
    }
  }

  private resetModal() {
    this.saveError.set('');
    this.confirmDelete.set(false);
    this.threads.set([]);
    this.newLabel = '';
    this.newItem = '';
  }

  closeModal() {
    const wasLinked = !!this.draft()?.id;
    this.draft.set(null);
    this.editing.set(null);
    if (wasLinked) this.setTaskParam(null);
  }

  private setTaskParam(id: number | null) {
    this.router.navigate([], { relativeTo: this.route, queryParams: { task: id }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  save() {
    const d = this.draft();
    if (!d || !d.title.trim()) return;
    this.addLabel(d);
    if (this.newItem.trim()) this.addItem(d);
    const body: TaskInput = {
      title: d.title.trim(), description: d.description.trim(), status: d.status, assignee: d.assignee,
      priority: d.priority, labels: d.labels, checklist: d.checklist,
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

  discuss(t: Task) {
    this.draft.set(null);
    this.editing.set(null);
    this.router.navigate(['/discussions'], { queryParams: { new: 1, tag: `task:${t.id}` } });
  }

  copyLink(id: number) {
    const url = `${location.origin}/tasks?task=${id}`;
    navigator.clipboard?.writeText(url).then(
      () => this.toast.show('Link copied'),
      () => this.toast.error('Could not copy the link.'),
    );
  }

  // ── Labels and checklist ─────────────────────────────────
  onLabelKey(e: KeyboardEvent, d: Draft) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      this.addLabel(d);
    } else if (e.key === 'Backspace' && !this.newLabel && d.labels.length) {
      d.labels.pop();
    }
  }

  addLabel(d: Draft) {
    const v = this.newLabel.replace(/,/g, ' ').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 30);
    this.newLabel = '';
    if (v && !d.labels.includes(v) && d.labels.length < 10) d.labels.push(v);
  }

  removeLabel(d: Draft, l: string) { d.labels = d.labels.filter((x) => x !== l); }

  addItem(d: Draft) {
    const text = this.newItem.trim();
    if (!text || d.checklist.length >= 50) return;
    d.checklist.push({ text, done: false });
    this.newItem = '';
  }

  removeItem(d: Draft, i: number) { d.checklist.splice(i, 1); }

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
  hue = labelHue;

  priorityLabel(p: Priority) { return PRIORITIES.find((x) => x.value === p)?.label ?? ''; }
  checkedCount(t: Task) { return t.checklist.filter((c) => c.done).length; }
  draftDone(d: Draft) { return d.checklist.filter((c) => c.done).length; }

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
    if (this.query() || this.assigneeFilter() !== 'all' || this.priorityFilter() || this.labelFilter()) return 'No matching tasks';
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
