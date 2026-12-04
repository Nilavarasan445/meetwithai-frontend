import { Component, HostListener, computed, effect, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from './core/services/auth.service';
import { DiscussionService } from './core/services/discussion.service';
import { FacilityService } from './core/services/facility.service';
import { Facility, displayName, initials } from './core/models/models';
import { IconComponent } from './shared/icon.component';
import { ToastsComponent } from './shared/toast';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent, ToastsComponent],
  template: `
    <a class="skip-link" href="#main">Skip to content</a>

    @if (showShell()) {
      <div class="shell">
        <!-- Mobile top bar -->
        <header class="topbar">
          <button class="btn btn-ghost btn-icon" (click)="navOpen.set(true)" aria-label="Open menu">
            <app-icon name="menu" [size]="20" />
          </button>
          <span class="topbar-title">{{ workspace()?.name }}</span>
        </header>

        @if (navOpen()) {
          <div class="scrim" (click)="navOpen.set(false)" aria-hidden="true"></div>
        }

        <aside class="sidebar" [class.open]="navOpen()" aria-label="Main">
          <div class="brand">
            <span class="logo" aria-hidden="true">M</span>
            <span class="brand-name">MeetAI</span>
            <button class="btn btn-ghost btn-icon btn-sm close-nav" (click)="navOpen.set(false)" aria-label="Close menu">
              <app-icon name="x" />
            </button>
          </div>

          <!-- Workspace switcher -->
          <div class="switcher">
            <button class="switcher-btn" (click)="toggleSwitcher($event)"
                    [attr.aria-expanded]="switcherOpen()" aria-haspopup="menu">
              <span class="ws-mark" aria-hidden="true">{{ wsInitial() }}</span>
              <span class="ws-text">
                <span class="ws-name">{{ workspace()?.name }}</span>
                <span class="ws-role">{{ roleLabel() }}</span>
              </span>
              <app-icon name="chevrons-up-down" [size]="14" class="subtle" />
            </button>

            @if (switcherOpen()) {
              <div class="menu switcher-menu" role="menu" (click)="$event.stopPropagation()">
                <div class="menu-label">Workspaces</div>
                @for (f of facilities.facilities(); track f.id) {
                  <button class="menu-item" role="menuitem" (click)="switchTo(f)">
                    <span class="ws-mark sm" aria-hidden="true">{{ f.name[0] }}</span>
                    <span class="grow">{{ f.name }}</span>
                    @if (f.id === workspace()?.id) { <app-icon name="check" [size]="14" class="primary" /> }
                  </button>
                }
                <div class="menu-sep"></div>
                <a class="menu-item" role="menuitem" routerLink="/facilities" (click)="closeMenus()">
                  <app-icon name="layers" /> All workspaces
                </a>
              </div>
            }
          </div>

          <nav class="nav">
            <a routerLink="/dashboard" routerLinkActive="active" class="nav-item" (click)="navOpen.set(false)">
              <app-icon name="home" [size]="18" /> Dashboard
            </a>
            <a routerLink="/tasks" routerLinkActive="active" class="nav-item" (click)="navOpen.set(false)">
              <app-icon name="board" [size]="18" /> Board
            </a>
            <a routerLink="/notes" routerLinkActive="active" class="nav-item" (click)="navOpen.set(false)">
              <app-icon name="note" [size]="18" /> Notes
            </a>
            <a routerLink="/discussions" routerLinkActive="active" class="nav-item" (click)="navOpen.set(false)">
              <app-icon name="messages" [size]="18" /> Discussions
              @if (unread()) {
                <span class="count unread" [attr.aria-label]="unread() + ' with new messages'">{{ unread() }}</span>
              }
            </a>
            <a routerLink="/team" routerLinkActive="active" class="nav-item" (click)="navOpen.set(false)">
              <app-icon name="users" [size]="18" /> Team
              @if (workspace()?.member_count) {
                <span class="count">{{ workspace()?.member_count }}</span>
              }
            </a>
          </nav>

          <div class="account">
            <span class="avatar" aria-hidden="true">{{ userInitials() }}</span>
            <span class="account-text">
              <span class="account-name">{{ userName() }}</span>
              <span class="account-email">{{ auth.user()?.email }}</span>
            </span>
            <button class="btn btn-ghost btn-icon btn-sm" (click)="auth.logout()" aria-label="Sign out" title="Sign out">
              <app-icon name="log-out" />
            </button>
          </div>
        </aside>

        <main id="main" class="main" tabindex="-1">
          <router-outlet />
        </main>
      </div>
    } @else {
      <main id="main" tabindex="-1"><router-outlet /></main>
    }

    <app-toasts />
  `,
  styles: [`
    .shell { min-height: 100dvh; }
    .main { margin-left: 248px; min-height: 100dvh; outline: none; }
    main:focus { outline: none; }

    .sidebar {
      position: fixed; inset: 0 auto 0 0; width: 248px; z-index: var(--z-sidebar);
      display: flex; flex-direction: column; gap: 4px;
      padding: 16px 12px; background: var(--surface); border-right: 1px solid var(--border);
    }
    .brand { display: flex; align-items: center; gap: 10px; padding: 4px 8px 16px; }
    .logo {
      width: 28px; height: 28px; border-radius: 8px; background: var(--primary); color: #fff;
      display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 14px;
    }
    .brand-name { font-weight: 700; font-size: var(--text-md); letter-spacing: -0.01em; flex: 1; }
    .close-nav { display: none; }

    .switcher { position: relative; margin-bottom: 12px; }
    .switcher-btn {
      display: flex; align-items: center; gap: 10px; width: 100%;
      padding: 8px; border: 1px solid var(--border); border-radius: var(--radius);
      background: var(--surface); text-align: left;
      transition: border-color var(--dur-fast), background var(--dur-fast);
    }
    .switcher-btn:hover { background: var(--surface-hover); }
    .ws-mark {
      width: 28px; height: 28px; border-radius: 7px; flex-shrink: 0;
      display: flex; align-items: center; justify-content: center;
      background: var(--surface-2); border: 1px solid var(--border);
      font-weight: 700; font-size: 12px; text-transform: uppercase; color: var(--text-2);
    }
    .ws-mark.sm { width: 22px; height: 22px; font-size: 10px; border-radius: 6px; }
    .ws-text { display: flex; flex-direction: column; min-width: 0; flex: 1; }
    .ws-name { font-weight: 600; font-size: var(--text-sm); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ws-role { font-size: var(--text-xs); color: var(--text-3); }
    .switcher-menu { top: calc(100% + 4px); left: 0; right: 0; max-height: 320px; overflow-y: auto; }
    .grow { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .primary { color: var(--primary); }
    a.menu-item:hover { text-decoration: none; }

    .nav { display: flex; flex-direction: column; gap: 2px; flex: 1; }
    .nav-item {
      display: flex; align-items: center; gap: 10px; height: 36px; padding: 0 10px;
      border-radius: var(--radius); color: var(--text-2); font-weight: 600; font-size: var(--text-base);
      transition: background var(--dur-fast), color var(--dur-fast);
    }
    .nav-item:hover { background: var(--surface-hover); color: var(--text); text-decoration: none; }
    .nav-item.active { background: var(--primary-soft); color: var(--primary); }
    .count {
      margin-left: auto; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px;
      background: var(--surface-2); color: var(--text-2); font-size: 11px; font-weight: 600;
      display: inline-flex; align-items: center; justify-content: center;
    }
    .nav-item.active .count { background: #ccfbf1; color: var(--primary); }
    .count.unread, .nav-item.active .count.unread { background: var(--primary); color: var(--on-primary); }

    .account {
      display: flex; align-items: center; gap: 10px;
      padding: 12px 4px 0 8px; border-top: 1px solid var(--border);
    }
    .account-text { display: flex; flex-direction: column; min-width: 0; flex: 1; }
    .account-name { font-size: var(--text-sm); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .account-email { font-size: var(--text-xs); color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    .topbar, .scrim { display: none; }

    @media (max-width: 1023px) {
      .main { margin-left: 0; }
      .topbar {
        display: flex; align-items: center; gap: 8px; height: 56px; padding: 0 8px;
        position: sticky; top: 0; z-index: 30;
        background: rgba(248, 250, 252, 0.9); backdrop-filter: blur(8px);
        border-bottom: 1px solid var(--border);
      }
      .topbar-title { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .sidebar {
        transform: translateX(-100%); transition: transform var(--dur) var(--ease-out);
        box-shadow: var(--shadow-lg);
      }
      .sidebar.open { transform: none; }
      .close-nav { display: inline-flex; }
      .scrim { display: block; position: fixed; inset: 0; z-index: 35; background: rgba(15, 23, 42, 0.35); }
    }
  `],
})
export class AppComponent {
  auth = inject(AuthService);
  facilities = inject(FacilityService);
  private router = inject(Router);
  private discussions = inject(DiscussionService);

  unread = this.discussions.unread;
  private url = signal(this.router.url);
  navOpen = signal(false);
  switcherOpen = signal(false);

  workspace = this.facilities.selectedFacility;
  showShell = computed(() => {
    const u = this.url();
    return this.auth.isLoggedIn() && !!this.workspace() && !u.startsWith('/auth') && !u.startsWith('/facilities');
  });
  wsInitial = computed(() => this.workspace()?.name?.[0] ?? '?');
  roleLabel = computed(() => {
    const r = this.workspace()?.my_role;
    return r ? r[0].toUpperCase() + r.slice(1) : '';
  });
  userName = computed(() => displayName(this.auth.user()));
  userInitials = computed(() => initials(this.auth.user()));

  constructor() {
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe((e) => {
      this.url.set((e as NavigationEnd).urlAfterRedirects);
      this.closeMenus();
      this.navOpen.set(false);
    });

    // Keep the workspace list fresh whenever someone is signed in. If the selected
    // workspace disappeared (deleted, or you were removed), send them to pick another.
    effect(() => {
      if (!this.auth.isLoggedIn()) return;
      this.facilities.refresh().subscribe({
        next: () => {
          const needsWorkspace = ['/dashboard', '/tasks', '/notes', '/team', '/discussions'].some((p) => this.url().startsWith(p));
          if (!this.facilities.selectedFacility() && needsWorkspace) this.router.navigate(['/facilities']);
        },
      });
    }, { allowSignalWrites: true });

    // Unread discussions badge: on workspace change, then every 30 seconds.
    effect(() => {
      const id = this.facilities.currentId();
      if (!id || !this.auth.isLoggedIn()) { this.discussions.unread.set(0); return; }
      this.discussions.refreshUnread(id);
    }, { allowSignalWrites: true });
    setInterval(() => {
      const id = this.workspace()?.id;
      if (id && this.auth.isLoggedIn() && !document.hidden) this.discussions.refreshUnread(id);
    }, 30000);
  }

  toggleSwitcher(e: Event) {
    e.stopPropagation();
    this.switcherOpen.update((v) => !v);
  }

  switchTo(f: Facility) {
    this.facilities.select(f);
    this.closeMenus();
    this.navOpen.set(false);
  }

  closeMenus() { this.switcherOpen.set(false); }

  @HostListener('document:click') onDocClick() { this.closeMenus(); }
  @HostListener('document:keydown.escape') onEscape() {
    this.closeMenus();
    this.navOpen.set(false);
  }
}
