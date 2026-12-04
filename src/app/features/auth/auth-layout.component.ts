import { Component } from '@angular/core';
import { IconComponent } from '../../shared/icon.component';

/** Two-column frame for the sign-in and sign-up pages. */
@Component({
  selector: 'app-auth-layout',
  standalone: true,
  imports: [IconComponent],
  template: `
    <div class="auth">
      <section class="pitch" aria-hidden="true">
        <div class="brand"><span class="logo">M</span> MeetAI</div>
        <div class="pitch-body">
          <h2>Plan the work. Share the context. Ship together.</h2>
          <ul>
            <li><app-icon name="board" [size]="18" /> A shared board for every workspace</li>
            <li><app-icon name="note" [size]="18" /> Team notes you can turn into tasks</li>
            <li><app-icon name="users" [size]="18" /> Invite teammates by email, with roles</li>
          </ul>
        </div>
        <p class="foot">Built for small developer teams.</p>
      </section>

      <section class="form-side">
        <div class="form-wrap">
          <div class="mobile-brand"><span class="logo">M</span> MeetAI</div>
          <ng-content />
        </div>
      </section>
    </div>
  `,
  styles: [`
    .auth { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 6fr); min-height: 100dvh; }
    .pitch {
      display: flex; flex-direction: column; justify-content: space-between; padding: 40px 48px;
      background: #0f172a; color: #e2e8f0;
      background-image: radial-gradient(circle at 20% 0%, rgba(20, 184, 166, 0.18), transparent 50%);
    }
    .brand, .mobile-brand { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: var(--text-md); }
    .brand { color: #fff; }
    .logo {
      width: 28px; height: 28px; border-radius: 8px; background: var(--primary); color: #fff;
      display: inline-flex; align-items: center; justify-content: center; font-size: 14px;
    }
    .pitch-body h2 { font-size: 28px; line-height: 1.25; letter-spacing: -0.02em; color: #fff; max-width: 420px; text-wrap: balance; }
    ul { list-style: none; padding: 0; margin: 28px 0 0; display: flex; flex-direction: column; gap: 14px; }
    li { display: flex; align-items: center; gap: 12px; color: #cbd5e1; }
    li app-icon { color: #5eead4; }
    .foot { color: #94a3b8; font-size: var(--text-sm); }

    .form-side { display: flex; align-items: center; justify-content: center; padding: 40px 24px; background: var(--surface); }
    .form-wrap { width: 100%; max-width: 380px; }
    .mobile-brand { display: none; margin-bottom: 32px; }

    @media (max-width: 900px) {
      .auth { grid-template-columns: 1fr; }
      .pitch { display: none; }
      .form-side { align-items: flex-start; padding-top: 48px; }
      .mobile-brand { display: flex; }
    }
  `],
})
export class AuthLayoutComponent {}
