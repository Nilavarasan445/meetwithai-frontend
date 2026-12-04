import { Component, DestroyRef, HostListener, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { DiscussionService } from '../../core/services/discussion.service';
import { FacilityService } from '../../core/services/facility.service';
import { NoteService } from '../../core/services/note.service';
import { TaskService } from '../../core/services/task.service';
import { Member, Note, NoteColor, Thread, apiError, displayName, initials, noteBody, noteTitle } from '../../core/models/models';
import { AutofocusDirective } from '../../shared/autofocus.directive';
import { IconComponent } from '../../shared/icon.component';
import { ToastService } from '../../shared/toast';

interface Editor {
  id: number | null;
  content: string;
  pinned: boolean;
  color: NoteColor;
  canEdit: boolean;
  author: Note['author_detail'] | null;
  updatedAt: string | null;
}

@Component({
  selector: 'app-notes',
  standalone: true,
  imports: [FormsModule, DatePipe, RouterLink, IconComponent, AutofocusDirective],
  template: `
    <div class="page">
      <div class="page-header">
        <div>
          <h1>Notes</h1>
          <p>Shared with everyone in {{ workspaceName() }}.</p>
        </div>
        <div class="toolbar">
          <div class="input-icon search">
            <app-icon name="search" />
            <input class="input input-sm" type="search" placeholder="Search notes" aria-label="Search notes"
                   [ngModel]="query()" (ngModelChange)="query.set($event)" />
          </div>
          <div class="segmented" role="group" aria-label="Filter notes">
            <button [attr.aria-pressed]="scope() === 'all'" (click)="scope.set('all')">All</button>
            <button [attr.aria-pressed]="scope() === 'mine'" (click)="scope.set('mine')">Mine</button>
          </div>
          <div class="new-wrap">
            <div class="split">
              <button class="btn btn-primary split-main" (click)="openNew()"><app-icon name="plus" /> New note</button>
              <button class="btn btn-primary split-more" (click)="templatesOpen.set(!templatesOpen()); $event.stopPropagation()"
                      aria-label="New note from a template" aria-haspopup="menu" [attr.aria-expanded]="templatesOpen()">
                <app-icon name="chevron-down" />
              </button>
            </div>
            @if (templatesOpen()) {
              <div class="menu templates" role="menu" (click)="$event.stopPropagation()">
                <div class="menu-label">Start from a template</div>
                @for (t of templates; track t.name) {
                  <button class="menu-item" role="menuitem" (click)="openNew(t.content)">
                    <app-icon name="file-text" [size]="15" />
                    <span class="tpl"><strong>{{ t.name }}</strong><span class="hint">{{ t.hint }}</span></span>
                  </button>
                }
              </div>
            }
          </div>
        </div>
      </div>

      @if (legacyCount()) {
        <div class="alert alert-info import" role="status">
          <app-icon name="download" />
          <span>You have {{ legacyCount() }} {{ legacyCount() === 1 ? 'note' : 'notes' }} saved only in this browser.
            Import {{ legacyCount() === 1 ? 'it' : 'them' }} into <strong>{{ workspaceName() }}</strong> so your team can see them.</span>
          <button class="btn btn-sm btn-primary" (click)="importLegacy()" [disabled]="importing()">
            @if (importing()) { <span class="spinner"></span> } Import
          </button>
        </div>
      }

      @if (loadError()) {
        <div class="alert alert-error" role="alert">
          <app-icon name="alert" /> {{ loadError() }}
          <button class="btn btn-sm retry" (click)="load()">Retry</button>
        </div>
      }

      @if (loading()) {
        <div class="grid">
          @for (i of [1, 2, 3, 4]; track i) { <div class="skeleton sk"></div> }
        </div>
      } @else if (!notes().length) {
        <div class="card empty">
          <div class="empty-icon"><app-icon name="note" [size]="22" /></div>
          <h3>No notes yet</h3>
          <p>Keep meeting notes, decisions and how-tos here. Any note can become a task in one click.</p>
          <button class="btn btn-primary" (click)="openNew()"><app-icon name="plus" /> New note</button>
        </div>
      } @else {
        @for (group of groups(); track group.label) {
          @if (group.items.length) {
            @if (groups()[0].items.length) { <h2 class="group-label">{{ group.label }}</h2> }
            <div class="grid">
              @for (n of group.items; track n.id) {
                <button class="note card" [attr.data-color]="n.color" (click)="open(n)">
                  <span class="note-title">{{ title(n.content) }}</span>
                  @if (body(n.content); as b) { <span class="note-text">{{ b }}</span> } @else { <span class="note-text"></span> }
                  <span class="note-foot">
                    <span class="avatar avatar-sm" aria-hidden="true">{{ ini(n.author_detail) }}</span>
                    <span class="note-meta">{{ name(n.author_detail) }} · {{ n.updated_at | date: 'MMM d' }}</span>
                    @if (n.pinned) { <app-icon name="pin" [size]="13" label="Pinned" class="pin" /> }
                  </span>
                </button>
              }
            </div>
          }
        } @empty {}
        @if (!filtered().length) {
          <p class="no-match subtle">
            @if (query()) { No notes match “{{ query() }}”. } @else { You haven't written any notes here yet. }
          </p>
        }
      }
    </div>

    <!-- Editor -->
    @if (editor(); as e) {
      <div class="overlay" (click)="close()">
        <div class="modal editor" role="dialog" aria-modal="true" aria-label="Note editor" [attr.data-color]="e.color"
             (click)="$event.stopPropagation()">
          <div class="editor-bar">
            @if (e.canEdit) {
              <button class="btn btn-ghost btn-icon btn-sm" (click)="togglePin()" [attr.aria-pressed]="e.pinned"
                      [attr.aria-label]="e.pinned ? 'Unpin' : 'Pin'" [title]="e.pinned ? 'Unpin' : 'Pin to top'" [class.on]="e.pinned">
                <app-icon name="pin" />
              </button>
              <div class="colors" role="radiogroup" aria-label="Note colour">
                @for (c of colors; track c) {
                  <button class="swatch" role="radio" [attr.data-color]="c" [attr.aria-checked]="e.color === c"
                          [attr.aria-label]="c" (click)="setColor(c)"></button>
                }
              </div>
            } @else {
              <span class="badge">Read only · by {{ name(e.author) }}</span>
            }
            <span class="spacer"></span>
            <span class="save-state subtle" aria-live="polite">{{ saveState() }}</span>
            @if (e.id) {
              <button class="btn btn-ghost btn-icon btn-sm" (click)="copyLink(e.id)" aria-label="Copy link to this note" title="Copy link">
                <app-icon name="link" />
              </button>
            }
            <button class="btn btn-ghost btn-icon btn-sm" (click)="close()" aria-label="Close"><app-icon name="x" /></button>
          </div>

          <textarea class="editor-text" [(ngModel)]="e.content" (ngModelChange)="scheduleSave()" [readonly]="!e.canEdit"
                    placeholder="Start typing… the first line becomes the title." aria-label="Note text"
                    appAutofocus="end-of-first-line"></textarea>

          @if (e.id) {
            <div class="discussed">
              <app-icon name="messages" [size]="14" />
              @if (threads().length) {
                <span>Discussed in</span>
                @for (th of threads(); track th.id; let last = $last) {
                  <a [routerLink]="['/discussions', th.id]">{{ th.title }}</a>@if (!last) {<span>,</span>}
                }
              } @else {
                <span class="subtle">Not in any discussion yet.</span>
              }
            </div>
          }

          <div class="modal-footer">
            @if (e.id && e.canEdit) {
              @if (confirmDelete()) {
                <span class="confirm">Delete this note?</span>
                <button class="btn btn-danger btn-sm" (click)="remove()">Delete</button>
                <button class="btn btn-sm" (click)="confirmDelete.set(false)">Keep</button>
              } @else {
                <button class="btn btn-danger-ghost btn-sm" (click)="confirmDelete.set(true)"><app-icon name="trash" /> Delete</button>
              }
            }
            <span class="spacer"></span>
            @if (e.updatedAt) { <span class="hint">Edited {{ e.updatedAt | date: 'MMM d, h:mm a' }}</span> }
            @if (e.id) {
              <button class="btn btn-sm" (click)="discuss(e.id)"><app-icon name="messages" /> Discuss</button>
            }
            <button class="btn btn-sm" (click)="openConvert()" [disabled]="!e.content.trim()">
              <app-icon name="check-square" /> Convert to task
            </button>
          </div>
        </div>
      </div>
    }

    <!-- Convert to task -->
    @if (convert(); as c) {
      <div class="overlay" (click)="convert.set(null)">
        <form class="modal modal-sm" role="dialog" aria-modal="true" aria-labelledby="conv-title"
              (click)="$event.stopPropagation()" (ngSubmit)="createTask()">
          <div class="modal-header">
            <h2 id="conv-title">Create task from note</h2>
            <button type="button" class="btn btn-ghost btn-icon btn-sm" (click)="convert.set(null)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="modal-body">
            @if (convertError()) { <div class="alert alert-error" role="alert"><app-icon name="alert" /> {{ convertError() }}</div> }
            <div class="field">
              <label class="label" for="c-title">Title <span class="req">*</span></label>
              <input id="c-title" class="input" name="title" [(ngModel)]="c.title" maxlength="255" required appAutofocus />
            </div>
            <div class="field">
              <label class="label" for="c-desc">Description</label>
              <textarea id="c-desc" class="textarea" name="desc" [(ngModel)]="c.description" rows="4"></textarea>
            </div>
            <div class="field">
              <label class="label" for="c-assignee">Assignee</label>
              <select id="c-assignee" class="select" name="assignee" [(ngModel)]="c.assignee">
                <option [ngValue]="null">Unassigned</option>
                @for (m of members(); track m.user.id) { <option [ngValue]="m.user.id">{{ name(m.user) }}</option> }
              </select>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" (click)="convert.set(null)">Cancel</button>
            <button type="submit" class="btn btn-primary" [disabled]="converting() || !c.title.trim()">
              @if (converting()) { <span class="spinner"></span> } Create task
            </button>
          </div>
        </form>
      </div>
    }
  `,
  styles: [`
    .search { width: 220px; }
    .import, .alert-error { margin-bottom: 20px; align-items: center; }
    .import span { flex: 1; }
    .retry { margin-left: auto; }
    .group-label { font-size: var(--text-xs); font-weight: 700; color: var(--text-3); text-transform: uppercase; letter-spacing: 0.06em; margin: 8px 0 10px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 12px; margin-bottom: 24px; }
    .sk { height: 150px; border-radius: var(--radius-lg); }
    .no-match { text-align: center; padding: 32px; }

    .note {
      display: flex; flex-direction: column; gap: 12px; min-height: 140px; padding: 16px;
      text-align: left; transition: box-shadow var(--dur-fast), border-color var(--dur-fast), transform var(--dur-fast);
    }
    .note:hover { box-shadow: var(--shadow); border-color: var(--border-strong); }
    .note-title { font-weight: 650; font-size: var(--text-base); line-height: 1.4; overflow-wrap: anywhere; }
    .note-text {
      flex: 1; white-space: pre-wrap; overflow-wrap: anywhere; font-size: var(--text-sm); line-height: 1.6; color: var(--text);
      display: -webkit-box; -webkit-line-clamp: 6; color: var(--text-2); -webkit-box-orient: vertical; overflow: hidden;
    }
    .note-foot { display: flex; align-items: center; gap: 8px; }
    .note-meta { font-size: var(--text-xs); color: var(--text-3); flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pin { color: var(--primary); }

    [data-color='yellow'] { background: #fefce8; border-color: #fde68a; }
    [data-color='green'] { background: #f0fdf4; border-color: #bbf7d0; }
    [data-color='blue'] { background: #eff6ff; border-color: #bfdbfe; }
    [data-color='purple'] { background: #faf5ff; border-color: #e9d5ff; }
    [data-color='red'] { background: #fef2f2; border-color: #fecaca; }

    .editor { max-width: 720px; display: flex; flex-direction: column; overflow: hidden; }
    .editor-bar { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--border); }
    .editor-bar .on { color: var(--primary); background: var(--primary-soft); }
    .colors { display: flex; gap: 6px; padding-left: 4px; }
    .swatch {
      width: 20px; height: 20px; border-radius: 50%; border: 1px solid var(--border-strong); padding: 0;
      background: #fff; position: relative;
    }
    .swatch[data-color='yellow'] { background: #fde68a; }
    .swatch[data-color='green'] { background: #bbf7d0; }
    .swatch[data-color='blue'] { background: #bfdbfe; }
    .swatch[data-color='purple'] { background: #e9d5ff; }
    .swatch[data-color='red'] { background: #fecaca; }
    .swatch[aria-checked='true'] { box-shadow: 0 0 0 2px var(--surface), 0 0 0 4px var(--primary); }
    .spacer { flex: 1; }
    .save-state { font-size: var(--text-xs); }
    .editor-text {
      width: 100%; min-height: 320px; border: 0; resize: vertical; padding: 20px 24px;
      background: transparent; font-size: var(--text-md); line-height: 1.7; outline: none;
    }
    .editor-text[readonly] { color: var(--text-2); }
    .editor .modal-footer { background: transparent; flex-wrap: wrap; }
    .confirm { font-size: var(--text-sm); font-weight: 600; color: var(--danger); }
    .discussed {
      display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 10px 24px;
      border-top: 1px solid var(--border); font-size: var(--text-sm); color: var(--text-2);
    }
    .discussed a { font-weight: 600; }
    .new-wrap { position: relative; }
    .split { display: inline-flex; }
    .split-main { border-top-right-radius: 0; border-bottom-right-radius: 0; }
    .split-more { border-top-left-radius: 0; border-bottom-left-radius: 0; padding: 0 8px; border-left: 1px solid rgba(255,255,255,0.3); }
    .templates { right: 0; top: calc(100% + 6px); width: 280px; }
    .tpl { display: flex; flex-direction: column; gap: 1px; }
    .tpl .hint { font-weight: 400; }

    @media (max-width: 640px) {
      .toolbar, .search { width: 100%; }
      .search { flex: 1; }
    }
  `],
})
export class NotesComponent {
  private noteService = inject(NoteService);
  private taskService = inject(TaskService);
  private facilities = inject(FacilityService);
  private toast = inject(ToastService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private auth = inject(AuthService);
  private discussions = inject(DiscussionService);
  private destroyRef = inject(DestroyRef);

  readonly templates = TEMPLATES;
  readonly colors: NoteColor[] = ['default', 'yellow', 'green', 'blue', 'purple', 'red'];

  notes = signal<Note[]>([]);
  members = signal<Member[]>([]);
  loading = signal(true);
  loadError = signal('');
  query = signal('');
  scope = signal<'all' | 'mine'>('all');
  templatesOpen = signal(false);
  threads = signal<Thread[]>([]);
  /** Note id from ?note=, opened once the notes have loaded. */
  private linkedNote = signal<number | null>(null);
  legacyCount = signal(this.noteService.legacyNotes().length);
  importing = signal(false);

  editor = signal<Editor | null>(null);
  saveState = signal('');
  confirmDelete = signal(false);
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private inFlight = false;
  private pending: Editor | null = null;

  convert = signal<{ title: string; description: string; assignee: number | null } | null>(null);
  converting = signal(false);
  convertError = signal('');

  workspaceName = computed(() => this.facilities.selectedFacility()?.name ?? 'this workspace');
  filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    const myId = this.auth.user()?.id;
    return this.notes().filter((n) =>
      (this.scope() === 'all' || n.author === myId) && (!q || n.content.toLowerCase().includes(q)));
  });
  groups = computed(() => [
    { label: 'Pinned', items: this.filtered().filter((n) => n.pinned) },
    { label: 'Others', items: this.filtered().filter((n) => !n.pinned) },
  ]);

  constructor() {
    effect(() => {
      const id = this.facilities.currentId();
      if (id) untracked(() => this.load());
    });

    // Deep link: /notes?note=7 opens that note.
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const id = Number(params.get('note')) || null;
      if (id && this.editor()?.id !== id) this.linkedNote.set(id);
      if (!id && this.editor()?.id) this.close(false);
    });
    effect(() => {
      const id = this.linkedNote();
      if (!id || this.loading()) return;
      untracked(() => {
        this.linkedNote.set(null);
        const n = this.notes().find((x) => x.id === id);
        if (n) this.open(n);
        else {
          this.toast.error("That note isn't in this workspace.");
          this.setNoteParam(null);
        }
      });
    });
  }

  load() {
    const id = this.facilities.selectedId();
    if (!id) return;
    this.loading.set(true);
    this.loadError.set('');
    this.noteService.list(id).subscribe({
      next: (n) => { this.notes.set(n); this.loading.set(false); },
      error: (err) => { this.loadError.set(apiError(err, 'Could not load notes.')); this.loading.set(false); },
    });
    this.facilities.members(id).subscribe({ next: (m) => this.members.set(m) });
  }

  // ── Editor ───────────────────────────────────────────────
  openNew(content = '') {
    this.templatesOpen.set(false);
    this.confirmDelete.set(false);
    this.saveState.set('');
    this.threads.set([]);
    this.editor.set({ id: null, content, pinned: false, color: 'default', canEdit: true, author: null, updatedAt: null });
  }

  open(n: Note) {
    this.confirmDelete.set(false);
    this.saveState.set('');
    this.editor.set({
      id: n.id, content: n.content, pinned: n.pinned, color: n.color,
      canEdit: n.can_edit, author: n.author_detail, updatedAt: n.updated_at,
    });
    this.setNoteParam(n.id);
    this.loadThreads(n.id);
  }

  private loadThreads(noteId: number) {
    this.threads.set([]);
    const fid = this.facilities.selectedId();
    if (!fid) return;
    this.discussions.list(fid, { mentions: `note:${noteId}` }).subscribe({
      next: (list) => { if (this.editor()?.id === noteId) this.threads.set(list); },
      error: () => {},
    });
  }

  private setNoteParam(id: number | null) {
    this.router.navigate([], { relativeTo: this.route, queryParams: { note: id }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  discuss(noteId: number) {
    this.close();
    this.router.navigate(['/discussions'], { queryParams: { new: 1, tag: `note:${noteId}` } });
  }

  copyLink(id: number) {
    navigator.clipboard?.writeText(`${location.origin}/notes?note=${id}`).then(
      () => this.toast.show('Link copied'),
      () => this.toast.error('Could not copy the link.'),
    );
  }

  scheduleSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveState.set('Unsaved changes');
    this.saveTimer = setTimeout(() => this.flush(), 800);
  }

  /**
   * Saves an editor's contents. New notes are only created once they have text.
   * Works on the editor object itself, so a save that finishes after the editor
   * was closed still catches up with the last keystrokes.
   */
  private flush(e: Editor | null = this.editor()) {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    if (!e || !e.canEdit) return;
    if (this.inFlight) { this.pending = e; return; }
    if (!e.id && !e.content.trim()) return;
    const body = { content: e.content, pinned: e.pinned, color: e.color };
    this.inFlight = true;
    this.saveState.set('Saving…');
    const req = e.id
      ? this.noteService.update(e.id, body)
      : this.noteService.create({ ...body, facility: this.facilities.selectedId()! });
    req.subscribe({
      next: (n) => {
        this.inFlight = false;
        e.id = n.id;
        e.updatedAt = n.updated_at;
        this.upsert(n);
        const changed = e.content !== n.content || e.pinned !== n.pinned || e.color !== n.color;
        const next = this.pending;
        this.pending = null;
        if (changed) this.flush(e);
        else if (next && next !== e) this.flush(next);
        else this.saveState.set('Saved');
      },
      error: (err) => {
        this.inFlight = false;
        this.pending = null;
        this.saveState.set('Not saved');
        this.toast.error(apiError(err, 'Could not save the note.'));
      },
    });
  }

  close(updateUrl = true) {
    const e = this.editor();
    if (e?.canEdit && this.saveState() && this.saveState() !== 'Saved') this.flush(e);
    this.editor.set(null);
    if (updateUrl && e?.id) this.setNoteParam(null);
  }

  togglePin() {
    const e = this.editor();
    if (!e) return;
    e.pinned = !e.pinned;
    this.flush(e);
  }

  setColor(c: NoteColor) {
    const e = this.editor();
    if (!e) return;
    e.color = c;
    this.flush(e);
  }

  remove() {
    const e = this.editor();
    if (!e?.id) return;
    const id = e.id;
    this.noteService.delete(id).subscribe({
      next: () => {
        this.notes.update((list) => list.filter((n) => n.id !== id));
        this.editor.set(null);
        this.setNoteParam(null);
        this.toast.show('Note deleted');
      },
      error: (err) => this.toast.error(apiError(err, 'Could not delete the note.')),
    });
  }

  private upsert(n: Note) {
    this.notes.update((list) => {
      const rest = list.filter((x) => x.id !== n.id);
      return [n, ...rest].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated_at.localeCompare(a.updated_at));
    });
  }

  // ── Convert to task ──────────────────────────────────────
  openConvert() {
    const e = this.editor();
    if (!e) return;
    const [first, ...rest] = e.content.trim().split('\n');
    this.convertError.set('');
    this.convert.set({ title: first.replace(/^#+\s*/, '').slice(0, 255), description: rest.join('\n').trim(), assignee: null });
  }

  createTask() {
    const c = this.convert();
    if (!c?.title.trim()) return;
    this.converting.set(true);
    this.taskService.create({
      title: c.title.trim(), description: c.description, assignee: c.assignee,
      status: 'todo', facility: this.facilities.selectedId(),
    }).subscribe({
      next: (t) => {
        this.converting.set(false);
        this.convert.set(null);
        this.toast.show(`Created task #${t.id}`, 'success', { label: 'View board', run: () => this.router.navigate(['/tasks']) });
      },
      error: (err) => { this.convertError.set(apiError(err)); this.converting.set(false); },
    });
  }

  // ── Import notes that were saved only in this browser ───
  /** One at a time; each note leaves browser storage as soon as it's on the server. */
  importLegacy() {
    const facility = this.facilities.selectedId();
    if (!facility) return;
    this.importing.set(true);
    let imported = 0;
    const next = () => {
      const [note, ...rest] = this.noteService.legacyNotes();
      if (!note) {
        this.noteService.clearLegacyNotes();
        this.legacyCount.set(0);
        this.importing.set(false);
        this.toast.show(`Imported ${imported} ${imported === 1 ? 'note' : 'notes'}`);
        return;
      }
      this.noteService.create({ facility, content: note.content, pinned: !!note.pinned }).subscribe({
        next: (n) => {
          imported++;
          this.noteService.setLegacyNotes(rest);
          this.legacyCount.set(rest.length);
          this.upsert(n);
          next();
        },
        error: (err) => {
          this.importing.set(false);
          this.toast.error(apiError(err, `Import stopped after ${imported}. The rest are still in this browser; try again.`));
        },
      });
    };
    next();
  }

  /** Escape closes the top-most dialog. */
  @HostListener('document:keydown.escape')
  onEscape() {
    if (this.templatesOpen()) this.templatesOpen.set(false);
    else if (this.convert()) this.convert.set(null);
    else if (this.editor()) this.close();
  }

  @HostListener('document:click')
  onDocClick() { this.templatesOpen.set(false); }

  name = displayName;
  ini = initials;
  title = noteTitle;
  body = noteBody;
}

const TEMPLATES: { name: string; hint: string; content: string }[] = [
  {
    name: 'Meeting notes', hint: 'Attendees, agenda, decisions, actions',
    content: 'Meeting: \n\nAttendees:\n- \n\nAgenda:\n1. \n\nNotes:\n- \n\nDecisions:\n- \n\nAction items:\n- [ ] ',
  },
  {
    name: 'Bug report', hint: 'Steps, expected vs actual, environment',
    content: 'Bug: \n\nSteps to reproduce:\n1. \n2. \n\nExpected:\n\nActual:\n\nEnvironment (browser, OS, version):\n\nLogs / screenshots:\n',
  },
  {
    name: 'Decision record', hint: 'Context, options, decision, consequences',
    content: 'Decision: \n\nStatus: proposed\n\nContext:\n\nOptions considered:\n1. \n2. \n\nDecision:\n\nConsequences:\n',
  },
  {
    name: 'Daily standup', hint: 'Yesterday, today, blockers',
    content: 'Standup \u2014 \n\nYesterday:\n- \n\nToday:\n- \n\nBlockers:\n- ',
  },
  {
    name: 'How-to', hint: 'Steps someone else can follow',
    content: 'How to: \n\nWhen to use this:\n\nSteps:\n1. \n2. \n3. \n\nGotchas:\n- ',
  },
];
