import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

@Injectable({
  providedIn: 'root',
})
export class LoadingService {
  private activeRequests = 0;
  private navigationWindowActive = false;
  private navWindowTimer: ReturnType<typeof setTimeout> | null = null;
  private showTimer: ReturnType<typeof setTimeout> | null = null;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  private maxCapTimer: ReturnType<typeof setTimeout> | null = null;
  private shownAt = 0;

  private readonly _loading$ = new BehaviorSubject<boolean>(false);
  readonly loading$ = this._loading$.asObservable();

  /**
   * Abre una ventana breve de skeleton al cambiar de ruta.
   * Las peticiones en segundo plano fuera de navegación NO disparan el skeleton.
   */
  beginNavigation(): void {
    this.navigationWindowActive = true;
    if (this.navWindowTimer) clearTimeout(this.navWindowTimer);
    this.navWindowTimer = setTimeout(() => {
      this.navigationWindowActive = false;
      this.navWindowTimer = null;
    }, 1500);
  }

  start(): void {
    if (!this.navigationWindowActive) {
      return;
    }
    this.activeRequests++;
    if (this.hideTimer) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    if (this._loading$.value || this.showTimer) {
      return;
    }
    this.showTimer = setTimeout(() => {
      this.showTimer = null;
      if (this.activeRequests > 0 && this.navigationWindowActive) {
        this.shownAt = Date.now();
        this._loading$.next(true);
        if (this.maxCapTimer) clearTimeout(this.maxCapTimer);
        this.maxCapTimer = setTimeout(() => {
          this.maxCapTimer = null;
          this.navigationWindowActive = false;
          this.activeRequests = 0;
          this._loading$.next(false);
        }, 1500);
      }
    }, 100);
  }

  stop(): void {
    if (this.activeRequests <= 0) {
      return;
    }
    this.activeRequests = Math.max(0, this.activeRequests - 1);
    if (this.activeRequests > 0) {
      return;
    }
    this.navigationWindowActive = false;
    if (this.navWindowTimer) {
      clearTimeout(this.navWindowTimer);
      this.navWindowTimer = null;
    }
    if (this.showTimer) {
      clearTimeout(this.showTimer);
      this.showTimer = null;
    }
    if (this.maxCapTimer) {
      clearTimeout(this.maxCapTimer);
      this.maxCapTimer = null;
    }
    if (!this._loading$.value) {
      return;
    }
    const elapsed = Date.now() - this.shownAt;
    const remaining = Math.max(0, 180 - elapsed);
    this.hideTimer = setTimeout(() => {
      this.hideTimer = null;
      if (this.activeRequests === 0) {
        this._loading$.next(false);
      }
    }, remaining);
  }
}
