import { HttpErrorResponse, HttpEvent, HttpHandler, HttpInterceptor, HttpRequest } from "@angular/common/http";
import { Injectable, NgZone } from "@angular/core";
import { BehaviorSubject, catchError, filter, map, Observable, switchMap, take, throwError } from "rxjs";
import { AuthService } from "../services/authentication/auth.service";
import { ErrorEmitters } from "../emitters/error.emitters";

@Injectable({
  providedIn: 'root'
})
export class AuthInterceptor implements HttpInterceptor {
  private isRefreshing = false;
  private refreshTokenSubject: BehaviorSubject<any> = new BehaviorSubject<any>(null);

  constructor(
    private authService: AuthService,
    private ngZone: NgZone,
  ) { }

  intercept(request: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {
    // Every HTTP call in the app passes through here, so this is the one
    // place to guard against a request that was *initiated* outside
    // Angular's zone (e.g. from inside a signal effect() - Angular runs
    // those via ngZone.runOutsideAngular() by design) completing outside
    // the zone too. zone.js restores whatever zone was current when the
    // underlying XHR was sent, so without this, every downstream
    // .subscribe() callback - the component code that sets isLoading/
    // data from the response - silently runs outside Angular's zone: the
    // state updates, but NgZone never sees an unstable->stable
    // transition, so no tick() ever fires and the view (spinner/table)
    // never re-renders until some unrelated zone-patched event (a click)
    // forces one. Wrapping every emission in ngZone.run() guarantees
    // automatic change detection fires regardless of where the request
    // was kicked off from.
    return this.runInZone(
      next.handle(this.addAuthToken(request)).pipe(
        catchError((error: HttpErrorResponse) => {
          if (error.status === 401 && !request.url.includes('auth/refresh')) {
            return this.handle401Error(request, next);
          }
          return throwError(() => error);
        }),
        map((response: any) => {
          ErrorEmitters.successEmitter.emit();
          return response;
        })
      )
    );
  }

  private runInZone<T>(source: Observable<T>): Observable<T> {
    return new Observable<T>((subscriber) => {
      const subscription = source.subscribe({
        next: (value) => this.ngZone.run(() => subscriber.next(value)),
        error: (err) => this.ngZone.run(() => subscriber.error(err)),
        complete: () => this.ngZone.run(() => subscriber.complete()),
      });
      return () => subscription.unsubscribe();
    });
  }

  private addAuthToken(request: HttpRequest<any>): HttpRequest<any> {
    const token = localStorage.getItem('access_token');
    if (token) {
      return request.clone({
        setHeaders: { Authorization: `Bearer ${token}` }
      });
    }
    return request;
  }

  private handle401Error(request: HttpRequest<any>, next: HttpHandler) {
    if (!this.isRefreshing) {
      this.isRefreshing = true;
      this.refreshTokenSubject.next(null);

      return this.authService.refresh_token().pipe(
        switchMap((response) => {
          this.isRefreshing = false;
          this.refreshTokenSubject.next(response.access_token);
          return next.handle(this.addAuthToken(request));
        }),
        catchError((error) => {
          this.isRefreshing = false;
          this.authService.logout();
          return throwError(() => error);
        })
      );
    } else {
      return this.refreshTokenSubject.pipe(
        filter(token => token !== null),
        take(1),
        switchMap(token => {
          return next.handle(this.addAuthToken(request));
        })
      );
    }
  }
}