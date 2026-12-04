import { Injectable, computed, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { Facility, InviteResult, Invitation, Member, Role } from '../models/models';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl + '/api/facilities';
const STORAGE_KEY = 'selectedFacility';

@Injectable({ providedIn: 'root' })
export class FacilityService {
  readonly facilities = signal<Facility[]>([]);
  readonly loaded = signal(false);
  readonly selectedFacility = signal<Facility | null>(this.loadSaved());
  /** Changes only when a different workspace is picked, not when its details refresh. */
  readonly currentId = computed(() => this.selectedFacility()?.id ?? null);
  readonly myRole = computed<Role | null>(() => this.selectedFacility()?.my_role ?? null);

  constructor(private http: HttpClient) {}

  private loadSaved(): Facility | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  /** Reloads the list and keeps the selected workspace in sync (or clears it if it's gone). */
  refresh(): Observable<Facility[]> {
    return this.http.get<Facility[]>(`${API}/`).pipe(
      tap((list) => {
        this.facilities.set(list);
        this.loaded.set(true);
        const current = this.selectedFacility();
        if (current) this.select(list.find((f) => f.id === current.id) ?? null);
      })
    );
  }

  select(facility: Facility | null): void {
    if (facility) localStorage.setItem(STORAGE_KEY, JSON.stringify(facility));
    else localStorage.removeItem(STORAGE_KEY);
    this.selectedFacility.set(facility);
  }

  selectedId(): number | null {
    return this.selectedFacility()?.id ?? null;
  }

  create(data: { name: string; description?: string }): Observable<Facility> {
    return this.http.post<Facility>(`${API}/`, data).pipe(
      tap((f) => this.facilities.update((list) => [f, ...list]))
    );
  }

  update(id: number, data: Partial<Pick<Facility, 'name' | 'description'>>): Observable<Facility> {
    return this.http.patch<Facility>(`${API}/${id}/`, data).pipe(tap((f) => this.replace(f)));
  }

  remove(id: number): Observable<void> {
    return this.http.delete<void>(`${API}/${id}/`).pipe(tap(() => this.drop(id)));
  }

  members(id: number): Observable<Member[]> {
    return this.http.get<Member[]>(`${API}/${id}/members/`);
  }

  invite(id: number, email: string, role: Role): Observable<InviteResult> {
    return this.http.post<InviteResult>(`${API}/${id}/members/`, { email, role });
  }

  changeRole(id: number, userId: number, role: Role): Observable<Member> {
    return this.http.patch<Member>(`${API}/${id}/members/${userId}/`, { role });
  }

  removeMember(id: number, userId: number): Observable<void> {
    return this.http.delete<void>(`${API}/${id}/members/${userId}/`);
  }

  /** Leave a workspace you're a member of. */
  leave(id: number, myUserId: number): Observable<void> {
    return this.removeMember(id, myUserId).pipe(tap(() => this.drop(id)));
  }

  invitations(id: number): Observable<Invitation[]> {
    return this.http.get<Invitation[]>(`${API}/${id}/invitations/`);
  }

  cancelInvitation(id: number, invitationId: number): Observable<void> {
    return this.http.delete<void>(`${API}/${id}/invitations/${invitationId}/`);
  }

  private replace(f: Facility) {
    this.facilities.update((list) => list.map((x) => (x.id === f.id ? f : x)));
    if (this.selectedId() === f.id) this.select(f);
  }

  private drop(id: number) {
    this.facilities.update((list) => list.filter((x) => x.id !== id));
    if (this.selectedId() === id) this.select(null);
  }
}
