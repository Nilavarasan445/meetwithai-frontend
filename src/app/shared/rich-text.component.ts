import { ChangeDetectionStrategy, Component, Input, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { RefMap } from '../core/models/models';
import { IconComponent } from './icon.component';

type Segment =
  | { type: 'text'; text: string }
  | { type: 'task' | 'note' | 'user'; id: number; found: boolean; title: string; status?: string };

const TAG_RE = /\[\[(task|note|user):(\d+)\]\]|(?<![\w#&/])#(\d+)\b/g;

/**
 * Message text with tags shown as chips:
 *   [[task:12]] or #12 → task chip (opens the task)
 *   [[note:7]]         → note chip (opens the note)
 *   [[user:3]]         → @mention
 * Text is rendered as plain text (never HTML), so messages can't inject markup.
 */
@Component({
  selector: 'app-rich-text',
  standalone: true,
  imports: [RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@for (s of segments(); track $index) {@switch (s.type) {
    @case ('text') {<span>{{ $any(s).text }}</span>}
    @case ('task') {@if ($any(s).found) {<a class="chip task" routerLink="/tasks" [queryParams]="{ task: $any(s).id }"
        [title]="'Open task #' + $any(s).id"><app-icon [name]="statusIcon($any(s).status)" [size]="12" [class]="'st-' + $any(s).status" /><span class="mono">#{{ $any(s).id }}</span> {{ $any(s).title }}</a>} @else {<span class="chip missing" title="Not found in this workspace">#{{ $any(s).id }}</span>}}
    @case ('note') {@if ($any(s).found) {<a class="chip note" routerLink="/notes" [queryParams]="{ note: $any(s).id }"
        title="Open note"><app-icon name="note" [size]="12" />{{ $any(s).title }}</a>} @else {<span class="chip missing" title="Not found in this workspace">deleted note</span>}}
    @case ('user') {<span class="mention" [class.missing-user]="!$any(s).found">&#64;{{ $any(s).found ? $any(s).title : 'former member' }}</span>}
  }}`,
  styles: [`
    :host { white-space: pre-wrap; overflow-wrap: anywhere; }
    .chip {
      display: inline-flex; align-items: center; gap: 4px; vertical-align: baseline;
      max-width: 100%; padding: 0 7px; margin: 0 1px; border-radius: 6px;
      font-size: 0.92em; font-weight: 600; line-height: 1.6; white-space: nowrap;
      overflow: hidden; text-overflow: ellipsis;
      border: 1px solid var(--border); background: var(--surface-2); color: var(--text);
    }
    .chip:hover { text-decoration: none; border-color: var(--primary); color: var(--primary); }
    .chip.note { background: #fefce8; border-color: #fde68a; }
    .chip .mono { color: var(--text-3); font-weight: 500; }
    .chip.missing { color: var(--text-3); font-weight: 500; text-decoration: line-through; }
    .st-todo { color: var(--text-3); }
    .st-in_progress { color: #d97706; }
    .st-done { color: var(--success); }
    .mention { color: var(--primary); font-weight: 600; background: var(--primary-soft); border-radius: 4px; padding: 0 3px; }
    .mention.missing-user { color: var(--text-3); background: var(--surface-2); }
  `],
})
export class RichTextComponent {
  private _text = signal('');
  private _refs = signal<RefMap>({});
  @Input() set text(v: string) { this._text.set(v ?? ''); }
  @Input() set refs(v: RefMap | null | undefined) { this._refs.set(v ?? {}); }

  segments = computed<Segment[]>(() => {
    const text = this._text();
    const refs = this._refs();
    const out: Segment[] = [];
    let last = 0;
    for (const m of text.matchAll(TAG_RE)) {
      if (m.index! > last) out.push({ type: 'text', text: text.slice(last, m.index) });
      const kind = (m[1] ?? 'task') as 'task' | 'note' | 'user';
      const id = Number(m[2] ?? m[3]);
      const ref = refs[`${kind}:${id}`];
      last = m.index! + m[0].length;
      // A bare "#5" that isn't a task here is just text (e.g. "our #1 priority").
      if (m[3] && !ref) { out.push({ type: 'text', text: m[0] }); continue; }
      out.push({ type: kind, id, found: !!ref, title: ref?.title ?? '', status: ref?.status });
    }
    if (last < text.length) out.push({ type: 'text', text: text.slice(last) });
    return out;
  });

  statusIcon(s?: string) {
    return s === 'done' ? 'circle-check' : s === 'in_progress' ? 'circle-half' : 'circle';
  }
}
