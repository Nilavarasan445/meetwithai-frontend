import { AfterViewInit, Directive, ElementRef, inject } from '@angular/core';

/**
 * Focuses the element when it appears. The plain HTML `autofocus` attribute only
 * works on page load, not for fields inside dialogs Angular renders later.
 */
@Directive({ selector: '[appAutofocus]', standalone: true })
export class AutofocusDirective implements AfterViewInit {
  private el = inject(ElementRef<HTMLElement>);

  ngAfterViewInit() {
    setTimeout(() => this.el.nativeElement.focus({ preventScroll: true }));
  }
}
