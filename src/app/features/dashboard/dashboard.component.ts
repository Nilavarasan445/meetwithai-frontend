import { Component, HostListener, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { EventService } from '../../core/services/event.service';
import { FacilityService } from '../../core/services/facility.service';
import { TaskService } from '../../core/services/task.service';
import { CalendarEvent, EVENT_COLORS, EventColor, Task, apiError, displayName } from '../../core/models/models';
import { AutofocusDirective } from '../../shared/autofocus.directive';
import { IconComponent } from '../../shared/icon.component';
import { ToastService } from '../../shared/toast';

type DayItem =
  | { kind: 'event'; key: string; event: CalendarEvent; time: string; continues: boolean }
  | { kind: 'task'; key: string; task: Task; overdue: boolean };

interface Day {
  key: string;
  date: Date;
  inMonth: boolean;
  isToday: boolean;
  weekend: boolean;
}

interface Draft {
  id: number | null;
  title: string;
  allDay: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  location: string;
  description: string;
  color: EventColor;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 };
const MAX_CHIPS = 3;

const pad = (n: number) => String(n).padStart(2, '0');
/** Local calendar day as YYYY-MM-DD. */
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = (k: string) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const clock = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
/** Short time for calendar chips: "9a", "2:30p". */
const shortClock = (d: Date) => {
  const h = d.getHours(), m = d.getMinutes();
  return `${h % 12 || 12}${m ? ':' + pad(m) : ''}${h < 12 ? 'a' : 'p'}`;
};

/** The local days an event covers. A timed event ending exactly at midnight doesn't spill into the next day. */
function eventDays(e: CalendarEvent): [Date, Date] {
  const start = new Date(e.start);
  let end = new Date(e.end);
  if (!e.all_day && end > start && end.getHours() === 0 && end.getMinutes() === 0) end = new Date(end.getTime() - 1);
  return [fromKey(dayKey(start)), fromKey(dayKey(end))];
}

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [FormsModule, RouterLink, IconComponent, AutofocusDirective],
  template: `
    <div class="page">
      <header class="page-header">
        <div>
          <h1>{{ greeting() }}</h1>
          <p>{{ todayLabel }}</p>
        </div>
        <div class="toolbar">
          <button class="btn btn-primary" (click)="openNew()">
            <app-icon name="plus" /> New event
          </button>
        </div>
      </header>

      <!-- At a glance -->
      <section class="stats" aria-label="At a glance">
        <button class="stat" [class.alert]="overdue().length" (click)="jumpTo(overdue()[0].due_date)" [disabled]="!overdue().length">
          <span class="stat-icon danger"><app-icon name="alert" [size]="18" /></span>
          <span class="stat-text"><strong>{{ overdue().length }}</strong> overdue</span>
        </button>
        <button class="stat" (click)="jumpTo(todayKey)">
          <span class="stat-icon warn"><app-icon name="flag" [size]="18" /></span>
          <span class="stat-text"><strong>{{ dueToday().length }}</strong> due today</span>
        </button>
        <div class="stat">
          <span class="stat-icon info"><app-icon name="list-checks" [size]="18" /></span>
          <span class="stat-text"><strong>{{ dueThisWeek() }}</strong> due in 7 days</span>
        </div>
        <div class="stat">
          <span class="stat-icon brand"><app-icon name="calendar" [size]="18" /></span>
          <span class="stat-text"><strong>{{ upcoming().length }}</strong> {{ upcoming().length === 1 ? 'event' : 'events' }} in 7 days</span>
        </div>
      </section>

      <div class="layout">
        <!-- Month calendar -->
        <section class="calendar card" aria-label="Calendar">
          <div class="cal-head">
            <div class="cal-nav">
              <button class="btn btn-ghost btn-icon btn-sm" (click)="shiftMonth(-1)" aria-label="Previous month">
                <app-icon name="chevron-left" />
              </button>
              <button class="btn btn-ghost btn-icon btn-sm" (click)="shiftMonth(1)" aria-label="Next month">
                <app-icon name="chevron-right" />
              </button>
              <h2 class="month-title" aria-live="polite">{{ monthLabel() }}</h2>
              @if (!showingToday()) {
                <button class="btn btn-sm" (click)="goToday()">Today</button>
              }
            </div>
            <div class="filters" role="group" aria-label="Show on calendar">
              <label class="toggle"><input type="checkbox" [ngModel]="showEvents()" (ngModelChange)="showEvents.set($event)" /> Events</label>
              <label class="toggle"><input type="checkbox" [ngModel]="showTasks()" (ngModelChange)="showTasks.set($event)" /> Due tasks</label>
              <label class="toggle"><input type="checkbox" [ngModel]="mineOnly()" (ngModelChange)="mineOnly.set($event)" /> Only mine</label>
            </div>
          </div>

          <div class="grid" role="grid" [attr.aria-label]="monthLabel()">
            <div class="weekdays" role="row">
              @for (w of weekdays; track w) { <div class="weekday" role="columnheader">{{ w }}</div> }
            </div>
            @for (week of weeks(); track week[0].key) {
              <div class="week" role="row">
                @for (day of week; track day.key) {
                  <div class="day" role="gridcell" tabindex="0"
                       [class.out]="!day.inMonth" [class.today]="day.isToday" [class.weekend]="day.weekend"
                       [class.selected]="day.key === selected()"
                       [attr.aria-selected]="day.key === selected()"
                       [attr.aria-label]="dayAria(day)"
                       (click)="select(day.key)" (dblclick)="openNew(day.key)"
                       (keydown.enter)="select(day.key)" (keydown.n)="openNew(day.key)">
                    <div class="day-top">
                      <span class="num">{{ day.date.getDate() }}</span>
                      <button class="add" (click)="openNew(day.key); $event.stopPropagation()" tabindex="-1"
                              [attr.aria-label]="'Add event on ' + dayAria(day)" title="Add event">
                        <app-icon name="plus" [size]="13" />
                      </button>
                    </div>
                    <div class="chips">
                      @for (it of itemsFor(day.key).slice(0, maxChips); track it.key) {
                        @if (it.kind === 'event') {
                          <button class="chip ev" [class]="'ev-' + it.event.color" [class.allday]="it.event.all_day"
                                  (click)="openEvent(it.event); $event.stopPropagation()" [title]="it.event.title">
                            @if (it.time) { <span class="t">{{ it.time }}</span> }
                            <span class="txt">{{ it.event.title }}</span>
                          </button>
                        } @else {
                          <button class="chip task" [class.done]="it.task.status === 'done'" [class.late]="it.overdue"
                                  (click)="openTask(it.task); $event.stopPropagation()" [title]="'Task due: ' + it.task.title">
                            <app-icon [name]="it.task.status === 'done' ? 'check' : 'circle'" [size]="11"
                                      [class]="'prio-' + it.task.priority" />
                            <span class="txt">{{ it.task.title }}</span>
                          </button>
                        }
                      }
                      @if (itemsFor(day.key).length > maxChips) {
                        <button class="more" (click)="select(day.key); $event.stopPropagation()">+{{ itemsFor(day.key).length - maxChips }} more</button>
                      }
                    </div>
                    <!-- Phones: dots instead of chips -->
                    @if (itemsFor(day.key).length) {
                      <div class="dots" aria-hidden="true">
                        @for (it of itemsFor(day.key).slice(0, 4); track it.key) {
                          <span class="dot" [class]="it.kind === 'event' ? 'dot ev-' + it.event.color : (it.overdue ? 'dot late' : 'dot task')"></span>
                        }
                      </div>
                    }
                  </div>
                }
              </div>
            }
          </div>
          @if (eventsError()) {
            <p class="load-error" role="alert">Couldn't load events. <button class="link" (click)="reloadEvents()">Try again</button></p>
          }
        </section>

        <!-- Agenda for the picked day -->
        <aside class="side">
          <section class="card agenda" aria-labelledby="agenda-title">
            <div class="agenda-head">
              <div>
                <h2 id="agenda-title">{{ selectedLabel() }}</h2>
                <span class="sub">{{ agendaSummary() }}</span>
              </div>
              <button class="btn btn-sm" (click)="openNew(selected())"><app-icon name="plus" [size]="14" /> Add</button>
            </div>
            @if (selectedItems().length) {
              <ul class="agenda-list">
                @for (it of selectedItems(); track it.key) {
                  <li>
                    @if (it.kind === 'event') {
                      <button class="agenda-item" (click)="openEvent(it.event)">
                        <span class="bar" [class]="'bar ev-' + it.event.color"></span>
                        <span class="when">{{ agendaTime(it.event) }}</span>
                        <span class="what">
                          <span class="title">{{ it.event.title }}</span>
                          @if (it.event.location) {
                            <span class="meta"><app-icon name="map-pin" [size]="12" /> {{ it.event.location }}</span>
                          }
                        </span>
                      </button>
                    } @else {
                      <button class="agenda-item" (click)="openTask(it.task)">
                        <span class="bar task" [class.late]="it.overdue"></span>
                        <span class="when">
                          <app-icon [name]="it.task.status === 'done' ? 'check' : 'flag'" [size]="13" [class]="'prio-' + it.task.priority" />
                          Due
                        </span>
                        <span class="what">
                          <span class="title" [class.struck]="it.task.status === 'done'">{{ it.task.title }}</span>
                          <span class="meta">
                            {{ statusLabel(it.task) }}
                            @if (it.task.assignee_detail) { · {{ name(it.task.assignee_detail) }} }
                          </span>
                        </span>
                      </button>
                    }
                  </li>
                }
              </ul>
            } @else if (loaded()) {
              <div class="agenda-empty">
                <p>Nothing on this day.</p>
                <button class="link" (click)="openNew(selected())">Add an event</button>
              </div>
            } @else {
              <div class="skeleton" style="height: 44px; margin-top: 8px"></div>
              <div class="skeleton" style="height: 44px; margin-top: 8px"></div>
            }
          </section>

          @if (overdue().length) {
            <section class="card overdue" aria-labelledby="overdue-title">
              <div class="agenda-head">
                <h2 id="overdue-title"><app-icon name="alert" [size]="15" class="danger-text" /> Overdue</h2>
                <a routerLink="/tasks" class="link sm">Open board</a>
              </div>
              <ul class="agenda-list">
                @for (t of overdue().slice(0, 6); track t.id) {
                  <li>
                    <button class="agenda-item" (click)="openTask(t)">
                      <span class="bar task late"></span>
                      <span class="when late-text">{{ shortDate(t.due_date!) }}</span>
                      <span class="what"><span class="title">{{ t.title }}</span>
                        <span class="meta">{{ lateBy(t.due_date!) }}</span></span>
                    </button>
                  </li>
                }
              </ul>
              @if (overdue().length > 6) { <p class="sub more-note">and {{ overdue().length - 6 }} more on the board</p> }
            </section>
          }
        </aside>
      </div>
    </div>

    <!-- Event editor / viewer -->
    @if (viewing(); as v) {
      <div class="overlay" (click)="close()">
          <div class="modal modal-sm" role="dialog" aria-modal="true" aria-labelledby="ev-view-title" (click)="$event.stopPropagation()">
            <div class="modal-header">
              <h2 id="ev-view-title" class="view-title"><span class="swatch" [class]="'swatch ev-' + v.color"></span>{{ v.title }}</h2>
              <button class="btn btn-ghost btn-icon btn-sm" (click)="close()" aria-label="Close"><app-icon name="x" /></button>
            </div>
            <div class="modal-body view">
              <p><app-icon name="clock" [size]="15" /> {{ longWhen(v) }}</p>
              @if (v.location) { <p><app-icon name="map-pin" [size]="15" /> {{ v.location }}</p> }
              @if (v.description) { <p class="desc">{{ v.description }}</p> }
              <p class="sub">Added by {{ name(v.created_by_detail) }}. Only they, admins and the owner can change it.</p>
            </div>
          </div>
      </div>
    } @else {
     @if (draft(); as d) {
      <div class="overlay" (click)="close()">
          <form class="modal" role="dialog" aria-modal="true" aria-labelledby="ev-title" (click)="$event.stopPropagation()"
                (ngSubmit)="save()">
            <div class="modal-header">
              <h2 id="ev-title">{{ d.id ? 'Edit event' : 'New event' }}</h2>
              <button type="button" class="btn btn-ghost btn-icon btn-sm" (click)="close()" aria-label="Close"><app-icon name="x" /></button>
            </div>
            <div class="modal-body form">
              <div class="field">
                <label class="label" for="ev-name">Title</label>
                <input id="ev-name" class="input" name="title" [(ngModel)]="d.title" maxlength="200" required
                       placeholder="e.g. Sprint review" appAutofocus autocomplete="off" />
              </div>

              <label class="toggle"><input type="checkbox" name="allDay" [(ngModel)]="d.allDay" /> All day</label>

              <div class="when">
                <label class="label" for="ev-sd">{{ d.allDay ? 'From' : 'Starts' }}</label>
                <div class="dt">
                  <input id="ev-sd" class="input" type="date" name="startDate" [ngModel]="d.startDate" (ngModelChange)="setStartDate($event)" required />
                  @if (!d.allDay) {
                    <input id="ev-st" class="input" type="time" name="startTime" aria-label="Start time"
                           [ngModel]="d.startTime" (ngModelChange)="setStartTime($event)" required />
                  }
                </div>
                <label class="label" for="ev-ed">{{ d.allDay ? 'To' : 'Ends' }}</label>
                <div class="dt">
                  <input id="ev-ed" class="input" type="date" name="endDate" [(ngModel)]="d.endDate" [min]="d.startDate" required />
                  @if (!d.allDay) {
                    <input id="ev-et" class="input" type="time" name="endTime" aria-label="End time" [(ngModel)]="d.endTime" required />
                  }
                </div>
              </div>
              @if (rangeError()) { <p class="field-error" role="alert">{{ rangeError() }}</p> }

              <div class="field">
                <label class="label" for="ev-loc">Location <span class="opt">optional</span></label>
                <input id="ev-loc" class="input" name="location" [(ngModel)]="d.location" maxlength="200" placeholder="Room, address or call link" />
              </div>
              <div class="field">
                <label class="label" for="ev-desc">Notes <span class="opt">optional</span></label>
                <textarea id="ev-desc" class="textarea" name="description" rows="3" [(ngModel)]="d.description"></textarea>
              </div>
              <div class="field">
                <span class="label" id="ev-color">Color</span>
                <div class="swatches" role="radiogroup" aria-labelledby="ev-color">
                  @for (c of colors; track c) {
                    <button type="button" class="swatch-btn" [class]="'swatch-btn ev-' + c" role="radio"
                            [attr.aria-checked]="d.color === c" [attr.aria-label]="c" (click)="d.color = c">
                      @if (d.color === c) { <app-icon name="check" [size]="13" /> }
                    </button>
                  }
                </div>
              </div>
              @if (error()) { <p class="field-error" role="alert">{{ error() }}</p> }
            </div>
            <div class="modal-footer">
              @if (d.id) {
                @if (confirmDelete()) {
                  <span class="sub">Delete this event?</span>
                  <button type="button" class="btn btn-danger btn-sm" (click)="remove()" [disabled]="busy()">Delete</button>
                  <button type="button" class="btn btn-ghost btn-sm" (click)="confirmDelete.set(false)">Keep</button>
                } @else {
                  <button type="button" class="btn btn-danger-ghost" (click)="confirmDelete.set(true)">
                    <app-icon name="trash" /> Delete
                  </button>
                }
              }
              <span class="spacer"></span>
              <button type="button" class="btn" (click)="close()">Cancel</button>
              <button type="submit" class="btn btn-primary" [disabled]="busy() || !d.title.trim() || !!rangeError()">
                {{ d.id ? 'Save' : 'Add event' }}
              </button>
            </div>
          </form>
      </div>
     }
    }
  `,
  styles: [`
    .card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-lg); }
    .sub { font-size: var(--text-sm); color: var(--text-3); }
    .link { background: none; border: 0; padding: 0; color: var(--primary); font-weight: 600; cursor: pointer; }
    .link.sm { font-size: var(--text-sm); }
    .danger-text, .late-text { color: var(--danger); }

    /* Stats */
    .stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 20px; }
    .stat {
      display: flex; align-items: center; gap: 12px; padding: 14px 16px; text-align: left;
      background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-lg);
      font-size: var(--text-sm); color: var(--text-2);
    }
    button.stat { cursor: pointer; transition: border-color var(--dur-fast), box-shadow var(--dur-fast); }
    button.stat:hover:not(:disabled) { border-color: var(--border-strong); box-shadow: var(--shadow-sm); }
    button.stat:disabled { cursor: default; }
    .stat.alert { border-color: #fecaca; background: var(--danger-soft); }
    .stat strong { display: block; font-size: var(--text-xl); color: var(--text); line-height: 1.1; }
    .stat-icon { width: 36px; height: 36px; border-radius: 10px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
    .stat-icon.danger { background: var(--danger-soft); color: var(--danger); }
    .stat.alert .stat-icon.danger { background: #fee2e2; }
    .stat-icon.warn { background: var(--warning-soft); color: var(--warning); }
    .stat-icon.info { background: var(--info-soft); color: var(--info); }
    .stat-icon.brand { background: var(--primary-soft); color: var(--primary); }

    .layout { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 20px; align-items: start; }

    /* Calendar */
    .calendar { padding: 12px 12px 8px; }
    .cal-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 2px 4px 12px; }
    .cal-nav { display: flex; align-items: center; gap: 4px; }
    .month-title { font-size: var(--text-lg); margin: 0 8px 0 6px; min-width: 9ch; }
    .filters { display: flex; gap: 14px; flex-wrap: wrap; }
    .toggle { display: inline-flex; align-items: center; gap: 6px; font-size: var(--text-sm); font-weight: 500; color: var(--text-2); cursor: pointer; }
    .toggle input { accent-color: var(--primary); width: 15px; height: 15px; }

    .grid { border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; }
    .weekdays, .week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
    .weekday { padding: 8px; font-size: var(--text-xs); font-weight: 600; color: var(--text-3); text-transform: uppercase; letter-spacing: .04em; background: var(--bg); border-bottom: 1px solid var(--border); }
    .week + .week .day { border-top: 1px solid var(--border); }
    .day {
      position: relative; min-height: 112px; padding: 4px 4px 6px; cursor: pointer; outline: none;
      border-left: 1px solid var(--border); display: flex; flex-direction: column; gap: 2px; min-width: 0;
      transition: background var(--dur-fast);
    }
    .day:first-child { border-left: 0; }
    .day.weekend { background: #fbfcfd; }
    .day.out { background: var(--bg); }
    .day.out .num { color: #94a3b8; }
    .day:hover { background: var(--surface-hover); }
    .day:focus-visible { box-shadow: inset 0 0 0 2px var(--ring); }
    .day.selected { background: var(--primary-soft); box-shadow: inset 0 0 0 2px var(--primary-soft-border); }
    .day-top { display: flex; align-items: center; justify-content: space-between; padding: 0 2px; }
    .num { width: 26px; height: 26px; display: inline-flex; align-items: center; justify-content: center; border-radius: 50%; font-size: var(--text-sm); font-weight: 600; color: var(--text-2); }
    .day.today .num { background: var(--primary); color: var(--on-primary); }
    .add { opacity: 0; border: 0; background: transparent; color: var(--text-3); width: 22px; height: 22px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; }
    .day:hover .add, .day:focus-within .add { opacity: 1; }
    .add:hover { background: var(--surface); color: var(--primary); }

    .chips { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .chip {
      display: flex; align-items: center; gap: 4px; width: 100%; min-width: 0; height: 21px; padding: 0 6px;
      border: 0; border-radius: 5px; font-size: 11.5px; font-weight: 600; text-align: left; cursor: pointer;
    }
    .chip .txt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
    .chip .t { font-weight: 500; opacity: .85; flex-shrink: 0; }
    .chip.ev:not(.allday) { background: transparent !important; color: var(--text); font-weight: 500; }
    .chip.ev:not(.allday)::before { content: ''; width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; background: var(--ev); }
    .chip.ev.allday { background: var(--ev); color: #fff; }
    .chip.ev:hover { filter: brightness(.95); }
    .chip.ev:not(.allday):hover { background: var(--surface-2) !important; }
    .chip.task { background: var(--surface); border: 1px solid var(--border); color: var(--text); font-weight: 500; }
    .chip.task:hover { border-color: var(--border-strong); }
    .chip.task.done .txt { text-decoration: line-through; color: var(--text-3); }
    .chip.task.late { border-color: #fecaca; background: var(--danger-soft); color: #b91c1c; }
    .more { border: 0; background: none; padding: 1px 6px; text-align: left; font-size: 11.5px; font-weight: 600; color: var(--text-3); cursor: pointer; }
    .more:hover { color: var(--primary); }
    .dots { display: none; }
    .load-error { font-size: var(--text-sm); color: var(--danger); padding: 8px 4px 0; }

    /* Event colors */
    .ev-teal { --ev: #0f766e; } .ev-blue { --ev: #2563eb; } .ev-violet { --ev: #7c3aed; } .ev-pink { --ev: #db2777; }
    .ev-orange { --ev: #ea580c; } .ev-green { --ev: #16a34a; } .ev-slate { --ev: #475569; }

    /* Agenda */
    .side { display: flex; flex-direction: column; gap: 16px; position: sticky; top: 16px; }
    .agenda, .overdue { padding: 16px; }
    .agenda-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
    .agenda-head h2 { font-size: var(--text-md); display: flex; align-items: center; gap: 6px; }
    .agenda-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
    .agenda-item {
      display: grid; grid-template-columns: 4px 72px minmax(0, 1fr); gap: 10px; align-items: start; width: 100%;
      padding: 8px 6px; border: 0; border-radius: var(--radius); background: transparent; text-align: left; cursor: pointer;
    }
    .agenda-item:hover { background: var(--surface-hover); }
    .bar { align-self: stretch; border-radius: 4px; background: var(--ev); min-height: 32px; }
    .bar.task { background: var(--border-strong); }
    .bar.task.late { background: var(--danger); }
    .when { font-size: var(--text-xs); font-weight: 600; color: var(--text-2); padding-top: 2px; display: inline-flex; gap: 4px; align-items: center; }
    .what { display: flex; flex-direction: column; min-width: 0; gap: 2px; }
    .title { font-weight: 600; font-size: var(--text-sm); color: var(--text); overflow-wrap: anywhere; }
    .title.struck { text-decoration: line-through; color: var(--text-3); }
    .meta { font-size: var(--text-xs); color: var(--text-3); display: inline-flex; align-items: center; gap: 4px; }
    .agenda-empty { padding: 20px 0 8px; text-align: center; color: var(--text-3); font-size: var(--text-sm); display: flex; flex-direction: column; gap: 6px; align-items: center; }
    .more-note { margin-top: 6px; padding-left: 6px; }

    /* Dialog */
    .form { display: flex; flex-direction: column; gap: 14px; }
    .form .field + .field { margin-top: 0; }
    .when { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 8px 12px; align-items: center; }
    .dt { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); gap: 8px; }
    .opt { font-weight: 400; color: var(--text-3); font-size: var(--text-xs); }
    .swatches { display: flex; gap: 8px; flex-wrap: wrap; }
    .swatch-btn { width: 28px; height: 28px; border-radius: 50%; border: 0; background: var(--ev); color: #fff; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
    .swatch-btn[aria-checked='true'] { box-shadow: 0 0 0 2px var(--surface), 0 0 0 4px var(--ev); }
    .view-title { display: flex; align-items: center; gap: 10px; font-size: var(--text-lg); }
    .swatch { width: 12px; height: 12px; border-radius: 4px; background: var(--ev); flex-shrink: 0; }
    .view { display: flex; flex-direction: column; gap: 10px; }
    .view p { display: flex; gap: 8px; align-items: flex-start; }
    .view .desc { white-space: pre-wrap; color: var(--text-2); }

    @media (max-width: 1180px) {
      .layout { grid-template-columns: minmax(0, 1fr); }
      .side { position: static; display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); align-items: start; }
    }
    @media (max-width: 860px) {
      .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @media (max-width: 640px) {
      .calendar { padding: 8px 4px 4px; border-radius: var(--radius); }
      .cal-head { padding: 0 4px 8px; }
      .grid { border: 0; }
      .weekday { padding: 6px 0; text-align: center; background: none; }
      .day { min-height: 52px; align-items: center; border-left: 0; padding: 4px 0; }
      .week + .week .day { border-top: 0; }
      .day.weekend, .day.out { background: none; }
      .day.selected { box-shadow: none; border-radius: var(--radius); }
      .day-top { justify-content: center; }
      .add, .chips { display: none; }
      .dots { display: flex; gap: 3px; justify-content: center; }
      .dot { width: 5px; height: 5px; border-radius: 50%; background: var(--ev); }
      .dot.task { background: var(--text-3); }
      .dot.late { background: var(--danger); }
      .stat { padding: 10px 12px; gap: 10px; }
      .stat strong { font-size: var(--text-lg); }
      .stat-icon { width: 30px; height: 30px; }
    }
  `],
})
export class DashboardComponent {
  private auth = inject(AuthService);
  private events$ = inject(EventService);
  private tasks$ = inject(TaskService);
  private facilities = inject(FacilityService);
  private router = inject(Router);
  private toast = inject(ToastService);

  readonly weekdays = WEEKDAYS;
  readonly colors = EVENT_COLORS;
  readonly maxChips = MAX_CHIPS;
  readonly todayKey = dayKey(new Date());
  readonly todayLabel = new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

  readonly month = signal(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  readonly selected = signal(this.todayKey);
  readonly showEvents = signal(true);
  readonly showTasks = signal(true);
  readonly mineOnly = signal(false);

  readonly tasks = signal<Task[]>([]);
  readonly events = signal<CalendarEvent[]>([]);
  /** Events in the next 7 days, kept apart from the month on screen. */
  readonly upcoming = signal<CalendarEvent[]>([]);
  readonly tasksLoaded = signal(false);
  readonly eventsLoaded = signal(false);
  readonly loaded = computed(() => this.tasksLoaded() && this.eventsLoaded());
  readonly eventsError = signal(false);
  private eventsRequest = 0;

  readonly draft = signal<Draft | null>(null);
  readonly viewing = signal<CalendarEvent | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly confirmDelete = signal(false);

  readonly greeting = computed(() => {
    const h = new Date().getHours();
    const first = this.auth.user()?.first_name;
    const part = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
    return first ? `${part}, ${first}` : part;
  });

  readonly monthLabel = computed(() => this.month().toLocaleDateString([], { month: 'long', year: 'numeric' }));
  readonly showingToday = computed(() => {
    const m = this.month(), now = new Date();
    return m.getFullYear() === now.getFullYear() && m.getMonth() === now.getMonth() && this.selected() === this.todayKey;
  });

  /** The weeks on screen, Sunday first. */
  readonly weeks = computed<Day[][]>(() => {
    const first = this.month();
    const start = addDays(first, -first.getDay());
    const daysInMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const count = Math.ceil((first.getDay() + daysInMonth) / 7);
    return Array.from({ length: count }, (_, w) =>
      Array.from({ length: 7 }, (_, i) => {
        const date = addDays(start, w * 7 + i);
        return {
          key: dayKey(date), date,
          inMonth: date.getMonth() === first.getMonth(),
          isToday: dayKey(date) === this.todayKey,
          weekend: i === 0 || i === 6,
        };
      }));
  });

  private readonly range = computed<[Date, Date]>(() => {
    const w = this.weeks();
    return [w[0][0].date, addDays(w[w.length - 1][6].date, 1)];
  });

  private readonly myId = computed(() => this.auth.user()?.id ?? null);

  private readonly visibleTasks = computed(() =>
    this.tasks().filter((t) => t.due_date && (!this.mineOnly() || t.assignee === this.myId())));

  readonly overdue = computed(() =>
    this.visibleTasks()
      .filter((t) => t.status !== 'done' && t.due_date! < this.todayKey)
      .sort((a, b) => a.due_date!.localeCompare(b.due_date!)));
  readonly dueToday = computed(() => this.visibleTasks().filter((t) => t.status !== 'done' && t.due_date === this.todayKey));
  readonly dueThisWeek = computed(() => {
    const end = dayKey(addDays(new Date(), 6));
    return this.visibleTasks().filter((t) => t.status !== 'done' && t.due_date! >= this.todayKey && t.due_date! <= end).length;
  });

  /** Everything to draw, by local day. */
  private readonly byDay = computed(() => {
    const map = new Map<string, DayItem[]>();
    const push = (k: string, item: DayItem) => {
      const list = map.get(k);
      list ? list.push(item) : map.set(k, [item]);
    };
    const [from, to] = this.range();
    const mine = this.myId();

    if (this.showEvents()) {
      for (const e of this.events()) {
        if (this.mineOnly() && e.created_by !== mine) continue;
        const [first, last] = eventDays(e);
        for (let d = first < from ? from : first; d <= last && d < to; d = addDays(d, 1)) {
          const k = dayKey(d);
          const isFirst = k === dayKey(first);
          push(k, {
            kind: 'event', key: `e${e.id}`, event: e, continues: !isFirst,
            time: e.all_day || !isFirst ? '' : shortClock(new Date(e.start)),
          });
        }
      }
    }
    if (this.showTasks()) {
      for (const t of this.visibleTasks()) {
        push(t.due_date!, { kind: 'task', key: `t${t.id}`, task: t, overdue: t.status !== 'done' && t.due_date! < this.todayKey });
      }
    }
    for (const list of map.values()) list.sort(compareItems);
    return map;
  });

  readonly selectedItems = computed(() => this.byDay().get(this.selected()) ?? []);
  readonly selectedLabel = computed(() => {
    const k = this.selected();
    const label = fromKey(k).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
    if (k === this.todayKey) return `Today · ${label}`;
    if (k === dayKey(addDays(new Date(), 1))) return `Tomorrow · ${label}`;
    return label;
  });
  readonly agendaSummary = computed(() => {
    const items = this.selectedItems();
    const ev = items.filter((i) => i.kind === 'event').length;
    const tk = items.length - ev;
    const parts = [];
    if (ev) parts.push(`${ev} ${ev === 1 ? 'event' : 'events'}`);
    if (tk) parts.push(`${tk} ${tk === 1 ? 'task' : 'tasks'} due`);
    return parts.join(' · ') || 'Free';
  });

  /** A method, not a computed: the form edits the draft in place. */
  rangeError(): string {
    const d = this.draft();
    if (!d || !d.startDate || !d.endDate) return '';
    const [s, e] = this.bounds(d);
    return e < s ? 'The event can’t end before it starts.' : '';
  }

  constructor() {
    effect(() => {
      const fid = this.facilities.currentId();
      if (!fid) return;
      untracked(() => { this.loadTasks(fid); this.loadUpcoming(fid); });
    });
    effect(() => {
      const fid = this.facilities.currentId();
      const [from, to] = this.range();
      if (!fid) return;
      untracked(() => this.loadEvents(fid, from, to));
    });
  }

  // ── Loading ───────────────────────────────────────────────

  private loadTasks(fid: number) {
    this.tasks$.list(fid).subscribe({
      next: (list) => { this.tasks.set(list); this.tasksLoaded.set(true); },
      error: () => { this.tasksLoaded.set(true); this.toast.error('Couldn’t load tasks.'); },
    });
  }

  private loadEvents(fid: number, from: Date, to: Date) {
    const id = ++this.eventsRequest;
    this.eventsError.set(false);
    this.events$.list(fid, from, to).subscribe({
      next: (list) => { if (id === this.eventsRequest) { this.events.set(list); this.eventsLoaded.set(true); } },
      error: () => { if (id === this.eventsRequest) { this.eventsError.set(true); this.eventsLoaded.set(true); } },
    });
  }

  private loadUpcoming(fid: number) {
    const start = fromKey(this.todayKey);
    this.events$.list(fid, start, addDays(start, 7)).subscribe({ next: (list) => this.upcoming.set(list), error: () => {} });
  }

  reloadEvents() {
    const fid = this.facilities.currentId();
    if (!fid) return;
    const [from, to] = this.range();
    this.loadEvents(fid, from, to);
    this.loadUpcoming(fid);
  }

  // ── Navigation ────────────────────────────────────────────

  itemsFor(key: string): DayItem[] {
    return this.byDay().get(key) ?? [];
  }

  shiftMonth(n: number) {
    const m = this.month();
    this.month.set(new Date(m.getFullYear(), m.getMonth() + n, 1));
  }

  goToday() {
    const now = new Date();
    this.month.set(new Date(now.getFullYear(), now.getMonth(), 1));
    this.selected.set(this.todayKey);
  }

  select(key: string) {
    this.selected.set(key);
    const d = fromKey(key), m = this.month();
    if (d.getMonth() !== m.getMonth() || d.getFullYear() !== m.getFullYear()) {
      this.month.set(new Date(d.getFullYear(), d.getMonth(), 1));
    }
  }

  jumpTo(key: string | null | undefined) {
    if (key) this.select(key);
  }

  openTask(t: Task) {
    this.router.navigate(['/tasks'], { queryParams: { task: t.id } });
  }

  // ── Event dialog ──────────────────────────────────────────

  openNew(key?: string) {
    const day = key ?? this.selected();
    let start = fromKey(day);
    if (day === this.todayKey) {
      const now = new Date();
      start.setHours(Math.min(now.getHours() + 1, 23), 0, 0, 0);
    } else {
      start.setHours(9, 0, 0, 0);
    }
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    if (dayKey(end) !== day) end.setTime(start.getTime() + 30 * 60 * 1000);
    if (key) this.selected.set(key);
    this.openDraft({
      id: null, title: '', allDay: false,
      startDate: day, startTime: hhmm(start), endDate: dayKey(end), endTime: hhmm(end),
      location: '', description: '', color: 'teal',
    });
  }

  openEvent(e: CalendarEvent) {
    if (!e.can_edit) {
      this.draft.set(null);
      this.viewing.set(e);
      return;
    }
    const s = new Date(e.start), en = new Date(e.end);
    this.openDraft({
      id: e.id, title: e.title, allDay: e.all_day,
      startDate: dayKey(s), startTime: e.all_day ? '09:00' : hhmm(s),
      endDate: dayKey(e.all_day ? en : eventDays(e)[1]), endTime: e.all_day ? '10:00' : hhmm(en),
      location: e.location, description: e.description, color: e.color,
    });
  }

  private openDraft(d: Draft) {
    this.viewing.set(null);
    this.error.set('');
    this.confirmDelete.set(false);
    this.draft.set(d);
  }

  /** Moving the start keeps the event's length. */
  setStartDate(value: string) {
    const d = this.draft();
    if (!d || !value) { if (d) d.startDate = value; return; }
    const shift = d.startDate ? fromKey(value).getTime() - fromKey(d.startDate).getTime() : 0;
    d.startDate = value;
    if (d.endDate) d.endDate = dayKey(new Date(fromKey(d.endDate).getTime() + shift));
    if (!d.endDate || d.endDate < value) d.endDate = value;
    this.draft.set({ ...d });
  }

  setStartTime(value: string) {
    const d = this.draft();
    if (!d) return;
    if (value && d.startTime && d.endTime && d.startDate) {
      const [s, e] = this.bounds(d);
      const length = e.getTime() - s.getTime();
      d.startTime = value;
      const newEnd = new Date(this.bounds(d)[0].getTime() + Math.max(length, 0));
      d.endDate = dayKey(newEnd);
      d.endTime = hhmm(newEnd);
    } else {
      d.startTime = value;
    }
    this.draft.set({ ...d });
  }

  private bounds(d: Draft): [Date, Date] {
    if (d.allDay) return [fromKey(d.startDate), fromKey(d.endDate)];
    return [new Date(`${d.startDate}T${d.startTime || '00:00'}`), new Date(`${d.endDate}T${d.endTime || '00:00'}`)];
  }

  save() {
    const d = this.draft();
    const fid = this.facilities.currentId();
    if (!d || !fid || this.busy() || !d.title.trim() || this.rangeError()) return;
    const [start, end] = this.bounds(d);
    const body = {
      title: d.title.trim(), all_day: d.allDay, start: start.toISOString(), end: end.toISOString(),
      location: d.location.trim(), description: d.description.trim(), color: d.color,
    };
    this.busy.set(true);
    this.error.set('');
    const req = d.id ? this.events$.update(d.id, body) : this.events$.create({ ...body, facility: fid });
    req.subscribe({
      next: (saved) => {
        this.busy.set(false);
        this.events.update((list) => [...list.filter((x) => x.id !== saved.id), saved]);
        this.reloadUpcoming();
        this.draft.set(null);
        this.select(dayKey(new Date(saved.start)));
        this.toast.show(d.id ? 'Event updated' : 'Event added');
      },
      error: (err) => { this.busy.set(false); this.error.set(apiError(err, 'Couldn’t save the event.')); },
    });
  }

  remove() {
    const d = this.draft();
    if (!d?.id || this.busy()) return;
    this.busy.set(true);
    this.events$.delete(d.id).subscribe({
      next: () => {
        this.busy.set(false);
        this.events.update((list) => list.filter((x) => x.id !== d.id));
        this.reloadUpcoming();
        this.draft.set(null);
        this.toast.show('Event deleted');
      },
      error: (err) => { this.busy.set(false); this.error.set(apiError(err, 'Couldn’t delete the event.')); },
    });
  }

  private reloadUpcoming() {
    const fid = this.facilities.currentId();
    if (fid) this.loadUpcoming(fid);
  }

  @HostListener('document:keydown.escape')
  close() {
    this.draft.set(null);
    this.viewing.set(null);
  }

  // ── Display helpers ───────────────────────────────────────

  name = displayName;

  dayAria(day: Day): string {
    const n = this.itemsFor(day.key).length;
    const label = day.date.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
    return n ? `${label}, ${n} ${n === 1 ? 'item' : 'items'}` : label;
  }

  agendaTime(e: CalendarEvent): string {
    if (e.all_day) return 'All day';
    const s = new Date(e.start), en = new Date(e.end);
    const k = this.selected();
    if (dayKey(s) !== k) return dayKey(en) === k ? `until ${clock(en)}` : 'All day';
    return clock(s);
  }

  longWhen(e: CalendarEvent): string {
    const s = new Date(e.start), en = new Date(e.end);
    const date = (d: Date) => d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
    if (e.all_day) {
      return dayKey(s) === dayKey(en) ? `${date(s)} · all day` : `${date(s)} – ${date(en)} · all day`;
    }
    return dayKey(s) === dayKey(en)
      ? `${date(s)} · ${clock(s)} – ${clock(en)}`
      : `${date(s)} ${clock(s)} – ${date(en)} ${clock(en)}`;
  }

  statusLabel(t: Task): string {
    return t.status === 'done' ? 'Done' : t.status === 'in_progress' ? 'In progress' : 'To do';
  }

  shortDate(key: string): string {
    return fromKey(key).toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  lateBy(key: string): string {
    const days = Math.round((fromKey(this.todayKey).getTime() - fromKey(key).getTime()) / 86400000);
    return days === 1 ? '1 day late' : `${days} days late`;
  }
}

/** All-day events, then timed events by start, then due tasks (open first, by priority). */
function compareItems(a: DayItem, b: DayItem): number {
  const rank = (i: DayItem) => (i.kind === 'event' ? (i.event.all_day || i.continues ? 0 : 1) : 2);
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (a.kind === 'event' && b.kind === 'event') return a.event.start.localeCompare(b.event.start);
  if (a.kind === 'task' && b.kind === 'task') {
    const done = Number(a.task.status === 'done') - Number(b.task.status === 'done');
    return done || PRIORITY_RANK[a.task.priority] - PRIORITY_RANK[b.task.priority];
  }
  return 0;
}
