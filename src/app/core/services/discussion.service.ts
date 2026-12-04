import { Injectable, signal } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { PostsPayload, Thread } from '../models/models';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl + '/api/discussions';

@Injectable({ providedIn: 'root' })
export class DiscussionService {
  /** Discussions with unread messages in the current workspace (sidebar badge). */
  readonly unread = signal(0);

  constructor(private http: HttpClient) {}

  list(facilityId: number, opts: { mentions?: string; search?: string } = {}): Observable<Thread[]> {
    let params = new HttpParams().set('facility', facilityId);
    if (opts.mentions) params = params.set('mentions', opts.mentions);
    if (opts.search) params = params.set('search', opts.search);
    return this.http.get<Thread[]>(`${API}/`, { params });
  }

  create(facility: number, title: string, body: string): Observable<Thread> {
    return this.http.post<Thread>(`${API}/`, { facility, title, body });
  }

  get(id: number): Observable<{ thread: Thread } & PostsPayload> {
    return this.http.get<{ thread: Thread } & PostsPayload>(`${API}/${id}/`);
  }

  update(id: number, changes: Partial<Pick<Thread, 'title' | 'pinned'>>): Observable<Thread> {
    return this.http.patch<Thread>(`${API}/${id}/`, changes);
  }

  delete(id: number): Observable<void> {
    return this.http.delete<void>(`${API}/${id}/`);
  }

  newer(id: number, afterPostId: number): Observable<PostsPayload> {
    return this.http.get<PostsPayload>(`${API}/${id}/posts/`, { params: new HttpParams().set('after', afterPostId) });
  }

  reply(id: number, body: string): Observable<PostsPayload> {
    return this.http.post<PostsPayload>(`${API}/${id}/posts/`, { body });
  }

  editPost(postId: number, body: string): Observable<PostsPayload> {
    return this.http.patch<PostsPayload>(`${API}/posts/${postId}/`, { body });
  }

  deletePost(postId: number): Observable<void> {
    return this.http.delete<void>(`${API}/posts/${postId}/`);
  }

  refreshUnread(facilityId: number): void {
    this.http.get<{ count: number }>(`${API}/unread/`, { params: new HttpParams().set('facility', facilityId) })
      .subscribe({ next: (r) => this.unread.set(r.count), error: () => {} });
  }
}
