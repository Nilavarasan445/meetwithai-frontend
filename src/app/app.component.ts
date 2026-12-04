import { Component, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterOutlet, RouterLink, RouterLinkActive, Router, NavigationEnd } from '@angular/router';
import { AuthService } from './core/services/auth.service';
import { FacilityService } from './core/services/facility.service';
import { filter } from 'rxjs';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <div class="app-shell" [class.auth-mode]="!isLoggedIn() || isFacilityPage()">
      <!-- Sidebar - only shown when logged in and NOT on facilities page -->
      <aside class="sidebar" *ngIf="isLoggedIn() && !isFacilityPage()">
        <div class="brand">◈ MeetAI</div>
        <div class="brand-sub">INTELLIGENCE PLATFORM</div>

        <div class="facility-switcher" *ngIf="isLoggedIn() && selectedFacility()">
          <div class="label">WORKSPACE</div>
          <div class="current-facility" (click)="switchFacility()">
            <span class="facility-name">{{ selectedFacility()?.name }}</span>
            <span class="switch-icon">⇄</span>
          </div>
        </div>

        <nav class="nav">
          <a routerLink="/tasks" routerLinkActive="active" class="nav-item">
            <span class="nav-icon">▦</span> Task Board
          </a>
          <a routerLink="/notes" routerLinkActive="active" class="nav-item">
            <span class="nav-icon">✎</span> Notes
          </a>
        </nav>

        <div class="sidebar-footer">
          <div class="user-info" *ngIf="user()">
            <div class="user-avatar">{{ initials() }}</div>
            <div>
              <div class="user-name">{{ user()?.first_name || user()?.email }}</div>
              <div class="user-plan">{{ user()?.email }}</div>
            </div>
          </div>
          <button class="logout-btn" (click)="logout()">Sign Out</button>
        </div>
      </aside>

      <main class="main-content" [class.full-width]="!isLoggedIn()">
        <router-outlet></router-outlet>
      </main>
    </div>
  `,
  styles: [`
    * { box-sizing:border-box; margin:0; padding:0; }
    :host { display:block; }
    .app-shell { display:flex; min-height:100vh; background:var(--bg); }
    .auth-mode { display:block; }

    .sidebar {
      width:220px; min-height:100vh; background:var(--surface);
      border-right:1px solid var(--border);
      display:flex; flex-direction:column;
      padding:32px 16px; position:fixed; top:0; left:0; bottom:0; z-index:100;
      font-family:var(--sans);
    }
    .brand { color:var(--accent); font-size:20px; font-weight:700; letter-spacing:-1px; font-family:var(--mono); }
    .brand-sub { color:var(--muted); font-size:9px; letter-spacing:2px; margin-top:2px; margin-bottom:12px; opacity:0.5; }

    .facility-switcher { margin-bottom:24px; padding:12px; background:var(--bg); border:1px solid var(--border); border-radius:10px; cursor:pointer; }
    .facility-switcher:hover { border-color:var(--accent); }
    .facility-switcher .label { color:var(--muted); font-size:9px; font-weight:700; letter-spacing:1px; margin-bottom:4px; font-family:var(--mono); }
    .facility-switcher .current-facility { display:flex; align-items:center; justify-content:space-between; gap:8px; }
    .facility-switcher .facility-name { color:var(--text); font-size:12px; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .facility-switcher .switch-icon { color:var(--accent); font-size:14px; }

    .nav { display:flex; flex-direction:column; gap:2px; flex:1; }
    .nav-item {
      display:flex; align-items:center; gap:10px;
      color:var(--muted); font-size:13px; font-weight:500;
      padding:10px 12px; border-radius:8px; text-decoration:none;
      border-left:2px solid transparent; transition:all 0.15s;
    }
    .nav-item:hover { color:var(--text); background:rgba(255,59,92,0.07); }
    .nav-item.active { color:var(--accent); background:var(--accent-dim); border-left-color:var(--accent); }
    .nav-icon { opacity:0.6; }

    .sidebar-footer { padding-top:20px; border-top:1px solid var(--border); }
    .user-info { display:flex; align-items:center; gap:10px; margin-bottom:12px; }
    .user-avatar { width:32px; height:32px; border-radius:50%; background:var(--accent); display:flex; align-items:center; justify-content:center; color:#fff; font-size:12px; font-weight:700; flex-shrink:0; font-family:var(--mono); }
    .user-name { color:var(--text); font-size:12px; font-weight:500; }
    .user-plan { color:var(--muted); font-size:9px; letter-spacing:1px; font-family:var(--mono); }
    .logout-btn { width:100%; background:transparent; border:1px solid var(--border); color:var(--muted); border-radius:8px; padding:8px; font-family:var(--sans); font-size:11px; cursor:pointer; transition:all 0.15s; }
    .logout-btn:hover { border-color:var(--accent); color:var(--accent); }

    .main-content { margin-left:220px; flex:1; padding:48px 48px 48px 40px; min-height:100vh; }
    .main-content.full-width { margin-left:0; padding:0; }

  `],
})
export class AppComponent {
  isLoggedIn = this.auth.isLoggedIn;
  user = this.auth.user;
  selectedFacility = this.facilityService.selectedFacility;
  isFacilityPage = signal(false);

  initials = computed(() => {
    const u = this.auth.user();
    if (!u) return '?';
    const first = u.first_name?.[0] || '';
    const last = u.last_name?.[0] || '';
    return `${first}${last}`.toUpperCase() || u.email[0].toUpperCase();
  });

  constructor(
    private auth: AuthService,
    private facilityService: FacilityService,
    private router: Router
  ) {
    this.router.events.pipe(
      filter(event => event instanceof NavigationEnd)
    ).subscribe((event: any) => {
      this.isFacilityPage.set(event.url.includes('/facilities'));
    });
  }

  logout() { this.auth.logout(); }

  switchFacility() {
    this.router.navigate(['/facilities']);
  }
}
