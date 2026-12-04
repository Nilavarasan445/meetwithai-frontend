import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { FacilityService } from '../../../core/services/facility.service';
import { apiError } from '../../../core/models/models';
import { AutofocusDirective } from '../../../shared/autofocus.directive';
import { IconComponent } from '../../../shared/icon.component';
import { AuthLayoutComponent } from '../auth-layout.component';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule, RouterLink, IconComponent, AutofocusDirective, AuthLayoutComponent],
  template: `
    <app-auth-layout>
      <h1>Welcome back</h1>
      <p class="lead">Sign in to your workspaces.</p>

      @if (error()) {
        <div class="alert alert-error" role="alert"><app-icon name="alert" /> {{ error() }}</div>
      }

      <form (ngSubmit)="submit()" #f="ngForm" novalidate>
        <div class="field">
          <label class="label" for="email">Email</label>
          <input id="email" class="input" type="email" name="email" [(ngModel)]="email"
                 autocomplete="email" required appAutofocus />
        </div>
        <div class="field">
          <label class="label" for="password">Password</label>
          <div class="pw">
            <input id="password" class="input" [type]="showPw() ? 'text' : 'password'" name="password"
                   [(ngModel)]="password" autocomplete="current-password" required />
            <button type="button" class="btn btn-ghost btn-icon btn-sm pw-toggle" (click)="showPw.set(!showPw())"
                    [attr.aria-label]="showPw() ? 'Hide password' : 'Show password'">
              <app-icon [name]="showPw() ? 'eye-off' : 'eye'" />
            </button>
          </div>
        </div>
        <button class="btn btn-primary btn-lg btn-block submit" type="submit" [disabled]="loading() || !email || !password">
          @if (loading()) { <span class="spinner"></span> Signing in… } @else { Sign in }
        </button>
      </form>

      <p class="switch">New here? <a routerLink="/auth/register">Create an account</a></p>
    </app-auth-layout>
  `,
  styles: [`
    h1 { font-size: var(--text-2xl); }
    .lead { color: var(--text-2); margin: 6px 0 28px; }
    .alert { margin-bottom: 20px; }
    .pw { position: relative; }
    .pw .input { padding-right: 44px; }
    .pw-toggle { position: absolute; right: 5px; top: 50%; transform: translateY(-50%); }
    .submit { margin-top: 24px; }
    .switch { margin-top: 24px; text-align: center; color: var(--text-2); }
  `],
})
export class LoginComponent {
  private auth = inject(AuthService);
  private facilities = inject(FacilityService);
  private router = inject(Router);

  email = '';
  password = '';
  showPw = signal(false);
  loading = signal(false);
  error = signal('');

  submit() {
    if (!this.email || !this.password) return;
    this.loading.set(true);
    this.error.set('');
    this.auth.login(this.email.trim(), this.password).subscribe({
      next: () => this.router.navigate([this.facilities.selectedFacility() ? '/dashboard' : '/facilities']),
      error: (err) => {
        this.error.set(err?.status === 400 ? 'That email and password don’t match. Try again.' : apiError(err));
        this.loading.set(false);
      },
    });
  }
}
