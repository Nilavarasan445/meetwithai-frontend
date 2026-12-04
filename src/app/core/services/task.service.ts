import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { Task } from '../models/models';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl + '/api/tasks';

export type TaskInput = Partial<Pick<Task,
  'title' | 'description' | 'status' | 'priority' | 'labels' | 'checklist' |
  'due_date' | 'estimated_minutes' | 'assignee' | 'facility'>>;

@Injectable({ providedIn: 'root' })
export class TaskService {
  constructor(private http: HttpClient) {}

  list(facilityId: number): Observable<Task[]> {
    const params = new HttpParams().set('facility', facilityId);
    return this.http.get<Task[]>(`${API}/`, { params });
  }

  create(task: TaskInput): Observable<Task> {
    return this.http.post<Task>(`${API}/`, task);
  }

  update(id: number, changes: TaskInput): Observable<Task> {
    return this.http.patch<Task>(`${API}/${id}/`, changes);
  }

  delete(id: number): Observable<void> {
    return this.http.delete<void>(`${API}/${id}/`);
  }
}
