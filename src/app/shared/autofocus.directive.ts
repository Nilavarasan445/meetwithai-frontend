import { AfterViewInit, Directive, ElementRef, Input, inject } from '@angular/core';

/**
 * Focuses the element when it appears. The plain HTML `autofocus` attribute only
 * works on page load, not for fields inside dialogs Angular renders later.
 */
@Directive({ selector: '[appAutofocus]', standalone: true })
export class AutofocusDirective implements AfterViewInit {
  private el = inject(ElementRef<HTMLElement>);
  /** For inputs and textareas: where to put the cursor ('end-of-first-line' for templates). */
  @Input() appAutofocus: '' | 'end-of-first-line' = '';

  ngAfterViewInit() {
    setTimeout(() => {
      const el = this.el.nativeElement as HTMLTextAreaElement;
      el.focus({ preventScroll: true });
      if (this.appAutofocus === 'end-of-first-line' && typeof el.setSelectionRange === 'function') {
        const nl = el.value.indexOf('\n');
        const pos = nl === -1 ? el.value.length : nl;
        el.setSelectionRange(pos, pos);
        el.scrollTop = 0;
      }
    });
  }
}
