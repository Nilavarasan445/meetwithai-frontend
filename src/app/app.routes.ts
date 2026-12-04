import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';
import { facilityGuard } from './core/guards/facility.guard';

export const routes: Routes = [
  { path: '', redirectTo: '/tasks', pathMatch: 'full' },
  {
    path: 'auth',
    loadChildren: () => import('./features/auth/auth.routes').then((m) => m.authRoutes),
  },
  {
    path: 'facilities',
    title: 'Workspaces · MeetAI',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/facilities/facility-list.component').then((m) => m.FacilityListComponent),
  },
  {
    path: 'tasks',
    title: 'Board · MeetAI',
    canActivate: [authGuard, facilityGuard],
    loadComponent: () =>
      import('./features/tasks/task-board/task-board.component').then((m) => m.TaskBoardComponent),
  },
  {
    path: 'notes',
    title: 'Notes · MeetAI',
    canActivate: [authGuard, facilityGuard],
    loadComponent: () => import('./features/notes/notes.component').then((m) => m.NotesComponent),
  },
  {
    path: 'team',
    title: 'Team · MeetAI',
    canActivate: [authGuard, facilityGuard],
    loadComponent: () => import('./features/team/team.component').then((m) => m.TeamComponent),
  },
  { path: '**', redirectTo: '/tasks' },
];
