import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { InicioComponent } from './inicio';
import { AuthService } from '../services/auth.service';
import { SweetAlertService } from '../core/services/sweet-alert.service';
import { environment } from '../../environments/environment';

describe('InicioComponent', () => {
  let component: InicioComponent;
  let fixture: ComponentFixture<InicioComponent>;
  let httpMock: HttpTestingController;
  let esSuperAdminMock = false;

  const flushAdminRequests = (overrides: {
    sedes?: any[];
    inventario?: any[];
    entregas?: any[];
    ingredientes?: any[];
    unidades?: any[];
  } = {}) => {
    httpMock.match(`${environment.apiUrl}/sedes/`).forEach(r => r.flush(overrides.sedes ?? []));
    httpMock.match(`${environment.apiUrl}/inventario/`).forEach(r => r.flush(overrides.inventario ?? []));
    httpMock.match(`${environment.apiUrl}/entregas/`).forEach(r => r.flush(overrides.entregas ?? []));
    httpMock.match(`${environment.apiUrl}/ingredientes/`).forEach(r => r.flush(overrides.ingredientes ?? []));
    httpMock.match(`${environment.apiUrl}/unidades_medida/`).forEach(r => r.flush(overrides.unidades ?? []));
  };

  beforeEach(async () => {
    esSuperAdminMock = false;
    localStorage.clear();

    await TestBed.configureTestingModule({
      imports: [InicioComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: AuthService,
          useValue: {
            obtenerUsuario: () => ({
              id_institucion: 12,
              nombre: 'Ana',
              apellido: 'Pérez',
              correo: 'ana@example.com',
              rol: esSuperAdminMock ? 'SuperAdministrador' : 'Administrador',
            }),
            esSuperAdministrador: () => esSuperAdminMock,
            esSupervisor: () => false,
            obtenerToken: () => 'fake-token',
            normalizarRol: (r: string) => (r || '').toLowerCase(),
          },
        },
        {
          provide: SweetAlertService,
          useValue: {
            success: vi.fn(),
            warning: vi.fn(),
            confirm: vi.fn().mockResolvedValue({ isConfirmed: false }),
          },
        },
      ],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(InicioComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    flushAdminRequests();
    await fixture.whenStable();
  });

  afterEach(() => {
    httpMock.match(() => true).forEach(r => r.flush([]));
    httpMock.verify();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('counts all pending deliveries in totalDespachosPorRecibir while capping remesasPendientesAdmin at 5', () => {
    component.entregasBase = Array.from({ length: 7 }, (_, i) => ({
      id: i + 1,
      numeroFactura: `REM-${i + 1}`,
      loteRegistro: `L-${i + 1}`,
      ingrediente: 'Arroz',
      tipoMercado: 'No Perecedero',
      frecuencia: 'Semanal',
      cantidad: 10,
      unidad: 'Kg',
      fechaRecepcion: `2026-12-0${(i % 7) + 1}`,
      fechaVencimiento: '2026-12-20',
      estado: 'PENDIENTE',
      institucionNombre: 'I.E. Prueba',
      sedeNombre: 'Sede Principal',
    }));

    expect(component.totalDespachosPorRecibir).toBe(7);
    expect(component.remesasPendientesAdmin.length).toBe(5);
  });

  it('reloads admin endpoints on datos-actualizados event instead of SuperAdmin endpoints', () => {
    component.onDatosActualizados();

    const invReqs = httpMock.match(`${environment.apiUrl}/inventario/`);
    expect(invReqs.length).toBe(1);
    expect(httpMock.match(`${environment.apiUrl}/facturas-compra/`).length).toBe(0);
    flushAdminRequests();
  });

  it('POSTs new inventory item when matching catalog ingredient is loaded', () => {
    component.onDatosActualizados();
    flushAdminRequests({
      ingredientes: [{ id_ingrediente: 44, nombre_ingrediente: 'Arroz Blanco' }],
      unidades: [{ id_unidad_medida: 3, nombre_unidad: 'Kg' }],
    });

    component.nuevoInsumoForm = {
      nombre: 'Arroz Blanco',
      categoria: 'Abarrotes',
      stockActual: 25,
      stockMinimo: 10,
      unidad: 'Kg',
      lote: 'LOT-2026-100',
      diasVencimiento: 40,
    };

    component.guardarNuevoInsumo();

    const postReq = httpMock.expectOne(
      req => req.method === 'POST' && req.url === `${environment.apiUrl}/inventario/`
    );
    expect(postReq.request.body).toEqual(
      expect.objectContaining({
        id_ingrediente: 44,
        cantidad_actual: 25,
        stock_minimo: 10,
        id_unidad_medida: 3,
        id_institucion: 12,
      })
    );
    postReq.flush({ id_inventario: 99 });
    expect(component.insumosAdmin[0].idInventario).toBe(99);
  });

  it('uses zeroed metrics before SuperAdmin data arrives and updates reactively between 8 and 20 days', () => {
    esSuperAdminMock = true;
    const superFixture = TestBed.createComponent(InicioComponent);
    const superComp = superFixture.componentInstance;
    superFixture.detectChanges();

    expect(superComp.metricas.totalContratos).toBe(0);
    expect(superComp.metricas.totalFacturas).toBe(0);
    expect(superComp.metricas.totalSedes).toBe(0);

    const hoy = new Date();
    const fmt = (offset: number) => {
      const d = new Date(hoy);
      d.setDate(d.getDate() + offset);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    superComp.datosRealesSuperAdmin = true;
    superComp.contratosBase = [
      { id: 1, numero_contrato: 'CT-1', vigencia: '2026', estado: 'VIGENTE', raciones: 100, valor: 1000 },
      { id: 2, numero_contrato: 'CT-2', vigencia: '2025', estado: 'FINALIZADO', raciones: 50, valor: 500 },
    ];
    superComp.institucionesBase = [{ id_institucion: 1, nombre_institucion: 'IE A', estado: 'ACTIVO' }];
    superComp.sedesBase = [{ id_sede: 10, id_institucion: 1, estado: 'ACTIVO' }];
    superComp.facturasBase = [
      { fecha_compra: fmt(-2), estado: 'REGISTRADA', detalles: [{ fecha_vencimiento: fmt(5) }] },
      { fecha_compra: fmt(-15), estado: 'REGISTRADA', detalles: [{ fecha_vencimiento: fmt(14) }] },
    ];

    superComp.rangoDias = 8;
    superComp.recalcularMetricas();
    expect(superComp.metricas.totalContratos).toBe(1);
    expect(superComp.metricas.totalFacturas).toBe(1);
    expect(superComp.metricas.lotesEnRiesgo).toBe(1);

    superComp.cambiarRangoDias(20);
    expect(superComp.metricas.totalContratos).toBe(2);
    expect(superComp.metricas.totalFacturas).toBe(2);
    expect(superComp.metricas.lotesEnRiesgo).toBe(2);
  });
});
