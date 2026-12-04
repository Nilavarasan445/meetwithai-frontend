import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { AutofocusDirective } from '../../../shared/autofocus.directive';
import { IconComponent } from '../../../shared/icon.component';
import { AuthLayoutComponent } from '../auth-layout.component';

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [FormsModule, RouterLink, IconComponent, AutofocusDirective, AuthLayoutComponent],
  template: `
    <app-auth-layout>
      <h1>Create your account</h1>
      <p class="lead">If a teammate invited you, use the email they invited.</p>

      @if (error()) {
        <div class="alert alert-error" role="alert"><app-icon name="alert" /> {{ error() }}</div>
      }

      <form (ngSubmit)="submit()" novalidate>
        <div class="field-row">
          <div class="field">
            <label class="label" for="first">First name</label>
            <input id="first" class="input" name="first" [(ngModel)]="firstName" autocomplete="given-name" appAutofocus />
          </div>
          <div class="field">
            <label class="label" for="last">Last name</label>
            <input id="last" class="input" name="last" [(ngModel)]="lastName" autocomplete="family-name" />
          </div>
        </div>
        <div class="field">
          <label class="label" for="email">Email <span class="req">*</span></label>
          <input id="email" class="input" type="email" name="email" [(ngModel)]="email" autocomplete="email" required
                 [attr.aria-invalid]="!!fieldErrors().email" aria-describedby="email-err" />
          @if (fieldErrors().email) { <span id="email-err" class="field-error">{{ fieldErrors().email }}</span> }
        </div>
        <div class="field">
          <label class="label" for="password">Password <span class="req">*</span></label>
          <div class="pw">
            <input id="password" class="input" [type]="showPw() ? 'text' : 'password'" name="password"
                   [(ngModel)]="password" autocomplete="new-password" required
                   [attr.aria-invalid]="!!fieldErrors().password" aria-describedby="pw-help" />
            <button type="button" class="btn btn-ghost btn-icon btn-sm pw-toggle" (click)="showPw.set(!showPw())"
                    [attr.aria-label]="showPw() ? 'Hide password' : 'Show password'">
              <app-icon [name]="showPw() ? 'eye-off' : 'eye'" />
            </button>
          </div>
          @if (fieldErrors().password) {
            <span id="pw-help" class="field-error">{{ fieldErrors().password }}</span>
          } @else {
            <span id="pw-help" class="hint">At least 8 characters.</span>
          }
        </div>
        <button class="btn btn-primary btn-lg btn-block submit" type="submit" [disabled]="loading() || !email || !password">
          @if (loading()) { <span class="spinner"></span> Creating account… } @else { Create account }
        </button>
      </form>

      <p class="switch">Already have an account? <a routerLink="/auth/login">Sign in</a></p>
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
export class RegisterComponent {
  private auth = inject(AuthService);
  private router = inject(Router);

  firstName = '';
  lastName = '';
  email = '';
  password = '';
  showPw = signal(false);
  loading = signal(false);
  error = signal('');
  fieldErrors = signal<{ email?: string; password?: string }>({});

  submit() {
    if (!this.email || !this.password) return;
    this.loading.set(true);
    this.error.set('');
    this.fieldErrors.set({});
    // The form has a single password field; it's sent as both values the API expects.
    this.auth.register(this.email.trim(), this.password, this.password, this.firstName.trim(), this.lastName.trim())
      .subscribe({
        next: () => this.router.navigate(['/facilities']),
        error: (err) => {
          const body = err?.error ?? {};
          const fe = {
            email: Array.isArray(body.email) ? String(body.email[0]).replace('user with this email', 'An account with this email') : undefined,
            password: Array.isArray(body.password) ? body.password.join(' ') : undefined,
          };
          this.fieldErrors.set(fe);
          if (!fe.email && !fe.password) {
            this.error.set(err?.status === 0 ? "Can't reach the server. Check your connection and try again." : 'Could not create the account. Please try again.');
          }
          this.loading.set(false);
        },
      });
  }
}
