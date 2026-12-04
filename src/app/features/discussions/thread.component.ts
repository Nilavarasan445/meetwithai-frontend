import { Component, DestroyRef, ElementRef, HostListener, ViewChild, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, NavigationEnd, Router, RouterLink } from '@angular/router';
import { Subject, debounceTime, filter as rxFilter } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { DiscussionService } from '../../core/services/discussion.service';
import { FacilityService } from '../../core/services/facility.service';
import { NoteService } from '../../core/services/note.service';
import { TaskService } from '../../core/services/task.service';
import {
  Member, Note, Post, PostsPayload, RefMap, Task, Thread,
  apiError, displayName, hasRole, initials, noteTitle, stripTags,
} from '../../core/models/models';
import { AutofocusDirective } from '../../shared/autofocus.directive';
import { ComposerComponent } from '../../shared/composer.component';
import { IconComponent } from '../../shared/icon.component';
import { RichTextComponent } from '../../shared/rich-text.component';
import { ToastService } from '../../shared/toast';

const POLL_MS = 8000;
const LIST_POLL_MS = 20000;
/** Messages from the same person within this window are grouped under one name. */
const GROUP_MS = 5 * 60 * 1000;

interface Row {
  post: Post;
  mine: boolean;
  /** First message of a run from the same person: show their name and avatar. */
  first: boolean;
  /** Date divider shown above this message. */
  day: string | null;
}

@Component({
  selector: 'app-thread',
  standalone: true,
  imports: [FormsModule, DatePipe, RouterLink, IconComponent, AutofocusDirective, ComposerComponent, RichTextComponent],
  template: `
    <div class="chat-app" [class.has-thread]="threadId() > 0">
      <!-- Conversations -->
      <aside class="convos" aria-label="Discussions">
        <div class="convos-head">
          <h1>Discussions</h1>
          <button class="btn btn-ghost btn-icon btn-sm" (click)="openNew()" aria-label="New discussion" title="New discussion">
            <app-icon name="plus" />
          </button>
        </div>
        <div class="input-icon convo-search">
          <app-icon name="search" />
          <input class="input input-sm" type="search" placeholder="Search" aria-label="Search discussions"
                 [ngModel]="filter()" (ngModelChange)="onSearch($event)" />
        </div>
        <ul class="convo-list" role="list">
          @for (t of visibleThreads(); track t.id) {
            <li>
              <a class="convo" [routerLink]="['/discussions', t.id]" [class.active]="t.id === threadId()"
                 [class.unread]="t.unread_count > 0 && t.id !== threadId()" [attr.aria-current]="t.id === threadId() ? 'page' : null">
                <span class="convo-avatar" aria-hidden="true">{{ letter(t.title) }}</span>
                <span class="convo-main">
                  <span class="convo-top">
                    <span class="convo-title">
                      @if (t.pinned) { <app-icon name="pin" [size]="12" class="pin" /> }
                      {{ t.title }}
                    </span>
                    <span class="convo-time">{{ shortTime(t.last_activity_at) }}</span>
                  </span>
                  <span class="convo-bottom">
                    <span class="convo-preview">{{ preview(t) }}</span>
                    @if (t.unread_count > 0 && t.id !== threadId()) {
                      <span class="unread-dot" [attr.aria-label]="t.unread_count + ' new'">{{ t.unread_count }}</span>
                    }
                  </span>
                </span>
              </a>
            </li>
          } @empty {
            @if (filter()) {
              <li class="convo-empty subtle">No discussions match “{{ filter() }}”.</li>
            } @else if (listLoaded()) {
              <li class="convo-empty">
                <app-icon name="messages" [size]="22" />
                <strong>No discussions yet</strong>
                <span class="subtle">Start one to plan work, ask a question or review a decision.</span>
                <button class="btn btn-primary btn-sm" (click)="openNew()"><app-icon name="plus" /> New discussion</button>
              </li>
            } @else {
              @for (i of [1, 2, 3]; track i) { <li class="skeleton sk-convo"></li> }
            }
          }
        </ul>
      </aside>

      <!-- Conversation -->
      <section class="conversation" aria-label="Conversation">
        @if (!threadId()) {
          <div class="center-state pick">
            <span class="pick-icon"><app-icon name="messages" [size]="28" /></span>
            <h2>Pick a conversation</h2>
            <p>Choose a discussion on the left, or start a new one. Tag tasks and notes with <span class="mono">#</span>
              and mention teammates with <span class="mono">&#64;</span>.</p>
            <button class="btn btn-primary" (click)="openNew()"><app-icon name="plus" /> New discussion</button>
          </div>
        } @else if (loadError()) {
          <div class="center-state">
            <app-icon name="alert" [size]="22" />
            <p>{{ loadError() }}</p>
            <a class="btn btn-sm" routerLink="/discussions">Back to discussions</a>
          </div>
        } @else if (!thread()) {
          <div class="chat-head"><div class="skeleton sk-title"></div></div>
          <div class="messages"><div class="skeleton sk-bubble"></div><div class="skeleton sk-bubble right"></div></div>
        } @else {
          @if (thread(); as th) {
            <header class="chat-head">
              <a class="btn btn-ghost btn-icon btn-sm back" routerLink="/discussions" aria-label="All discussions">
                <app-icon name="arrow-left" />
              </a>
              <span class="convo-avatar big" aria-hidden="true">{{ letter(th.title) }}</span>
              <div class="head-text">
                @if (renaming()) {
                  <form class="rename" (ngSubmit)="saveTitle()">
                    <input class="input input-sm" name="title" [(ngModel)]="titleDraft" maxlength="200" aria-label="Discussion topic" appAutofocus />
                    <button type="submit" class="btn btn-primary btn-sm" [disabled]="!titleDraft.trim()">Save</button>
                    <button type="button" class="btn btn-sm" (click)="renaming.set(false)">Cancel</button>
                  </form>
                } @else {
                  <h2>{{ th.title }}</h2>
                  <p>{{ participants() }}</p>
                }
              </div>
              @if (th.pinned) { <span class="badge badge-primary pinned"><app-icon name="pin" [size]="12" /> Pinned</span> }
              <div class="more-wrap">
                <button class="btn btn-ghost btn-icon btn-sm" (click)="menuOpen.set(!menuOpen()); $event.stopPropagation()"
                        aria-label="Conversation options" aria-haspopup="menu" [attr.aria-expanded]="menuOpen()">
                  <app-icon name="more" />
                </button>
                @if (menuOpen()) {
                  <div class="menu head-menu" role="menu" (click)="$event.stopPropagation()">
                    <button class="menu-item" role="menuitem" (click)="copyLink()"><app-icon name="link" [size]="15" /> Copy link</button>
                    @if (isAdmin()) {
                      <button class="menu-item" role="menuitem" (click)="togglePin()">
                        <app-icon name="pin" [size]="15" /> {{ th.pinned ? 'Unpin' : 'Pin to top' }}
                      </button>
                    }
                    @if (canManage()) {
                      <button class="menu-item" role="menuitem" (click)="startRename()"><app-icon name="pencil" [size]="15" /> Rename</button>
                      <div class="menu-sep"></div>
                      <button class="menu-item danger" role="menuitem" (click)="confirmDeleteThread.set(true); menuOpen.set(false)">
                        <app-icon name="trash" [size]="15" /> Delete discussion
                      </button>
                    }
                  </div>
                }
              </div>
            </header>

            @if (taggedItems().length) {
              <div class="tagged-bar" aria-label="Tagged in this discussion">
                <span class="tagged-label"><app-icon name="tag" [size]="13" /> Tagged</span>
                <app-rich-text [text]="taggedText()" [refs]="refs()" />
              </div>
            }

            @if (confirmDeleteThread()) {
              <div class="alert alert-error confirm-bar" role="alert">
                <app-icon name="alert" />
                <span>Delete this discussion and all {{ posts().length }} messages? This can't be undone.</span>
                <button class="btn btn-danger btn-sm" (click)="deleteThread()">Delete</button>
                <button class="btn btn-sm" (click)="confirmDeleteThread.set(false)">Keep</button>
              </div>
            }

            <div class="messages" #scroller (scroll)="onScroll()" role="log" aria-live="polite" aria-label="Messages">
              <div class="intro">
                <span class="convo-avatar huge" aria-hidden="true">{{ letter(th.title) }}</span>
                <strong>{{ th.title }}</strong>
                <span>Started by {{ name(th.author_detail) }} · {{ th.created_at | date: 'MMM d, y' }}</span>
              </div>

              @for (r of rows(); track r.post.id) {
                @if (r.day) { <div class="day"><span>{{ r.day }}</span></div> }
                <div class="msg" [class.mine]="r.mine" [class.first]="r.first" [id]="'post-' + r.post.id">
                  @if (!r.mine) {
                    <span class="msg-avatar" aria-hidden="true">
                      @if (r.first) { <span class="avatar avatar-sm">{{ ini(r.post.author_detail) }}</span> }
                    </span>
                  }
                  <div class="bubble-wrap">
                    @if (editingId() === r.post.id) {
                      <div class="edit-box">
                        <app-composer [(value)]="editBody" [tasks]="tasks()" [notes]="notes()" [members]="members()"
                                      [busy]="saving()" submitLabel="Save" [showCancel]="true" label="Edit message" [rows]="2"
                                      (send)="saveEdit(r.post)" (cancel)="editingId.set(null)" />
                      </div>
                    } @else {
                      <div class="bubble" [class.mentions-me]="mentionsMe(r.post)" tabindex="0">
                        @if (r.first && !r.mine) { <span class="sender">{{ name(r.post.author_detail) }}</span> }
                        <app-rich-text class="text" [text]="r.post.body" [refs]="refs()" />
                        <span class="meta">
                          @if (r.post.edited_at) { <span>edited</span> }
                          <time [attr.datetime]="r.post.created_at" [title]="r.post.created_at | date: 'medium'">{{ r.post.created_at | date: 'h:mm a' }}</time>
                        </span>
                      </div>
                      @if (r.post.author === me()?.id || (!isOpening(r.post) && isAdmin())) {
                        <div class="msg-actions">
                          @if (r.post.author === me()?.id) {
                            <button class="act" (click)="startEdit(r.post)" aria-label="Edit message" title="Edit"><app-icon name="pencil" [size]="13" /></button>
                          }
                          @if (!isOpening(r.post)) {
                            <button class="act" (click)="confirmDeletePost.set(r.post.id)" aria-label="Delete message" title="Delete"><app-icon name="trash" [size]="13" /></button>
                          }
                        </div>
                      }
                    }
                    @if (confirmDeletePost() === r.post.id) {
                      <div class="inline-confirm">
                        <span>Delete this message?</span>
                        <button class="btn btn-danger btn-sm" (click)="deletePost(r.post)">Delete</button>
                        <button class="btn btn-sm" (click)="confirmDeletePost.set(null)">Keep</button>
                      </div>
                    }
                  </div>
                </div>
              }
            </div>

            @if (newBelow()) {
              <button class="jump" (click)="scrollToBottom(true)">
                <app-icon name="chevron-down" [size]="15" /> New messages
              </button>
            }

            <footer class="chat-foot">
              <app-composer #composer [chat]="true" [(value)]="replyBody" [tasks]="tasks()" [notes]="notes()" [members]="members()"
                            [busy]="sending()" submitLabel="Send" label="Message"
                            placeholder="Type a message" (send)="reply()" />
            </footer>
          }
        }
      </section>
    </div>

    @if (creating()) {
      <div class="overlay" (click)="closeNew()">
        <form class="modal modal-wide" role="dialog" aria-modal="true" aria-labelledby="new-thread-title"
              (click)="$event.stopPropagation()" (ngSubmit)="create()">
          <div class="modal-header">
            <h2 id="new-thread-title">New discussion</h2>
            <button type="button" class="btn btn-ghost btn-icon btn-sm" (click)="closeNew()" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="modal-body">
            @if (createError()) { <div class="alert alert-error" role="alert"><app-icon name="alert" /> {{ createError() }}</div> }
            <div class="field">
              <label class="label" for="th-title">Topic <span class="req">*</span></label>
              <input id="th-title" class="input" name="title" [(ngModel)]="newTitle" maxlength="200" required appAutofocus
                     placeholder="e.g. How should we handle token refresh?" />
            </div>
            <div class="field">
              <span class="label">First message</span>
              <app-composer [(value)]="newBody" [tasks]="tasks()" [notes]="notes()" [members]="members()"
                            [busy]="creatingBusy()" submitLabel="Start discussion" [rows]="5" [showCancel]="true"
                            placeholder="Write your message. Type # to tag a task or note, @ to mention someone."
                            (send)="create()" (cancel)="closeNew()" />
            </div>
          </div>
        </form>
      </div>
    }
  `,
  styles: [`
    :host { display: block; }
    .chat-app {
      display: grid; grid-template-columns: 320px minmax(0, 1fr);
      height: 100dvh; background: var(--surface);
    }

    /* ── Conversation list ── */
    .convos { display: flex; flex-direction: column; min-height: 0; border-right: 1px solid var(--border); background: var(--surface); }
    .convos-head { display: flex; align-items: center; justify-content: space-between; padding: 18px 16px 10px; }
    .convos-head h1 { font-size: var(--text-lg); font-weight: 700; letter-spacing: -0.01em; }
    .convo-search { margin: 0 12px 8px; }
    .convo-list { list-style: none; margin: 0; padding: 0 8px 12px; overflow-y: auto; flex: 1; }
    .convo {
      display: flex; gap: 12px; align-items: center; padding: 10px; border-radius: var(--radius);
      color: var(--text); text-decoration: none; transition: background var(--dur-fast);
    }
    .convo:hover { background: var(--surface-2); text-decoration: none; }
    .convo.active { background: var(--primary-soft); }
    .convo-avatar {
      width: 40px; height: 40px; border-radius: 50%; flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center;
      background: #ccfbf1; color: var(--primary); font-weight: 700; font-size: 16px; text-transform: uppercase;
    }
    .convo-avatar.big { width: 36px; height: 36px; font-size: 15px; }
    .convo-avatar.huge { width: 56px; height: 56px; font-size: 22px; }
    .convo-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .convo-top, .convo-bottom { display: flex; align-items: center; gap: 8px; }
    .convo-title { flex: 1; min-width: 0; font-weight: 600; font-size: var(--text-sm); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .convo.unread .convo-title { font-weight: 750; }
    .pin { color: var(--primary); vertical-align: -1px; }
    .convo-time { font-size: 11px; color: var(--text-3); flex-shrink: 0; }
    .convo.unread .convo-time { color: var(--primary); font-weight: 600; }
    .convo-preview { flex: 1; min-width: 0; font-size: var(--text-xs); color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .convo.unread .convo-preview { color: var(--text-2); }
    .unread-dot {
      min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px; background: var(--primary); color: var(--on-primary);
      font-size: 11px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center;
    }
    .convo-empty {
      display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 32px 16px;
      text-align: center; font-size: var(--text-sm); color: var(--text-2);
    }
    .sk-convo { height: 60px; border-radius: var(--radius); margin: 4px 0; list-style: none; }
    .pick { max-width: 400px; }
    .pick h2 { font-size: var(--text-lg); font-weight: 700; color: var(--text); }
    .pick p { font-size: var(--text-sm); line-height: 1.6; }
    .pick-icon {
      width: 64px; height: 64px; border-radius: 50%; background: var(--surface); border: 1px solid var(--border);
      display: inline-flex; align-items: center; justify-content: center; color: var(--primary); box-shadow: var(--shadow-sm);
    }
    .modal-wide { max-width: 680px; }

    /* ── Conversation ── */
    .conversation { position: relative; display: flex; flex-direction: column; min-height: 0; min-width: 0; background: #f4f6f8; }
    .chat-head {
      display: flex; align-items: center; gap: 12px; padding: 10px 16px; min-height: 64px;
      background: var(--surface); border-bottom: 1px solid var(--border);
    }
    .back { display: none; }
    .head-text { flex: 1; min-width: 0; }
    .head-text h2 { font-size: var(--text-md); font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .head-text p { font-size: var(--text-xs); color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .rename { display: flex; gap: 6px; }
    .rename .input { flex: 1; }
    .pinned { flex-shrink: 0; }
    .more-wrap { position: relative; }
    .head-menu { right: 0; top: calc(100% + 6px); }
    .sk-title { height: 24px; width: 40%; border-radius: 6px; }
    .sk-bubble { height: 56px; width: 45%; border-radius: 16px; margin: 16px 0; }
    .sk-bubble.right { margin-left: auto; }

    .tagged-bar {
      display: flex; align-items: baseline; gap: 8px; padding: 8px 16px; font-size: var(--text-sm);
      background: var(--surface); border-bottom: 1px solid var(--border); overflow-x: auto; white-space: nowrap;
    }
    .tagged-label { display: inline-flex; align-items: center; gap: 4px; font-size: var(--text-xs); font-weight: 600; color: var(--text-3); }
    .tagged-bar app-rich-text { white-space: nowrap; }
    .confirm-bar { margin: 10px 16px 0; align-items: center; }
    .confirm-bar span { flex: 1; }

    .messages { flex: 1; overflow-y: auto; padding: 16px 20px 8px; display: flex; flex-direction: column; }
    .intro { display: flex; flex-direction: column; align-items: center; gap: 6px; text-align: center; padding: 16px 0 24px; color: var(--text-3); font-size: var(--text-xs); }
    .intro strong { color: var(--text); font-size: var(--text-md); }
    .day { display: flex; justify-content: center; margin: 14px 0 10px; }
    .day span {
      font-size: 11.5px; font-weight: 600; color: var(--text-2); background: var(--surface);
      border: 1px solid var(--border); border-radius: 999px; padding: 3px 12px; box-shadow: var(--shadow-sm);
    }

    .msg { display: flex; align-items: flex-end; gap: 8px; margin-top: 2px; max-width: 100%; }
    .msg.first { margin-top: 10px; }
    .msg.mine { justify-content: flex-end; }
    .msg-avatar { width: 22px; flex-shrink: 0; align-self: flex-start; padding-top: 2px; }
    .bubble-wrap { position: relative; display: flex; flex-direction: column; max-width: min(72%, 640px); min-width: 0; }
    .mine .bubble-wrap { align-items: flex-end; }
    .bubble {
      position: relative; padding: 7px 12px 6px; border-radius: 16px; background: var(--surface);
      box-shadow: 0 1px 1px rgba(15, 23, 42, 0.06); border: 1px solid var(--border);
      font-size: var(--text-base); line-height: 1.5; min-width: 72px; overflow-wrap: anywhere;
    }
    .msg:not(.mine).first .bubble { border-top-left-radius: 4px; }
    .mine .bubble { background: #d9f7ef; border-color: #bfeee2; }
    .mine.first .bubble { border-top-right-radius: 4px; }
    .bubble.mentions-me { box-shadow: inset 3px 0 0 var(--primary), 0 1px 1px rgba(15, 23, 42, 0.06); }
    .sender { display: block; font-size: var(--text-xs); font-weight: 700; color: var(--primary); margin-bottom: 1px; }
    .text { display: inline; }
    .meta {
      float: right; display: inline-flex; gap: 6px; margin: 6px 0 -2px 12px;
      font-size: 10.5px; color: var(--text-3); line-height: 1.6; white-space: nowrap;
    }
    .msg-actions {
      position: absolute; top: -12px; display: flex; gap: 2px; padding: 2px;
      background: var(--surface); border: 1px solid var(--border); border-radius: 8px; box-shadow: var(--shadow);
      opacity: 0; pointer-events: none; transition: opacity var(--dur-fast); z-index: 2;
    }
    .msg:not(.mine) .msg-actions { right: -8px; }
    .mine .msg-actions { left: -8px; }
    .msg:hover .msg-actions, .msg:focus-within .msg-actions { opacity: 1; pointer-events: auto; }
    .act {
      width: 26px; height: 26px; border: 0; border-radius: 6px; background: transparent; color: var(--text-2);
      display: inline-flex; align-items: center; justify-content: center; cursor: pointer;
    }
    .act:hover { background: var(--surface-2); color: var(--text); }
    .edit-box { width: min(560px, 70vw); }
    .inline-confirm { display: flex; align-items: center; gap: 8px; margin-top: 6px; font-size: var(--text-sm); font-weight: 600; color: var(--danger); }

    .jump {
      position: absolute; left: 50%; bottom: 84px; transform: translateX(-50%); z-index: 3;
      display: inline-flex; align-items: center; gap: 4px; padding: 6px 14px; border: 0; border-radius: 999px;
      background: var(--primary); color: var(--on-primary); font-size: var(--text-sm); font-weight: 600;
      box-shadow: var(--shadow-lg); cursor: pointer;
    }
    .chat-foot { padding: 10px 16px 14px; background: #f4f6f8; }
    .center-state { margin: auto; display: flex; flex-direction: column; align-items: center; gap: 10px; color: var(--text-2); text-align: center; padding: 24px; }

    .bubble:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
    .bubble:focus { outline: none; }
    @media (max-width: 1023px) { .chat-app { height: calc(100dvh - 56px); } }
    @media (max-width: 899px) {
      .chat-app { grid-template-columns: minmax(0, 1fr); }
      /* Phone: the list on its own, or one conversation on its own. */
      .chat-app.has-thread .convos { display: none; }
      .chat-app:not(.has-thread) .conversation { display: none; }
      .convos { border-right: 0; }
      .back { display: inline-flex; }
      .messages { padding: 12px 10px 6px; }
      .bubble-wrap { max-width: 85%; }
      .chat-foot { padding: 8px 8px 10px; }
      .pinned { display: none; }
    }
  `],
})
export class ThreadComponent {
  private discussions = inject(DiscussionService);
  private facilities = inject(FacilityService);
  private taskService = inject(TaskService);
  private noteService = inject(NoteService);
  private auth = inject(AuthService);
  private toast = inject(ToastService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);

  @ViewChild('scroller') scroller?: ElementRef<HTMLElement>;
  @ViewChild('composer') composer?: ComposerComponent;

  me = this.auth.user;
  threadId = signal(0);
  thread = signal<Thread | null>(null);
  posts = signal<Post[]>([]);
  refs = signal<RefMap>({});
  loadError = signal('');

  threads = signal<Thread[]>([]);
  listLoaded = signal(false);
  filter = signal('');
  /** Server-side search results (titles and message text) while a search is typed. */
  private searchResults = signal<Thread[] | null>(null);
  private search$ = new Subject<string>();

  creating = signal(false);
  creatingBusy = signal(false);
  createError = signal('');
  newTitle = '';
  newBody = '';

  tasks = signal<Task[]>([]);
  notes = signal<Note[]>([]);
  members = signal<Member[]>([]);

  replyBody = '';
  sending = signal(false);
  saving = signal(false);
  editingId = signal<number | null>(null);
  editBody = '';
  confirmDeletePost = signal<number | null>(null);
  confirmDeleteThread = signal(false);
  menuOpen = signal(false);
  renaming = signal(false);
  titleDraft = '';
  /** New messages arrived while scrolled up. */
  newBelow = signal(false);

  private polling = false;
  private atBottom = true;

  isAdmin = computed(() => hasRole(this.facilities.myRole(), 'admin'));
  canManage = computed(() => this.thread()?.author === this.me()?.id || this.isAdmin());

  visibleThreads = computed(() => {
    const q = this.filter().trim().toLowerCase();
    if (!q) return this.threads();
    return this.searchResults() ?? this.threads().filter((t) => t.title.toLowerCase().includes(q));
  });

  /** Messages with grouping and date dividers worked out. */
  rows = computed<Row[]>(() => {
    const myId = this.me()?.id;
    const list = this.posts();
    return list.map((p, i) => {
      const prev = list[i - 1];
      const day = dayLabel(p.created_at);
      const newDay = !prev || dayLabel(prev.created_at) !== day;
      const sameAsPrev = !!prev && !newDay && prev.author === p.author && gap(prev, p) < GROUP_MS;
      return { post: p, mine: p.author === myId, first: !sameAsPrev, day: newDay ? day : null };
    });
  });

  participants = computed(() => {
    const people = [...new Map(this.posts().map((p) => [p.author, p.author_detail])).values()];
    const names = people.map((u) => (u.id === this.me()?.id ? 'You' : displayName(u)));
    const n = this.posts().length;
    return `${names.join(', ')} · ${n} ${n === 1 ? 'message' : 'messages'}`;
  });

  /** Every task and note tagged anywhere in the thread. */
  taggedItems = computed(() => Object.keys(this.refs()).filter((k) => !k.startsWith('user:')));
  taggedText = computed(() => this.taggedItems().map((k) => `[[${k}]]`).join(' '));

  constructor() {
    // One page for /discussions and /discussions/:id, so the list stays put while switching.
    // The page is created mid-navigation; NavigationEnd follows, and the routes are ready then.
    this.router.events.pipe(rxFilter((e) => e instanceof NavigationEnd), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.syncFromUrl());

    this.search$.pipe(debounceTime(250), takeUntilDestroyed(this.destroyRef)).subscribe((q) => {
      const fid = this.facilities.selectedId();
      if (!q.trim() || !fid) { this.searchResults.set(null); return; }
      this.discussions.list(fid, { search: q.trim() }).subscribe({
        next: (list) => { if (this.filter() === q) this.searchResults.set(list); },
        error: () => {},
      });
    });

    // Picker data and the conversation list; reloaded if the workspace changes.
    effect(() => {
      const id = this.facilities.currentId();
      if (!id) return;
      untracked(() => {
        // Switched to another workspace while reading: this thread isn't there.
        const th = this.thread();
        if (th && th.facility !== id) { this.router.navigate(['/discussions']); return; }
        this.loadThreads();
        this.taskService.list(id).subscribe({ next: (t) => this.tasks.set(t) });
        this.noteService.list(id).subscribe({ next: (n) => this.notes.set(n) });
        this.facilities.members(id).subscribe({ next: (m) => this.members.set(m) });
      });
    });

    const poll = setInterval(() => this.poll(), POLL_MS);
    const listPoll = setInterval(() => { if (!document.hidden) this.loadThreads(); }, LIST_POLL_MS);
    this.destroyRef.onDestroy(() => { clearInterval(poll); clearInterval(listPoll); });
  }

  private syncFromUrl() {
    const id = Number(this.route.firstChild?.snapshot?.paramMap.get('id')) || 0;
    if (id !== this.threadId() || (id && !this.thread() && !this.loadError())) {
      this.threadId.set(id);
      if (id) this.load();
      else { this.thread.set(null); this.posts.set([]); this.refs.set({}); this.loadError.set(''); }
    }
    // /discussions?new=1&tag=task:12 opens the new-discussion form with that item tagged.
    const q = this.route.snapshot?.queryParamMap;
    if (q?.get('new') && !this.creating()) this.openNew(q.get('tag'));
  }

  load() {
    this.thread.set(null);
    this.posts.set([]);
    this.refs.set({});
    this.loadError.set('');
    this.editingId.set(null);
    this.confirmDeleteThread.set(false);
    this.renaming.set(false);
    this.newBelow.set(false);
    this.replyBody = '';
    const id = this.threadId();
    this.discussions.get(id).subscribe({
      next: (r) => {
        if (id !== this.threadId()) return;
        // Following a link from another workspace: switch to it.
        if (r.thread.facility !== this.facilities.selectedId()) {
          const f = this.facilities.facilities().find((x) => x.id === r.thread.facility);
          if (f) this.facilities.select(f);
        }
        this.thread.set(r.thread);
        this.posts.set(r.posts);
        this.refs.set(r.refs);
        this.atBottom = true;
        this.afterRender(() => { this.scrollToBottom(false); this.composer?.focus(); });
        this.refreshUnread();
        // This thread is read now; clear its badge in the list.
        this.threads.update((list) => list.map((t) => (t.id === id ? { ...t, unread_count: 0 } : t)));
      },
      error: (err) => this.loadError.set(
        err?.status === 404 ? "This discussion doesn't exist or you don't have access to it." : apiError(err, 'Could not load the discussion.'),
      ),
    });
  }

  private loadThreads() {
    const fid = this.facilities.selectedId();
    if (!fid) return;
    this.discussions.list(fid).subscribe({
      next: (list) => {
        this.threads.set(list.map((t) => (t.id === this.threadId() ? { ...t, unread_count: 0 } : t)));
        this.listLoaded.set(true);
      },
      error: () => this.listLoaded.set(true),
    });
  }

  /** Fetches messages posted since the last one we have. */
  private poll() {
    if (!this.thread() || this.polling || document.hidden) return;
    const last = this.posts().at(-1);
    if (!last) return;
    this.polling = true;
    this.discussions.newer(this.threadId(), last.id).subscribe({
      next: (r) => {
        this.polling = false;
        if (r.posts.length) {
          this.merge(r);
          this.refreshUnread();
          if (this.atBottom) this.afterRender(() => this.scrollToBottom(true));
          else this.newBelow.set(true);
        }
      },
      error: () => { this.polling = false; },
    });
  }

  private merge(r: PostsPayload) {
    this.refs.update((m) => ({ ...m, ...r.refs }));
    this.posts.update((list) => {
      const byId = new Map(list.map((p) => [p.id, p]));
      for (const p of r.posts) byId.set(p.id, p);
      return [...byId.values()].sort((a, b) => a.id - b.id);
    });
  }

  private refreshUnread() {
    const fid = this.facilities.selectedId();
    if (fid) this.discussions.refreshUnread(fid);
  }

  // ── Scrolling ────────────────────────────────────────────
  onScroll() {
    const el = this.scroller?.nativeElement;
    if (!el) return;
    this.atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (this.atBottom) this.newBelow.set(false);
  }

  scrollToBottom(smooth: boolean) {
    const el = this.scroller?.nativeElement;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    this.atBottom = true;
    this.newBelow.set(false);
  }

  private afterRender(fn: () => void) { setTimeout(fn); }

  // ── Messages ─────────────────────────────────────────────
  reply() {
    const body = this.replyBody.trim();
    if (!body || this.sending()) return;
    this.sending.set(true);
    const id = this.threadId();
    this.discussions.reply(id, body).subscribe({
      next: (r) => {
        this.sending.set(false);
        this.replyBody = '';
        this.merge(r);
        this.afterRender(() => { this.scrollToBottom(true); this.composer?.focus(); });
        const last = r.posts.at(-1);
        if (last) {
          this.threads.update((list) => list.map((t) => (t.id !== id ? t : {
            ...t, last_activity_at: last.created_at,
            last_post: { author: last.author_detail, created_at: last.created_at, body: last.body },
            refs: { ...(t.refs ?? {}), ...r.refs },
          })));
        }
      },
      error: (err) => { this.sending.set(false); this.toast.error(apiError(err, 'Could not send your message.')); },
    });
  }

  isOpening(p: Post) { return this.posts()[0]?.id === p.id; }

  startEdit(p: Post) {
    this.confirmDeletePost.set(null);
    this.editBody = p.body;
    this.editingId.set(p.id);
  }

  saveEdit(p: Post) {
    const body = this.editBody.trim();
    if (!body) return;
    if (body === p.body) { this.editingId.set(null); return; }
    this.saving.set(true);
    this.discussions.editPost(p.id, body).subscribe({
      next: (r) => { this.saving.set(false); this.editingId.set(null); this.merge(r); },
      error: (err) => { this.saving.set(false); this.toast.error(apiError(err, 'Could not save the message.')); },
    });
  }

  deletePost(p: Post) {
    this.discussions.deletePost(p.id).subscribe({
      next: () => {
        this.confirmDeletePost.set(null);
        this.posts.update((list) => list.filter((x) => x.id !== p.id));
        this.toast.show('Message deleted');
      },
      error: (err) => this.toast.error(apiError(err, 'Could not delete the message.')),
    });
  }

  // ── New discussion ───────────────────────────────────────
  onSearch(v: string) {
    this.filter.set(v);
    this.searchResults.set(null);
    this.search$.next(v);
  }

  openNew(tag: string | null = null) {
    this.createError.set('');
    this.newTitle = '';
    this.newBody = '';
    const m = tag?.match(/^(task|note):(\d+)$/);
    if (m) {
      this.newBody = `[[${m[1]}:${m[2]}]] `;
      this.prefillTitle(m[1], Number(m[2]));
    }
    this.creating.set(true);
  }

  /** Suggests a topic from the tagged task or note, once the picker data is in. */
  private prefillTitle(kind: string, id: number, tries = 0) {
    const list = kind === 'task' ? this.tasks() : this.notes();
    if (!list.length && tries < 20) { setTimeout(() => this.prefillTitle(kind, id, tries + 1), 150); return; }
    if (this.newTitle) return;
    if (kind === 'task') {
      const t = this.tasks().find((x) => x.id === id);
      if (t) this.newTitle = `#${t.id} ${t.title}`.slice(0, 200);
    } else {
      const n = this.notes().find((x) => x.id === id);
      if (n) this.newTitle = noteTitle(n.content).slice(0, 200);
    }
  }

  closeNew() {
    this.creating.set(false);
    if (this.route.snapshot.queryParamMap.get('new')) {
      this.router.navigate([], { relativeTo: this.route.firstChild ?? this.route, queryParams: {}, replaceUrl: true });
    }
  }

  create() {
    const fid = this.facilities.selectedId();
    const title = this.newTitle.trim();
    const body = this.newBody.trim();
    if (!fid) return;
    if (!title) { this.createError.set('Give the discussion a topic.'); return; }
    if (!body) { this.createError.set('Write a first message.'); return; }
    this.creatingBusy.set(true);
    this.discussions.create(fid, title, body).subscribe({
      next: (t) => {
        this.creatingBusy.set(false);
        this.creating.set(false);
        this.threads.update((list) => [t, ...list.filter((x) => x.id !== t.id)]);
        this.router.navigate(['/discussions', t.id], { replaceUrl: !!this.route.snapshot.queryParamMap.get('new') });
      },
      error: (err) => { this.createError.set(apiError(err)); this.creatingBusy.set(false); },
    });
  }

  // ── Thread actions ───────────────────────────────────────
  togglePin() {
    const th = this.thread();
    this.menuOpen.set(false);
    if (!th) return;
    this.discussions.update(th.id, { pinned: !th.pinned }).subscribe({
      next: (t) => { this.thread.set(t); this.loadThreads(); this.toast.show(t.pinned ? 'Pinned to the top' : 'Unpinned'); },
      error: (err) => this.toast.error(apiError(err)),
    });
  }

  startRename() {
    this.menuOpen.set(false);
    this.titleDraft = this.thread()?.title ?? '';
    this.renaming.set(true);
  }

  saveTitle() {
    const th = this.thread();
    const title = this.titleDraft.trim();
    if (!th || !title) return;
    this.discussions.update(th.id, { title }).subscribe({
      next: (t) => {
        this.thread.set(t);
        this.renaming.set(false);
        this.threads.update((list) => list.map((x) => (x.id === t.id ? { ...x, title: t.title } : x)));
      },
      error: (err) => this.toast.error(apiError(err)),
    });
  }

  deleteThread() {
    const th = this.thread();
    if (!th) return;
    this.discussions.delete(th.id).subscribe({
      next: () => {
        this.toast.show('Discussion deleted');
        this.refreshUnread();
        this.router.navigate(['/discussions']);
      },
      error: (err) => this.toast.error(apiError(err, 'Could not delete the discussion.')),
    });
  }

  copyLink() {
    this.menuOpen.set(false);
    navigator.clipboard?.writeText(`${location.origin}/discussions/${this.threadId()}`).then(
      () => this.toast.show('Link copied'),
      () => this.toast.error('Could not copy the link.'),
    );
  }

  mentionsMe(p: Post) {
    const id = this.me()?.id;
    return !!id && p.author !== id && p.body.includes(`[[user:${id}]]`);
  }

  /** "You: …" / "Alex: …" preview of the latest message. */
  preview(t: Thread) {
    const lp = t.last_post;
    if (!lp) return '';
    const who = lp.author.id === this.me()?.id ? 'You' : (lp.author.first_name || displayName(lp.author));
    return `${who}: ${stripTags(lp.body ?? '', t.refs).replace(/\s+/g, ' ').trim()}`;
  }

  shortTime(iso: string) {
    const d = new Date(iso);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  @HostListener('document:click')
  onDocClick() { this.menuOpen.set(false); }

  @HostListener('document:keydown.escape')
  onEscape() {
    if (this.creating()) this.closeNew();
    else if (this.menuOpen()) this.menuOpen.set(false);
    else if (this.renaming()) this.renaming.set(false);
    else if (this.editingId()) this.editingId.set(null);
    else if (this.confirmDeletePost()) this.confirmDeletePost.set(null);
  }

  /** Avatar letter: the first letter or digit of the title ("#4 Ship…" → "S"). */
  letter(title: string) {
    const words = title.replace(/^#\d+\s*/, '');
    return (words.match(/[\p{L}\p{N}]/u)?.[0] ?? '#').toUpperCase();
  }

  name = displayName;
  ini = initials;
}

function gap(a: Post, b: Post) {
  return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
}

/** "Today", "Yesterday", or "Thursday, Dec 4". */
function dayLabel(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, {
    weekday: 'long', month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}
