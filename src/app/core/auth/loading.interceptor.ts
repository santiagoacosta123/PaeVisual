import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { finalize } from 'rxjs';
import { LoadingService } from '../services/loading.service';

export const loadingInterceptor: HttpInterceptorFn = (req, next) => {
  const loadingService = inject(LoadingService);
  const router = inject(Router);

  const currentUrl = router.url || (typeof window !== 'undefined' ? window.location.pathname : '');
  const isLoginRoute = currentUrl.includes('/login') || currentUrl.includes('/recuperar');
  const isAuthEndpoint =
    req.url.includes('/auth/login') ||
    req.url.includes('/auth/recuperar') ||
    req.url.includes('/auth/password-reset');
  const isBackgroundNotifPoll =
    req.method === 'GET' && req.url.includes('/notificaciones');
  const skipHeader = req.headers.has('X-Skip-Loader');
  const cleanReq = skipHeader
    ? req.clone({ headers: req.headers.delete('X-Skip-Loader') })
    : req;

  // Solo mostrar skeleton en cargas de datos reales fuera del login y sin interferir con polling en segundo plano
  const shouldTrack =
    !isLoginRoute &&
    !isAuthEndpoint &&
    !isBackgroundNotifPoll &&
    !skipHeader &&
    req.method === 'GET';

  if (!shouldTrack) {
    return next(cleanReq);
  }

  loadingService.start();
  return next(cleanReq).pipe(finalize(() => loadingService.stop()));
};
