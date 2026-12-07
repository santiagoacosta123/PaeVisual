import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AuthService } from '../core/auth/auth.service';
import { EntregasService, Entrega } from '../features/entregas/services/entregas.service';
import { DashboardSupervisor } from './dashboard-supervisor';

describe('DashboardSupervisor', () => {
  let component: DashboardSupervisor;
  let fixture: ComponentFixture<DashboardSupervisor>;
  let router: Router;
  const entregasServiceMock = {
    entregas: [] as Entrega[],
    cargar: vi.fn(() => of([] as Entrega[])),
  };
  const authService = {
    obtenerUsuario: () => null,
    obtenerInstitucionesSupervisor: () => [],
    institucionActiva$: of(null),
    obtenerInstitucionActiva: () => null,
    establecerInstitucionActiva: vi.fn(),
    limpiarInstitucionActiva: vi.fn(),
  };

  beforeEach(async () => {
    localStorage.clear();
    entregasServiceMock.entregas = [];
    entregasServiceMock.cargar.mockImplementation(() => of([] as Entrega[]));

    await TestBed.configureTestingModule({
      imports: [DashboardSupervisor],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: authService },
        { provide: EntregasService, useValue: entregasServiceMock },
        { provide: HttpClient, useValue: { get: () => of([]) } },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    fixture = TestBed.createComponent(DashboardSupervisor);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('finishes loading when the institutions request completes empty', () => {
    expect(component.cargando).toBe(false);
    expect(component.instituciones).toEqual([]);
  });

  it('shows selected institution name when an institution is active', () => {
    const inst = {
      id_institucion: 8,
      nombre_institucion: 'Institución Central',
      estado: 'ACTIVO',
      nit: '900123456',
      administrador_asignado: { nombre: 'Ana', apellido: 'Gómez' },
      sedes: [{ id_sede: 1, nombre_sede: 'Sede Norte' }, { id_sede: 2, nombre_sede: 'Sede Sur' }],
    };
    component.cargando = false;
    component.errorMensaje = '';
    component.instituciones = [inst];
    component.institucionActiva = inst;
    (component as any).cdr.detectChanges();
    fixture.detectChanges();

    const texto = fixture.nativeElement.textContent;
    expect(texto).toContain('Control y seguimiento PAE');
    expect(texto).toContain('2 sedes');
    expect(texto).toContain('Todo');
  });

  it('handles institution with empty sedes without crashing', () => {
    const inst = {
      id_institucion: 8,
      nombre_institucion: 'Institución Central',
      estado: '',
      nit: '',
      administrador_asignado: null,
      sedes: [],
    };
    component.cargando = false;
    component.errorMensaje = '';
    component.instituciones = [inst];
    component.institucionActiva = inst;
    (component as any).cdr.detectChanges();
    fixture.detectChanges();

    const texto = fixture.nativeElement.textContent;
    expect(texto).toContain('Control y seguimiento PAE');
    expect(texto).toContain('0 sedes');
    expect(component.institucionActiva.sedes).toEqual([]);
  });

  it('preserves cached deliveries when server sync fails', () => {
    const cached: Entrega[] = [
      {
        id: 1,
        numeroFactura: 'FAC-1',
        loteRegistro: 'LOT-1',
        ingrediente: 'Leche',
        tipoMercado: 'Perecedero',
        frecuencia: 'Semanal',
        cantidad: 20,
        unidad: 'L',
        fechaRecepcion: '2026-12-06',
        fechaVencimiento: '2026-12-12',
        estado: 'RECIBIDA',
        idInstitucion: 8,
        idSede: 1,
      },
    ];
    localStorage.setItem('sirae_entregas_cache_8', JSON.stringify(cached));
    entregasServiceMock.cargar.mockReturnValueOnce(throwError(() => new Error('timeout')));

    component.institucionActiva = {
      id_institucion: 8,
      nombre_institucion: 'Institución Central',
      estado: 'ACTIVO',
      sedes: [{ id_sede: 1, nombre_sede: 'Sede Norte' }],
    };
    component.cargarDatosFlujo();

    expect(component.todasEntregas.length).toBe(1);
    expect(JSON.parse(localStorage.getItem('sirae_entregas_cache_8') || '[]').length).toBe(1);
  });

  it('filters local ISO dates accurately across 8d, 15d, and TOTAL and navigates to historial', () => {
    const fmt = (offset: number) => {
      const d = new Date();
      d.setDate(d.getDate() + offset);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    component.institucionActiva = {
      id_institucion: 8,
      nombre_institucion: 'Institución Central',
      estado: 'ACTIVO',
      sedes: [{ id_sede: 1, nombre_sede: 'Sede Norte' }],
    };
    component.todasEntregas = [
      { id: 1, numeroFactura: 'F1', loteRegistro: 'L1', ingrediente: 'A', tipoMercado: 'Perecedero', frecuencia: 'Semanal', cantidad: 10, unidad: 'Kg', fechaRecepcion: fmt(0), fechaVencimiento: fmt(5), estado: 'RECIBIDA' },
      { id: 2, numeroFactura: 'F2', loteRegistro: 'L2', ingrediente: 'B', tipoMercado: 'Perecedero', frecuencia: 'Semanal', cantidad: 10, unidad: 'Kg', fechaRecepcion: fmt(-12), fechaVencimiento: fmt(5), estado: 'CON_NOVEDAD' },
      { id: 3, numeroFactura: 'F3', loteRegistro: 'L3', ingrediente: 'C', tipoMercado: 'No Perecedero', frecuencia: 'Mensual', cantidad: 10, unidad: 'Kg', fechaRecepcion: fmt(-30), fechaVencimiento: fmt(15), estado: 'RECHAZADA' },
    ];

    component.filtroPeriodo = '8';
    component.procesarMetricas();
    expect(component.totalEntregas).toBe(1);

    component.filtroPeriodo = '15';
    component.procesarMetricas();
    expect(component.totalEntregas).toBe(2);

    component.filtroPeriodo = 'TOTAL';
    component.procesarMetricas();
    expect(component.totalEntregas).toBe(3);

    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    component.irA('historial');
    expect(navSpy).toHaveBeenCalledWith(['/historial-entregas']);
  });
});
