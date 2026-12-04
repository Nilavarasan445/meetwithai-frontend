import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';
import { facilityGuard } from './core/guards/facility.guard';

export const routes: Routes = [
  { path: '', redirectTo: '/tasks', pathMatch: 'full' },
  {
    path: 'auth',
    loadChildren: () =>
      import('./features/auth/auth.routes').then((m) => m.authRoutes),
  },
  {
    path: 'facilities',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/facilities/facility-list.component').then(
        (m) => m.FacilityListComponent
      ),
  },
  {
    path: 'tasks',
    canActivate: [authGuard, facilityGuard],
    loadComponent: () =>
      import('./features/tasks/task-board/task-board.component').then(
        (m) => m.TaskBoardComponent
      ),
  },
  {
    path: 'notes',
    canActivate: [authGuard, facilityGuard],
    loadComponent: () =>
      import('./features/notes/notes.component').then(
        (m) => m.NotesComponent
      ),
  },
  { path: '**', redirectTo: '/tasks' },
];
