import { Component, ElementRef, EventEmitter, Input, Output, ViewChild, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Member, Note, RefMap, Task, displayName, initials, noteTitle } from '../core/models/models';
import { IconComponent } from './icon.component';
import { RichTextComponent } from './rich-text.component';

interface Option {
  kind: 'task' | 'note' | 'user';
  id: number;
  label: string;
  hint: string;
}

/**
 * Message box with tagging. Type "#" to tag a task or note, "@" to mention a
 * teammate. Picks are stored as [[task:12]] / [[note:7]] / [[user:3]].
 * Ctrl/Cmd+Enter sends.
 */
@Component({
  selector: 'app-composer',
  standalone: true,
  imports: [FormsModule, IconComponent, RichTextComponent],
  template: `
    <div class="composer" [class.focused]="focused()" [class.chat]="chat">
      <textarea #box class="box" [rows]="chat ? 1 : rows" [placeholder]="placeholder" [attr.aria-label]="label"
                [ngModel]="value" (ngModelChange)="onInput($event)"
                (keydown)="onKeydown($event)" (click)="detect()" (focus)="focused.set(true)" (blur)="onBlur()"
                role="combobox" [attr.aria-expanded]="open()" aria-autocomplete="list"
                [attr.aria-controls]="open() ? listId : null"
                [attr.aria-activedescendant]="open() && options().length ? listId + '-' + active() : null"></textarea>

      @if (open()) {
        <ul class="picker" role="listbox" [id]="listId" [attr.aria-label]="trigger() === '@' ? 'People' : 'Tasks and notes'">
          @for (o of options(); track o.kind + o.id; let i = $index) {
            <li role="option" [id]="listId + '-' + i" [attr.aria-selected]="i === active()"
                [class.active]="i === active()" (mousedown)="$event.preventDefault(); choose(o)" (mouseenter)="active.set(i)">
              @switch (o.kind) {
                @case ('task') { <app-icon name="board" [size]="14" class="k-task" /> }
                @case ('note') { <app-icon name="note" [size]="14" class="k-note" /> }
                @case ('user') { <span class="avatar avatar-sm">{{ o.hint }}</span> }
              }
              <span class="opt-label">{{ o.label }}</span>
              @if (o.kind !== 'user') { <span class="opt-hint">{{ o.hint }}</span> }
            </li>
          } @empty {
            <li class="none">{{ trigger() === '@' ? 'No matching people' : 'No matching tasks or notes' }}</li>
          }
        </ul>
      }

      @if (previewRefs().count) {
        <div class="preview" aria-label="Tagged">
          <span class="subtle">Tagged:</span>
          <app-rich-text [text]="previewText()" [refs]="previewRefs().map" />
        </div>
      }

      @if (chat) {
        <div class="chat-left">
          <button type="button" class="icon-btn" (mousedown)="$event.preventDefault()" (click)="insertTrigger('#')"
                  title="Tag a task or note (#)" aria-label="Tag a task or note">
            <app-icon name="tag" [size]="18" />
          </button>
          <button type="button" class="icon-btn" (mousedown)="$event.preventDefault()" (click)="insertTrigger('@')"
                  title="Mention someone (@)" aria-label="Mention someone">
            <span class="at" aria-hidden="true">&#64;</span>
          </button>
        </div>
        <button type="button" class="send" [disabled]="busy || !value.trim()" (click)="send.emit()"
                [attr.aria-label]="submitLabel" [title]="submitLabel + ' (Enter)'">
          @if (busy) { <span class="spinner"></span> } @else { <app-icon name="send" [size]="17" /> }
        </button>
      } @else {
        <div class="bar">
          <button type="button" class="btn btn-ghost btn-sm" (mousedown)="$event.preventDefault()" (click)="insertTrigger('#')"
                  title="Tag a task or note (#)">
            <app-icon name="board" [size]="14" /> Tag task or note
          </button>
          <button type="button" class="btn btn-ghost btn-sm" (mousedown)="$event.preventDefault()" (click)="insertTrigger('@')"
                  title="Mention someone (@)">
            <app-icon name="user" [size]="14" /> Mention
          </button>
          <span class="spacer"></span>
          <span class="hint keys">Ctrl + Enter to send</span>
          @if (showCancel) { <button type="button" class="btn btn-sm" (click)="cancel.emit()">Cancel</button> }
          <button type="button" class="btn btn-primary btn-sm" [disabled]="busy || !value.trim()" (click)="send.emit()">
            @if (busy) { <span class="spinner"></span> } {{ submitLabel }}
          </button>
        </div>
      }
    </div>
  `,
  styles: [`
    .composer {
      position: relative; background: var(--surface); border: 1px solid var(--border-strong);
      border-radius: var(--radius-lg); transition: border-color var(--dur-fast), box-shadow var(--dur-fast);
    }
    .composer.focused { border-color: var(--primary); box-shadow: 0 0 0 3px var(--ring); }
    .box {
      display: block; width: 100%; border: 0; outline: none; resize: vertical; background: transparent;
      padding: 12px 14px; font-size: var(--text-base); line-height: 1.6; min-height: 64px;
    }
    .box::placeholder { color: #94a3b8; }
    .bar { display: flex; align-items: center; gap: 4px; padding: 6px 8px; border-top: 1px solid var(--border); flex-wrap: wrap; }
    .spacer { flex: 1; }
    .keys { margin-right: 6px; }
    .preview { display: flex; gap: 6px; align-items: baseline; flex-wrap: wrap; padding: 0 14px 8px; font-size: var(--text-sm); }

    .picker {
      position: absolute; left: 8px; right: 8px; top: calc(100% - 44px); z-index: var(--z-overlay);
      list-style: none; margin: 0; padding: 4px; max-height: 280px; overflow-y: auto;
      background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
      box-shadow: var(--shadow-lg); animation: rise-in var(--dur-fast) var(--ease-out);
    }
    .picker li {
      display: flex; align-items: center; gap: 10px; padding: 7px 10px; border-radius: 6px;
      cursor: pointer; font-size: var(--text-sm);
    }
    .picker li.active { background: var(--primary-soft); }
    .picker li.none { color: var(--text-3); cursor: default; }
    .opt-label { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
    .opt-hint { font-family: var(--font-mono); font-size: 11.5px; color: var(--text-3); }
    .k-task { color: var(--primary); }
    .k-note { color: #ca8a04; }
    @media (max-width: 640px) { .keys { display: none; } }

    /* Chat mode: [tag @] [ message… ] (send) */
    .composer.chat {
      display: grid; grid-template-columns: auto 1fr auto; grid-template-areas: 'preview preview preview' 'left box send';
      align-items: end; gap: 0 4px; padding: 6px; border-radius: 24px;
    }
    .chat .box {
      grid-area: box; resize: none; min-height: 0; max-height: 160px; overflow-y: auto;
      padding: 8px 6px; line-height: 1.5;
    }
    .chat .preview { grid-area: preview; padding: 4px 10px 6px; }
    .chat-left { grid-area: left; display: flex; }
    .icon-btn {
      width: 36px; height: 36px; border: 0; border-radius: 50%; background: transparent; color: var(--text-3);
      display: inline-flex; align-items: center; justify-content: center; cursor: pointer;
    }
    .icon-btn:hover { background: var(--surface-2); color: var(--primary); }
    .at { font-size: 18px; font-weight: 600; line-height: 1; }
    .send {
      grid-area: send; width: 38px; height: 38px; border: 0; border-radius: 50%; cursor: pointer;
      background: var(--primary); color: var(--on-primary); display: inline-flex; align-items: center; justify-content: center;
      transition: background var(--dur-fast), opacity var(--dur-fast);
    }
    .send:hover:not(:disabled) { background: var(--primary-hover); }
    .send:disabled { opacity: 0.4; cursor: default; }
    .chat .picker { top: auto; bottom: calc(100% + 6px); left: 0; right: 0; }
  `],
})
export class ComposerComponent {
  private static nextId = 1;
  readonly listId = `tag-list-${ComposerComponent.nextId++}`;

  @ViewChild('box', { static: true }) box!: ElementRef<HTMLTextAreaElement>;

  @Input() value = '';
  @Output() valueChange = new EventEmitter<string>();
  @Output() send = new EventEmitter<void>();
  @Output() cancel = new EventEmitter<void>();
  @Input() placeholder = 'Write a message…';
  @Input() label = 'Message';
  @Input() submitLabel = 'Send';
  @Input() busy = false;
  @Input() rows = 3;
  @Input() showCancel = false;
  /** Compact chat box: one growing line, Enter sends, Shift+Enter adds a line. */
  @Input() chat = false;

  private _tasks = signal<Task[]>([]);
  private _notes = signal<Note[]>([]);
  private _members = signal<Member[]>([]);
  @Input() set tasks(v: Task[]) { this._tasks.set(v ?? []); }
  @Input() set notes(v: Note[]) { this._notes.set(v ?? []); }
  @Input() set members(v: Member[]) { this._members.set(v ?? []); }

  focused = signal(false);
  open = signal(false);
  trigger = signal<'#' | '@'>('#');
  query = signal('');
  active = signal(0);
  private text = signal('');
  private triggerStart = 0;
  private triggerEnd = 0;

  options = computed<Option[]>(() => {
    const q = this.query().toLowerCase();
    if (this.trigger() === '@') {
      return this._members()
        .map((m) => ({ kind: 'user' as const, id: m.user.id, label: displayName(m.user), hint: initials(m.user), email: m.user.email }))
        .filter((o) => !q || o.label.toLowerCase().includes(q) || o.email.toLowerCase().includes(q))
        .slice(0, 8);
    }
    const tasks = this._tasks()
      .filter((t) => !q || t.title.toLowerCase().includes(q) || t.labels.some((l) => l.includes(q))
        || String(t.id).startsWith(q.replace(/^#/, '')))
      .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || b.id - a.id)
      .map((t) => ({ kind: 'task' as const, id: t.id, label: t.title, hint: `#${t.id}` }));
    const notes = this._notes()
      .filter((n) => !q || n.content.toLowerCase().includes(q))
      .map((n) => ({ kind: 'note' as const, id: n.id, label: noteTitle(n.content), hint: 'note' }));
    // Title matches first; tasks found only through a label come last.
    const weak = (o: Option) => (q && o.kind === 'task' && !o.label.toLowerCase().includes(q) && !o.hint.includes(q) ? 1 : 0);
    return [...tasks.slice(0, 6), ...notes.slice(0, 4)].sort((a, b) => weak(a) - weak(b));
  });

  /** Tags in the current text, shown as chips under the box. */
  previewRefs = computed(() => {
    const map: RefMap = {};
    let count = 0;
    for (const m of this.text().matchAll(/\[\[(task|note|user):(\d+)\]\]/g)) {
      const key = `${m[1]}:${m[2]}`;
      if (map[key]) continue;
      const id = Number(m[2]);
      if (m[1] === 'task') {
        const t = this._tasks().find((x) => x.id === id);
        if (t) map[key] = { kind: 'task', id, title: t.title, status: t.status };
      } else if (m[1] === 'note') {
        const n = this._notes().find((x) => x.id === id);
        if (n) map[key] = { kind: 'note', id, title: noteTitle(n.content) };
      } else {
        const u = this._members().find((x) => x.user.id === id);
        if (u) map[key] = { kind: 'user', id, title: displayName(u.user) };
      }
      count++;
    }
    return { map, count };
  });
  previewText = computed(() => Object.keys(this.previewRefs().map).map((k) => `[[${k}]]`).join(' '));

  onInput(v: string) {
    this.value = v;
    this.text.set(v);
    this.valueChange.emit(v);
    this.detect();
    this.grow();
  }

  ngOnChanges() {
    this.text.set(this.value ?? '');
    setTimeout(() => this.grow());
  }

  /** Chat mode: the box grows with its text, up to a limit. */
  private grow() {
    if (!this.chat) return;
    const el = this.box.nativeElement;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }

  /** Opens the picker when the word before the cursor starts with # or @. */
  detect() {
    const el = this.box.nativeElement;
    const before = el.value.slice(0, el.selectionStart ?? el.value.length);
    const m = before.match(/(^|\s)([#@])([^\s#@\[\]]{0,40})$/);
    if (!m) { this.open.set(false); return; }
    this.trigger.set(m[2] as '#' | '@');
    this.query.set(m[3]);
    this.triggerStart = before.length - m[3].length - 1;
    this.triggerEnd = before.length;
    this.active.set(0);
    this.open.set(true);
  }

  onKeydown(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (this.value.trim() && !this.busy) this.send.emit();
      return;
    }
    if (this.open()) {
      const n = this.options().length;
      if (e.key === 'ArrowDown' && n) { e.preventDefault(); this.active.set((this.active() + 1) % n); return; }
      if (e.key === 'ArrowUp' && n) { e.preventDefault(); this.active.set((this.active() - 1 + n) % n); return; }
      if ((e.key === 'Enter' || e.key === 'Tab') && n) { e.preventDefault(); this.choose(this.options()[this.active()]); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.open.set(false); return; }
    }
    // Chat: Enter sends, Shift+Enter starts a new line.
    if (this.chat && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (this.value.trim() && !this.busy) this.send.emit();
    }
  }

  choose(o: Option) {
    const el = this.box.nativeElement;
    const token = `[[${o.kind}:${o.id}]] `;
    const next = el.value.slice(0, this.triggerStart) + token + el.value.slice(this.triggerEnd);
    const pos = this.triggerStart + token.length;
    // Update the box right away so the cursor lands after the tag before the next keystroke.
    el.value = next;
    el.focus();
    el.setSelectionRange(pos, pos);
    this.value = next;
    this.text.set(next);
    this.valueChange.emit(next);
    this.open.set(false);
  }

  insertTrigger(ch: '#' | '@') {
    const el = this.box.nativeElement;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    const needsSpace = start > 0 && !/\s/.test(el.value[start - 1]);
    const insert = (needsSpace ? ' ' : '') + ch;
    const next = el.value.slice(0, start) + insert + el.value.slice(end);
    const pos = start + insert.length;
    el.value = next;
    el.focus();
    el.setSelectionRange(pos, pos);
    this.onInput(next);
  }

  onBlur() {
    this.focused.set(false);
    setTimeout(() => this.open.set(false), 120);
  }

  focus() { this.box.nativeElement.focus(); }
}
