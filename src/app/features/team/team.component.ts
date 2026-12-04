import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { FacilityService } from '../../core/services/facility.service';
import { Invitation, Member, Role, apiError, displayName, hasRole, initials } from '../../core/models/models';
import { IconComponent } from '../../shared/icon.component';
import { ToastService } from '../../shared/toast';

@Component({
  selector: 'app-team',
  standalone: true,
  imports: [FormsModule, DatePipe, IconComponent],
  template: `
    <div class="page page-narrow">
      <div class="page-header">
        <div>
          <h1>Team</h1>
          <p>People in {{ ws()?.name }} and what they can do.</p>
        </div>
      </div>

      <!-- Invite -->
      @if (canManage()) {
        <section class="card section" aria-labelledby="invite-title">
          <div class="card-header">
            <div>
              <h2 id="invite-title">Invite people</h2>
              <p>People with an account join right away. Anyone else joins when they sign up with this email.</p>
            </div>
          </div>
          <form class="invite card-pad" (ngSubmit)="invite()">
            <div class="field grow">
              <label class="label" for="inv-email">Email</label>
              <div class="input-icon">
                <app-icon name="mail" />
                <input id="inv-email" class="input" type="email" name="email" [(ngModel)]="email"
                       placeholder="teammate@company.com" autocomplete="off" required
                       [attr.aria-invalid]="!!inviteError()" aria-describedby="inv-err" />
              </div>
            </div>
            <div class="field role-field">
              <label class="label" for="inv-role">Role</label>
              <select id="inv-role" class="select" name="role" [(ngModel)]="inviteRole">
                <option value="member">Member</option>
                @if (isOwner()) { <option value="admin">Admin</option> }
              </select>
            </div>
            <button class="btn btn-primary invite-btn" type="submit" [disabled]="inviting() || !email.trim()">
              @if (inviting()) { <span class="spinner"></span> } Invite
            </button>
          </form>
          @if (inviteError()) {
            <p id="inv-err" class="field-error inv-err" role="alert">{{ inviteError() }}</p>
          }
        </section>
      }

      <!-- Members -->
      <section class="card section" aria-labelledby="members-title">
        <div class="card-header">
          <div>
            <h2 id="members-title">Members <span class="subtle">· {{ members().length }}</span></h2>
            <p>Members can create and edit tasks and notes. Admins can also invite and remove people. The owner can change roles and delete the workspace.</p>
          </div>
        </div>

        @if (loading()) {
          <div class="card-pad">
            @for (i of [1, 2, 3]; track i) { <div class="skeleton sk-row"></div> }
          </div>
        } @else if (loadError()) {
          <div class="card-pad">
            <div class="alert alert-error" role="alert">
              <app-icon name="alert" /> {{ loadError() }}
              <button class="btn btn-sm retry" (click)="load()">Retry</button>
            </div>
          </div>
        } @else {
          <ul class="rows" role="list">
            @for (m of members(); track m.user.id) {
              <li class="row">
                <span class="avatar avatar-lg" aria-hidden="true">{{ ini(m.user) }}</span>
                <span class="who">
                  <span class="who-name">{{ name(m.user) }} @if (m.user.id === me()?.id) { <span class="subtle">(you)</span> }</span>
                  <span class="who-email">{{ m.user.email }}</span>
                </span>

                @if (isOwner() && m.role !== 'owner') {
                  <label class="sr-only" [for]="'role-' + m.user.id">Role for {{ name(m.user) }}</label>
                  <select class="select select-sm role-select" [id]="'role-' + m.user.id"
                          [ngModel]="m.role" (ngModelChange)="changeRole(m, $event)">
                    <option value="member">Member</option>
                    <option value="admin">Admin</option>
                  </select>
                } @else {
                  <span class="badge" [class.badge-primary]="m.role !== 'member'">
                    @if (m.role !== 'member') { <app-icon name="shield" [size]="12" /> }
                    {{ roleName(m.role) }}
                  </span>
                }

                @if (canRemove(m)) {
                  @if (confirmRemove() === m.user.id) {
                    <span class="confirm-inline">
                      <button class="btn btn-danger btn-sm" (click)="removeMember(m)">Remove</button>
                      <button class="btn btn-sm" (click)="confirmRemove.set(null)">Cancel</button>
                    </span>
                  } @else {
                    <button class="btn btn-ghost btn-icon btn-sm" (click)="confirmRemove.set(m.user.id)"
                            [attr.aria-label]="'Remove ' + name(m.user)" title="Remove from workspace">
                      <app-icon name="x" />
                    </button>
                  }
                } @else {
                  <span class="btn-icon btn-sm placeholder" aria-hidden="true"></span>
                }
              </li>
            }
          </ul>
        }
      </section>

      <!-- Pending invitations -->
      @if (canManage() && invitations().length) {
        <section class="card section" aria-labelledby="pending-title">
          <div class="card-header">
            <div>
              <h2 id="pending-title">Waiting to sign up <span class="subtle">· {{ invitations().length }}</span></h2>
              <p>No email is sent. Tell them to create an account with the address below.</p>
            </div>
          </div>
          <ul class="rows" role="list">
            @for (inv of invitations(); track inv.id) {
              <li class="row">
                <span class="avatar avatar-lg pending-avatar" aria-hidden="true"><app-icon name="mail" [size]="15" /></span>
                <span class="who">
                  <span class="who-name">{{ inv.email }}</span>
                  <span class="who-email">Invited {{ inv.created_at | date: 'MMM d' }}@if (inv.invited_by_email) { by {{ inv.invited_by_email }} }</span>
                </span>
                <span class="badge">{{ roleName(inv.role) }}</span>
                <button class="btn btn-ghost btn-sm" (click)="cancelInvite(inv)">Cancel</button>
              </li>
            }
          </ul>
        </section>
      }

      <!-- Workspace settings -->
      @if (canManage()) {
        <section class="card section" aria-labelledby="settings-title">
          <div class="card-header"><h2 id="settings-title">Workspace settings</h2></div>
          <form class="card-pad" (ngSubmit)="saveSettings()">
            <div class="field">
              <label class="label" for="ws-name">Name</label>
              <input id="ws-name" class="input" name="name" [(ngModel)]="wsName" maxlength="255" required />
            </div>
            <div class="field">
              <label class="label" for="ws-desc">Description</label>
              <textarea id="ws-desc" class="textarea" name="desc" [(ngModel)]="wsDesc" rows="2"></textarea>
            </div>
            <div class="actions">
              <button class="btn btn-primary" type="submit" [disabled]="savingSettings() || !wsName.trim() || !settingsChanged()">
                @if (savingSettings()) { <span class="spinner"></span> } Save changes
              </button>
            </div>
          </form>
        </section>
      }

      <!-- Danger zone -->
      <section class="card section danger" aria-labelledby="danger-title">
        <div class="card-header"><h2 id="danger-title">{{ isOwner() ? 'Delete workspace' : 'Leave workspace' }}</h2></div>
        <div class="card-pad danger-body">
          @if (isOwner()) {
            <p>Deletes <strong>{{ ws()?.name }}</strong> with all its tasks and notes for everyone. This can't be undone.</p>
            @if (confirmDanger()) {
              <div class="field">
                <label class="label" for="confirm-name">Type <strong>{{ ws()?.name }}</strong> to confirm</label>
                <input id="confirm-name" class="input" [(ngModel)]="confirmText" autocomplete="off" />
              </div>
              <div class="actions">
                <button class="btn" (click)="confirmDanger.set(false)">Cancel</button>
                <button class="btn btn-danger" [disabled]="confirmText !== ws()?.name || busyDanger()" (click)="deleteWorkspace()">
                  @if (busyDanger()) { <span class="spinner"></span> } Delete forever
                </button>
              </div>
            } @else {
              <div class="actions"><button class="btn btn-danger-ghost" (click)="confirmDanger.set(true)"><app-icon name="trash" /> Delete workspace</button></div>
            }
          } @else {
            <p>You'll lose access to this workspace's board and notes. Your tasks stay, unassigned.</p>
            @if (confirmDanger()) {
              <div class="actions">
                <button class="btn" (click)="confirmDanger.set(false)">Cancel</button>
                <button class="btn btn-danger" [disabled]="busyDanger()" (click)="leave()">Leave workspace</button>
              </div>
            } @else {
              <div class="actions"><button class="btn btn-danger-ghost" (click)="confirmDanger.set(true)"><app-icon name="log-out" /> Leave workspace</button></div>
            }
          }
        </div>
      </section>
    </div>
  `,
  styles: [`
    .section { margin-bottom: 20px; overflow: hidden; }
    .card-header h2 { font-size: var(--text-md); }
    .card-header p { max-width: 620px; }
    .invite { display: flex; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
    .invite .field + .field { margin-top: 0; }
    .grow { flex: 1; min-width: 220px; }
    .role-field { width: 140px; }
    .invite-btn { height: 40px; }
    .inv-err { padding: 0 20px 16px; margin-top: -8px; }

    .rows { list-style: none; margin: 0; padding: 0; }
    .row { display: flex; align-items: center; gap: 12px; padding: 12px 20px; border-top: 1px solid var(--border); }
    .row:first-child { border-top: 0; }
    .who { display: flex; flex-direction: column; flex: 1; min-width: 0; }
    .who-name { font-weight: 600; overflow-wrap: anywhere; }
    .who-email { font-size: var(--text-sm); color: var(--text-3); overflow-wrap: anywhere; }
    .role-select { width: 120px; }
    .placeholder { display: inline-block; width: 30px; }
    .confirm-inline { display: flex; gap: 6px; }
    .pending-avatar { background: var(--surface-2); color: var(--text-3); }
    .sk-row { height: 44px; margin-bottom: 10px; }
    .retry { margin-left: auto; }

    .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
    .danger { border-color: #fecaca; }
    .danger .card-header { border-bottom-color: #fee2e2; }
    .danger-body p { color: var(--text-2); }
    .danger-body .field { margin-top: 16px; }

    @media (max-width: 640px) {
      .row { flex-wrap: wrap; padding: 12px 16px; }
      .who { min-width: calc(100% - 60px); }
      .role-field, .invite-btn { width: 100%; }
    }
  `],
})
export class TeamComponent {
  private facilities = inject(FacilityService);
  private auth = inject(AuthService);
  private toast = inject(ToastService);
  private router = inject(Router);

  me = this.auth.user;
  ws = this.facilities.selectedFacility;
  role = this.facilities.myRole;
  isOwner = computed(() => this.role() === 'owner');
  canManage = computed(() => hasRole(this.role(), 'admin'));

  members = signal<Member[]>([]);
  invitations = signal<Invitation[]>([]);
  loading = signal(true);
  loadError = signal('');

  email = '';
  inviteRole: Role = 'member';
  inviting = signal(false);
  inviteError = signal('');
  confirmRemove = signal<number | null>(null);

  wsName = '';
  wsDesc = '';
  savingSettings = signal(false);

  confirmDanger = signal(false);
  confirmText = '';
  busyDanger = signal(false);

  constructor() {
    effect(() => {
      const f = this.facilities.selectedFacility();
      if (f) untracked(() => {
        this.wsName = f.name;
        this.wsDesc = f.description;
        this.confirmDanger.set(false);
        this.load();
      });
    });
  }

  load() {
    const id = this.facilities.selectedId();
    if (!id) return;
    this.loading.set(true);
    this.loadError.set('');
    this.facilities.members(id).subscribe({
      next: (m) => { this.members.set(this.sortMembers(m)); this.loading.set(false); },
      error: (err) => { this.loadError.set(apiError(err, 'Could not load members.')); this.loading.set(false); },
    });
    if (this.canManage()) {
      this.facilities.invitations(id).subscribe({ next: (i) => this.invitations.set(i) });
    }
  }

  invite() {
    const id = this.facilities.selectedId();
    const email = this.email.trim();
    if (!id || !email) return;
    this.inviting.set(true);
    this.inviteError.set('');
    this.facilities.invite(id, email, this.inviteRole).subscribe({
      next: (res) => {
        this.inviting.set(false);
        this.email = '';
        if (res.status === 'added' && res.member) {
          this.members.update((m) => this.sortMembers([...m, res.member!]));
          this.toast.show(`${displayName(res.member.user)} joined the workspace`);
          this.bumpCount(1);
        } else if (res.invitation) {
          this.invitations.update((list) => [res.invitation!, ...list.filter((i) => i.id !== res.invitation!.id)]);
          this.toast.show(`Invite saved. ${email} joins when they sign up.`);
        }
      },
      error: (err) => { this.inviteError.set(apiError(err)); this.inviting.set(false); },
    });
  }

  changeRole(m: Member, role: Role) {
    const id = this.facilities.selectedId()!;
    const previous = m.role;
    this.members.update((list) => list.map((x) => (x.user.id === m.user.id ? { ...x, role } : x)));
    this.facilities.changeRole(id, m.user.id, role).subscribe({
      next: () => this.toast.show(`${displayName(m.user)} is now ${role === 'admin' ? 'an admin' : 'a member'}`),
      error: (err) => {
        this.members.update((list) => list.map((x) => (x.user.id === m.user.id ? { ...x, role: previous } : x)));
        this.toast.error(apiError(err));
      },
    });
  }

  canRemove(m: Member) {
    if (m.role === 'owner' || m.user.id === this.me()?.id) return false;
    if (this.isOwner()) return true;
    return this.role() === 'admin' && m.role === 'member';
  }

  removeMember(m: Member) {
    const id = this.facilities.selectedId()!;
    this.facilities.removeMember(id, m.user.id).subscribe({
      next: () => {
        this.members.update((list) => list.filter((x) => x.user.id !== m.user.id));
        this.confirmRemove.set(null);
        this.bumpCount(-1);
        this.toast.show(`Removed ${displayName(m.user)}`);
      },
      error: (err) => this.toast.error(apiError(err)),
    });
  }

  cancelInvite(inv: Invitation) {
    const id = this.facilities.selectedId()!;
    this.facilities.cancelInvitation(id, inv.id).subscribe({
      next: () => {
        this.invitations.update((list) => list.filter((i) => i.id !== inv.id));
        this.toast.show(`Cancelled invite for ${inv.email}`);
      },
      error: (err) => this.toast.error(apiError(err)),
    });
  }

  settingsChanged() {
    const f = this.ws();
    return !!f && (this.wsName.trim() !== f.name || this.wsDesc.trim() !== (f.description ?? ''));
  }

  saveSettings() {
    const id = this.facilities.selectedId();
    if (!id || !this.wsName.trim()) return;
    this.savingSettings.set(true);
    this.facilities.update(id, { name: this.wsName.trim(), description: this.wsDesc.trim() }).subscribe({
      next: () => { this.savingSettings.set(false); this.toast.show('Workspace updated'); },
      error: (err) => { this.savingSettings.set(false); this.toast.error(apiError(err)); },
    });
  }

  deleteWorkspace() {
    const f = this.ws();
    if (!f || this.confirmText !== f.name) return;
    this.busyDanger.set(true);
    this.facilities.remove(f.id).subscribe({
      next: () => { this.toast.show(`Deleted “${f.name}”`); this.router.navigate(['/facilities']); },
      error: (err) => { this.busyDanger.set(false); this.toast.error(apiError(err)); },
    });
  }

  leave() {
    const f = this.ws();
    const meId = this.me()?.id;
    if (!f || !meId) return;
    this.busyDanger.set(true);
    this.facilities.leave(f.id, meId).subscribe({
      next: () => { this.toast.show(`You left “${f.name}”`); this.router.navigate(['/facilities']); },
      error: (err) => { this.busyDanger.set(false); this.toast.error(apiError(err)); },
    });
  }

  private bumpCount(delta: number) {
    const f = this.ws();
    if (f) this.facilities.select({ ...f, member_count: f.member_count + delta });
  }

  private sortMembers(list: Member[]) {
    const rank = { owner: 0, admin: 1, member: 2 };
    return [...list].sort((a, b) => rank[a.role] - rank[b.role] || displayName(a.user).localeCompare(displayName(b.user)));
  }

  roleName(r: Role) { return r[0].toUpperCase() + r.slice(1); }
  name = displayName;
  ini = initials;
}
