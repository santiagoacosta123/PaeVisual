import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideMockStore } from '@ngrx/store/testing';
import { AuthService } from '../services/auth.service';
import { LoginComponent } from './login';
import { of, Subject, throwError } from 'rxjs';

describe('LoginComponent', () => {
  let component: LoginComponent;
  let fixture: ComponentFixture<LoginComponent>;
  const authServiceMock = {
    login: vi.fn(),
    despertarBackend: vi.fn(),
    rolPermitido: vi.fn((rol: string | null | undefined) =>
      ['administrador', 'supervisor', 'coordinador', 'coordinador pae', 'jefa de manipuladoras', 'jefamanipuladoras'].includes(rol?.toLowerCase() ?? '')
    ),
    esSupervisor: vi.fn((rol: string | null | undefined) =>
      ['supervisor', 'coordinador', 'coordinador pae'].includes(rol?.toLowerCase() ?? '')
    ),
    esJefa: vi.fn((rol: string | null | undefined) =>
      ['jefa de manipuladoras', 'jefa manipuladoras', 'jefamanipuladoras'].includes(rol?.toLowerCase() ?? '')
    ),
    limpiarSesion: vi.fn(),
    recuperarContrasena: vi.fn(),
    guardarSesion: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [
        provideRouter([]),
        provideMockStore(),
        {
          provide: AuthService,
          useValue: authServiceMock,
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows only email and password authentication', () => {
    expect(fixture.nativeElement.textContent).not.toMatch(/Google|continúa con/i);
  });

  it('stores the authenticated profile and opens the supervisor dashboard', () => {
    const response = {
      access: 'access-token',
      refresh: 'refresh-token',
      usuario: {
        id_usuario: 12,
        nombre: 'Ana',
        apellido: 'Pérez',
        correo: 'ana@example.com',
        numero_documento: '12345',
        rol: 'Supervisor',
      },
    };
    authServiceMock.login.mockReturnValue(of(response));
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate');
    component.loginForm.setValue({
      correo: response.usuario.correo,
      clave: 'password-seguro',
    });

    component.onSubmit();

    expect(authServiceMock.login).toHaveBeenCalledWith({
      correo: response.usuario.correo,
      clave: 'password-seguro',
    });
    expect(authServiceMock.rolPermitido).toHaveBeenCalledWith('Supervisor');
    expect(authServiceMock.guardarSesion).toHaveBeenCalledWith(response);
    expect(navigate).toHaveBeenCalledWith(['/dashboard-supervisor']);
  });

  it('routes the document Coordinator role into the Supervisor dashboard', () => {
    const response = {
      access: 'access-token',
      refresh: 'refresh-token',
      usuario: {
        id_usuario: 14,
        nombre: 'Luis',
        apellido: 'Pérez',
        correo: 'coordinador@example.com',
        numero_documento: '24680',
        rol: 'Coordinador PAE',
      },
    };
    authServiceMock.login.mockReturnValue(of(response));
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    component.loginForm.setValue({ correo: response.usuario.correo, clave: 'password-seguro' });

    component.onSubmit();

    expect(authServiceMock.rolPermitido).toHaveBeenCalledWith('Coordinador PAE');
    expect(authServiceMock.esSupervisor).toHaveBeenCalledWith('Coordinador PAE');
    expect(navigate).toHaveBeenCalledWith(['/dashboard-supervisor']);
  });

  it('routes the Jefa role into daily attendance', () => {
    const response = {
      access: 'access-token',
      refresh: 'refresh-token',
      usuario: {
        id_usuario: 15,
        nombre: 'Carmen',
        apellido: 'Gómez',
        correo: 'jefa@example.com',
        numero_documento: '13579',
        rol: 'Jefa de manipuladoras',
      },
    };
    authServiceMock.login.mockReturnValue(of(response));
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    component.loginForm.setValue({ correo: response.usuario.correo, clave: 'password-seguro' });

    component.onSubmit();

    expect(authServiceMock.rolPermitido).toHaveBeenCalledWith('Jefa de manipuladoras');
    expect(authServiceMock.esJefa).toHaveBeenCalledWith('Jefa de manipuladoras');
    expect(navigate).toHaveBeenCalledWith(['/asistencia-diaria']);
  });

  it('rejects users whose role does not have access to this web application', () => {
    const response = {
      access: 'access-token',
      refresh: 'refresh-token',
      usuario: {
        id_usuario: 13,
        nombre: 'Luisa',
        apellido: 'Gómez',
        correo: 'manipuladora@example.com',
        numero_documento: '54321',
        rol: 'Manipuladora',
      },
    };
    authServiceMock.login.mockReturnValue(of(response));
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate');
    component.loginForm.setValue({
      correo: response.usuario.correo,
      clave: 'password-seguro',
    });

    component.onSubmit();

    expect(authServiceMock.limpiarSesion).toHaveBeenCalled();
    expect(authServiceMock.guardarSesion).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalledWith(['/inicio']);
    expect(component.errorMensaje).toContain('no tiene permiso');
    expect(component.cargando).toBe(false);
  });

  it('releases the loading state when the login server times out', () => {
    authServiceMock.login.mockReturnValue(throwError(() => ({ name: 'TimeoutError' })));
    component.loginForm.setValue({
      correo: 'ana@example.com',
      clave: 'password-seguro',
    });

    component.onSubmit();

    expect(component.cargando).toBe(false);
    expect(component.errorMensaje).toContain('servidor está tardando');
  });

  it('requests a password recovery email for a valid address', () => {
    authServiceMock.recuperarContrasena.mockReturnValue(of({
      mensaje: 'Si el correo está registrado, recibirás un código de verificación.',
    }));
    component.abrirModalRecuperar();
    component.correoRecuperacion = '  ana@example.com  ';

    component.enviarCorreoRecuperacion();

    expect(authServiceMock.recuperarContrasena).toHaveBeenCalledWith({
      correo: 'ana@example.com',
    });
    expect(component.mensajeRecuperacion).toContain('código');
    expect(component.enlaceRecuperacionDesarrollo).toBe('');
    expect(component.enviandoRecuperacion).toBe(false);
  });

  it('opens the recovery dialog from the forgot-password link', () => {
    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('button')
    ) as HTMLButtonElement[];
    const forgotPasswordButton = buttons.find((button) =>
      button.textContent?.includes('¿Olvidaste tu contraseña?')
    );

    expect(forgotPasswordButton).toBeTruthy();
    forgotPasswordButton?.click();
    fixture.detectChanges();

    expect(component.mostrarModalRecuperar).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Enviar código');
  });

  it('shows the continue action only after the recovery code is requested', () => {
    authServiceMock.recuperarContrasena.mockReturnValue(of({
      mensaje: 'Si el correo está registrado, recibirás un código de verificación.',
    }));
    component.loginForm.controls['correo'].setValue('ana@example.com');

    component.abrirModalRecuperar();
    component.enviarCorreoRecuperacion();
    fixture.detectChanges();

    expect(component.correoRecuperacion).toBe('ana@example.com');
    expect(fixture.nativeElement.textContent)
      .toContain('Ingresar código y cambiar contraseña');
  });

  it('continues to the code verification form with the requested email', () => {
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate');
    component.correoRecuperacion = 'ana@example.com';

    component.continuarRecuperacion();

    expect(navigate).toHaveBeenCalledWith(['/recuperar-password'], {
      queryParams: { correo: 'ana@example.com' },
    });
  });

  it('shows the local verification code when the backend uses the console mailer', () => {
    authServiceMock.recuperarContrasena.mockReturnValue(of({
      mensaje: 'Si el correo está registrado, recibirás un código de verificación.',
      debug_code: '123456',
    }));
    component.abrirModalRecuperar();
    component.correoRecuperacion = 'ana@example.com';

    component.enviarCorreoRecuperacion();

    expect(component.codigoRecuperacionDesarrollo).toBe('123456');
    expect(component.mensajeRecuperacion).toContain('Código de prueba');
  });

  it('rejects an invalid recovery email without calling the API', () => {
    component.abrirModalRecuperar();
    component.correoRecuperacion = 'no-es-un-correo';

    component.enviarCorreoRecuperacion();

    expect(authServiceMock.recuperarContrasena).not.toHaveBeenCalled();
    expect(component.errorRecuperacion).toContain('válido');
  });

  it('toggles password visibility between password and text', () => {
    const passwordInput = fixture.nativeElement.querySelector('#clave') as HTMLInputElement;
    const toggleBtn = fixture.nativeElement.querySelector('button[aria-label="Mostrar u ocultar contraseña"]') as HTMLButtonElement;
    expect(passwordInput.type).toBe('password');

    toggleBtn.click();
    fixture.detectChanges();
    expect(component.mostrarClave).toBe(true);
    expect(passwordInput.type).toBe('text');

    toggleBtn.click();
    fixture.detectChanges();
    expect(component.mostrarClave).toBe(false);
    expect(passwordInput.type).toBe('password');
  });

  it('displays account temporary lockout message without revealing sensitive data', () => {
    const lockMessage = 'La cuenta ha sido bloqueada temporalmente por múltiples intentos fallidos de inicio de sesión. Por favor intenta nuevamente más tarde.';
    authServiceMock.login.mockReturnValue(
      throwError(() => ({
        status: 401,
        error: { detail: lockMessage },
      }))
    );
    component.loginForm.setValue({
      correo: 'ana@example.com',
      clave: 'password-incorrecto',
    });

    component.onSubmit();
    fixture.detectChanges();

    expect(component.cargando).toBe(false);
    expect(component.errorMensaje).toBe(lockMessage);
    expect(fixture.nativeElement.textContent).toContain('bloqueada temporalmente');
  });

  it('shows animated submit classes on idle and loading spinner while authenticating', () => {
    const loginSubject = new Subject<any>();
    authServiceMock.login.mockReturnValue(loginSubject.asObservable());

    const submitBtn = fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(submitBtn.classList.contains('btn-login-anim')).toBe(true);
    expect(submitBtn.querySelector('.btn-login-flecha')).toBeTruthy();
    expect(submitBtn.classList.contains('is-loading')).toBe(false);

    component.loginForm.setValue({
      correo: 'ana@example.com',
      clave: 'password-seguro',
    });
    component.onSubmit();
    fixture.detectChanges();

    expect(component.cargando).toBe(true);
    expect(submitBtn.classList.contains('is-loading')).toBe(true);
    expect(submitBtn.textContent).toContain('Iniciando sesión.');

    loginSubject.complete();
  });
});
