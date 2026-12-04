import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { CalendarEvent } from '../models/models';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl + '/api/events';

export type EventInput = Partial<Pick<CalendarEvent,
  'facility' | 'title' | 'description' | 'location' | 'start' | 'end' | 'all_day' | 'color'>>;

@Injectable({ providedIn: 'root' })
export class EventService {
  constructor(private http: HttpClient) {}

  /** Events that overlap [start, end). */
  list(facilityId: number, start: Date, end: Date): Observable<CalendarEvent[]> {
    const params = new HttpParams()
      .set('facility', facilityId)
      .set('start', start.toISOString())
      .set('end', end.toISOString());
    return this.http.get<CalendarEvent[]>(`${API}/`, { params });
  }

  create(event: EventInput): Observable<CalendarEvent> {
    return this.http.post<CalendarEvent>(`${API}/`, event);
  }

  update(id: number, changes: EventInput): Observable<CalendarEvent> {
    return this.http.patch<CalendarEvent>(`${API}/${id}/`, changes);
  }

  delete(id: number): Observable<void> {
    return this.http.delete<void>(`${API}/${id}/`);
  }
}
