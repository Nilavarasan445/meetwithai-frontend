import { Component, Injectable, inject, signal } from '@angular/core';
import { IconComponent } from './icon.component';

export interface Toast {
  id: number;
  message: string;
  kind: 'success' | 'error';
  action?: { label: string; run: () => void };
}

@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly toasts = signal<Toast[]>([]);
  private nextId = 1;

  show(message: string, kind: Toast['kind'] = 'success', action?: Toast['action']) {
    const id = this.nextId++;
    this.toasts.update((t) => [...t, { id, message, kind, action }]);
    setTimeout(() => this.dismiss(id), action ? 6000 : 4000);
  }

  error(message: string) { this.show(message, 'error'); }

  dismiss(id: number) {
    this.toasts.update((t) => t.filter((x) => x.id !== id));
  }
}

@Component({
  selector: 'app-toasts',
  standalone: true,
  imports: [IconComponent],
  template: `
    <div class="toasts" aria-live="polite" aria-atomic="false">
      @for (t of toast.toasts(); track t.id) {
        <div class="toast" [class.error]="t.kind === 'error'" role="status">
          <app-icon [name]="t.kind === 'error' ? 'alert' : 'circle-check'" [size]="16" />
          <span class="msg">{{ t.message }}</span>
          @if (t.action) {
            <button class="act" (click)="t.action.run(); toast.dismiss(t.id)">{{ t.action.label }}</button>
          }
          <button class="close" (click)="toast.dismiss(t.id)" aria-label="Dismiss">
            <app-icon name="x" [size]="14" />
          </button>
        </div>
      }
    </div>
  `,
  styles: [`
    .toasts {
      position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%);
      z-index: var(--z-toast); display: flex; flex-direction: column; gap: 8px;
      width: max-content; max-width: calc(100vw - 32px);
    }
    .toast {
      display: flex; align-items: center; gap: 10px;
      padding: 10px 10px 10px 14px; border-radius: var(--radius);
      background: var(--text); color: #fff; box-shadow: var(--shadow-lg);
      font-size: var(--text-sm); font-weight: 500;
      animation: rise-in var(--dur) var(--ease-out);
    }
    .toast > app-icon { color: #5eead4; }
    .toast.error > app-icon { color: #fca5a5; }
    .msg { flex: 1; }
    .act {
      border: 0; background: transparent; color: #5eead4; font-weight: 700;
      font-size: var(--text-sm); padding: 4px 6px; border-radius: 4px;
    }
    .act:hover { background: rgba(255,255,255,0.08); }
    .close {
      display: flex; border: 0; background: transparent; color: #cbd5e1;
      padding: 4px; border-radius: 4px;
    }
    .close:hover { color: #fff; background: rgba(255,255,255,0.08); }
  `],
})
export class ToastsComponent {
  toast = inject(ToastService);
}
