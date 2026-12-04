import { Component, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { FacilityService } from '../../core/services/facility.service';
import { Facility, apiError, displayName, initials } from '../../core/models/models';
import { AutofocusDirective } from '../../shared/autofocus.directive';
import { IconComponent } from '../../shared/icon.component';
import { ToastService } from '../../shared/toast';

@Component({
  selector: 'app-facility-list',
  standalone: true,
  imports: [FormsModule, IconComponent, AutofocusDirective],
  template: `
    <header class="bar">
      <div class="brand"><span class="logo" aria-hidden="true">M</span> MeetAI</div>
      <div class="me">
        <span class="avatar" aria-hidden="true">{{ userInitials() }}</span>
        <span class="me-name">{{ userName() }}</span>
        <button class="btn btn-ghost btn-sm" (click)="auth.logout()">
          <app-icon name="log-out" /> Sign out
        </button>
      </div>
    </header>

    <div class="page page-narrow">
      <div class="page-header">
        <div>
          <h1>Your workspaces</h1>
          <p>Each workspace has its own board, notes and team.</p>
        </div>
        @if (list().length) {
          <button class="btn btn-primary" (click)="openCreate()"><app-icon name="plus" /> New workspace</button>
        }
      </div>

      @if (!facilities.loaded() && loading()) {
        <div class="grid">
          @for (i of [1, 2, 3]; track i) { <div class="skeleton sk-card"></div> }
        </div>
      } @else if (loadError()) {
        <div class="alert alert-error" role="alert">
          <app-icon name="alert" /> {{ loadError() }}
          <button class="btn btn-sm retry" (click)="load()">Retry</button>
        </div>
      } @else if (!list().length) {
        <div class="card empty">
          <div class="empty-icon"><app-icon name="layers" [size]="22" /></div>
          <h3>Create your first workspace</h3>
          <p>A workspace holds your team's board and notes. You can invite people once it's created.
             If someone invited you, ask them to check they used <strong>{{ auth.user()?.email }}</strong>.</p>
          <button class="btn btn-primary" (click)="openCreate()"><app-icon name="plus" /> New workspace</button>
        </div>
      } @else {
        <ul class="grid" role="list">
          @for (f of list(); track f.id) {
            <li>
              <button class="ws-card card" (click)="open(f)">
                <span class="ws-mark" aria-hidden="true">{{ f.name[0] }}</span>
                <span class="ws-body">
                  <span class="ws-name">{{ f.name }}</span>
                  @if (f.description) { <span class="ws-desc">{{ f.description }}</span> }
                  <span class="ws-meta">
                    <span class="badge" [class.badge-primary]="f.my_role !== 'member'">{{ f.my_role }}</span>
                    <span class="subtle"><app-icon name="users" [size]="13" /> {{ f.member_count }}
                      {{ f.member_count === 1 ? 'member' : 'members' }}</span>
                  </span>
                </span>
                <app-icon name="arrow-right" class="go" />
              </button>
            </li>
          }
        </ul>
      }
    </div>

    @if (creating()) {
      <div class="overlay" (click)="creating.set(false)">
        <form class="modal modal-sm" role="dialog" aria-modal="true" aria-labelledby="new-ws-title"
              (click)="$event.stopPropagation()" (ngSubmit)="create()">
          <div class="modal-header">
            <h2 id="new-ws-title">New workspace</h2>
            <button type="button" class="btn btn-ghost btn-icon btn-sm" (click)="creating.set(false)" aria-label="Close">
              <app-icon name="x" />
            </button>
          </div>
          <div class="modal-body">
            @if (createError()) {
              <div class="alert alert-error" role="alert"><app-icon name="alert" /> {{ createError() }}</div>
            }
            <div class="field">
              <label class="label" for="ws-name">Name <span class="req">*</span></label>
              <input id="ws-name" class="input" name="name" [(ngModel)]="name" maxlength="255"
                     placeholder="e.g. Platform team" required appAutofocus />
            </div>
            <div class="field">
              <label class="label" for="ws-desc">Description</label>
              <textarea id="ws-desc" class="textarea" name="desc" [(ngModel)]="description" rows="3"
                        placeholder="What does this team work on?"></textarea>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" (click)="creating.set(false)">Cancel</button>
            <button type="submit" class="btn btn-primary" [disabled]="saving() || !name.trim()">
              @if (saving()) { <span class="spinner"></span> } Create workspace
            </button>
          </div>
        </form>
      </div>
    }
  `,
  styles: [`
    .bar {
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      height: 60px; padding: 0 24px; background: var(--surface); border-bottom: 1px solid var(--border);
    }
    .brand { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: var(--text-md); }
    .logo {
      width: 28px; height: 28px; border-radius: 8px; background: var(--primary); color: #fff;
      display: inline-flex; align-items: center; justify-content: center; font-size: 14px;
    }
    .me { display: flex; align-items: center; gap: 10px; }
    .me-name { font-weight: 600; font-size: var(--text-sm); }
    @media (max-width: 640px) { .me-name { display: none; } .bar { padding: 0 12px; } }

    .page { padding-top: 40px; }
    .grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
    .sk-card { height: 96px; border-radius: var(--radius-lg); }
    .ws-card {
      display: flex; align-items: center; gap: 14px; width: 100%; height: 100%;
      padding: 16px; text-align: left; transition: border-color var(--dur-fast), box-shadow var(--dur-fast);
    }
    .ws-card:hover { border-color: var(--primary-soft-border); box-shadow: var(--shadow); }
    .ws-card:hover .go { color: var(--primary); transform: translateX(2px); }
    .ws-mark {
      width: 40px; height: 40px; border-radius: 10px; flex-shrink: 0;
      display: flex; align-items: center; justify-content: center;
      background: var(--primary-soft); color: var(--primary); border: 1px solid var(--primary-soft-border);
      font-weight: 700; font-size: 16px; text-transform: uppercase;
    }
    .ws-body { display: flex; flex-direction: column; gap: 4px; flex: 1; min-width: 0; }
    .ws-name { font-weight: 650; font-size: var(--text-md); overflow-wrap: anywhere; }
    .ws-desc { color: var(--text-2); font-size: var(--text-sm); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .ws-meta { display: flex; align-items: center; gap: 10px; margin-top: 2px; font-size: var(--text-xs); }
    .ws-meta .subtle { display: inline-flex; align-items: center; gap: 4px; }
    .badge { text-transform: capitalize; }
    .go { color: var(--text-3); transition: transform var(--dur-fast), color var(--dur-fast); }
    .retry { margin-left: auto; }
    .empty strong { color: var(--text); font-weight: 600; white-space: nowrap; }
  `],
})
export class FacilityListComponent implements OnInit {
  auth = inject(AuthService);
  facilities = inject(FacilityService);
  private router = inject(Router);
  private toast = inject(ToastService);

  list = this.facilities.facilities;
  loading = signal(true);
  loadError = signal('');
  creating = signal(false);
  saving = signal(false);
  createError = signal('');
  name = '';
  description = '';

  userName = computed(() => displayName(this.auth.user()));
  userInitials = computed(() => initials(this.auth.user()));

  ngOnInit() { this.load(); }

  @HostListener('document:keydown.escape')
  onEscape() { this.creating.set(false); }

  load() {
    this.loading.set(true);
    this.loadError.set('');
    this.facilities.refresh().subscribe({
      next: () => this.loading.set(false),
      error: (err) => { this.loadError.set(apiError(err, 'Could not load your workspaces.')); this.loading.set(false); },
    });
  }

  open(f: Facility) {
    this.facilities.select(f);
    this.router.navigate(['/dashboard']);
  }

  openCreate() {
    this.name = '';
    this.description = '';
    this.createError.set('');
    this.creating.set(true);
  }

  create() {
    if (!this.name.trim()) return;
    this.saving.set(true);
    this.facilities.create({ name: this.name.trim(), description: this.description.trim() }).subscribe({
      next: (f) => {
        this.saving.set(false);
        this.creating.set(false);
        this.toast.show(`Created “${f.name}”`);
        this.open(f);
      },
      error: (err) => { this.createError.set(apiError(err)); this.saving.set(false); },
    });
  }
}
