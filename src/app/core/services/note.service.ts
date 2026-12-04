import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { Note } from '../models/models';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl + '/api/notes';

export type NoteInput = Partial<Pick<Note, 'content' | 'pinned' | 'color' | 'facility'>>;

/** Notes from before they were saved on the server, kept in this browser. */
export interface LegacyNote {
  id: string;
  content: string;
  pinned: boolean;
  updated_at: string;
}
const LEGACY_KEY = 'meetai_notes';

@Injectable({ providedIn: 'root' })
export class NoteService {
  constructor(private http: HttpClient) {}

  list(facilityId: number): Observable<Note[]> {
    return this.http.get<Note[]>(`${API}/`, { params: new HttpParams().set('facility', facilityId) });
  }

  create(note: NoteInput): Observable<Note> {
    return this.http.post<Note>(`${API}/`, note);
  }

  update(id: number, changes: NoteInput): Observable<Note> {
    return this.http.patch<Note>(`${API}/${id}/`, changes);
  }

  delete(id: number): Observable<void> {
    return this.http.delete<void>(`${API}/${id}/`);
  }

  legacyNotes(): LegacyNote[] {
    try {
      const list = JSON.parse(localStorage.getItem(LEGACY_KEY) || '[]');
      return Array.isArray(list) ? list.filter((n: LegacyNote) => n?.content?.trim()) : [];
    } catch {
      return [];
    }
  }

  setLegacyNotes(notes: LegacyNote[]): void {
    localStorage.setItem(LEGACY_KEY, JSON.stringify(notes));
  }

  clearLegacyNotes(): void {
    localStorage.removeItem(LEGACY_KEY);
  }
}
