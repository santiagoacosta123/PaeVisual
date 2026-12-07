import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { environment } from '@env/environment';
import { PlanillasOperativasComponent } from './plantillas-operativas';
import { AuthService, InstitucionAsignada, SedeActiva } from '@core/auth';
import { EntregasService } from '../features/entregas/services/entregas.service';
import { SiraeService } from '../features/contratos/services/contratos_pae.service';
import { SweetAlertService } from '../sweet-alert.service';
import {
  FirmaDigitalRegistro,
  PlanillasOperativasService,
  PlanillaRemisionData,
} from '../services/planillas-operativas.service';

describe('PlanillasOperativasComponent - Firmas Digitales', () => {
  let fixture: ComponentFixture<PlanillasOperativasComponent>;
  let component: PlanillasOperativasComponent;
  let planillasService: PlanillasOperativasService;

  const institucionMock: InstitucionAsignada = {
    id_institucion: 10,
    nombre_institucion: 'IE Francisco Antonio Ulloa',
    representante_legal: 'Rector Prueba',
    telefono: '3110000000',
  };

  const sedeMock: SedeActiva = {
    id_sede: 25,
    nombre_sede: 'Sede Principal',
    id_institucion: 10,
    nombre_institucion: 'IE Francisco Antonio Ulloa',
  };

  const institucionSubject = new BehaviorSubject<InstitucionAsignada | null>(institucionMock);
  const sedeSubject = new BehaviorSubject<SedeActiva | null>(sedeMock);

  const authStub = {
    institucionActiva$: institucionSubject.asObservable(),
    sedeActiva$: sedeSubject.asObservable(),
    obtenerUsuario: vi.fn(() => ({
      id_usuario: 99,
      nombre: 'Laura',
      apellido: 'Gómez',
      correo: 'supervisor@pae.gov.co',
      numero_documento: '1061000222',
      rol: 'Supervisor',
    })),
    esSupervisor: vi.fn((rol: string) => String(rol || '').toLowerCase().includes('supervisor')),
    esSuperAdministrador: vi.fn(() => false),
  };

  const alertasStub = {
    success: vi.fn(() => Promise.resolve()),
    warning: vi.fn(() => Promise.resolve()),
    error: vi.fn(() => Promise.resolve()),
    confirm: vi.fn(() => Promise.resolve({ isConfirmed: true })),
  };

  const entregasStub = {
    cargar: vi.fn(() => of([])),
    exportarExcel: vi.fn(),
  };

  const siraeStub = {
    getSedes: vi.fn(() => of([{ id_sede: 25, nombre_sede: 'Sede Principal', codigo_dane: '1190010001' }])),
    getContratos: vi.fn(() => of([{ id_sede: 25, id_institucion: 10, cupos: 120, estado: 'ACTIVO' }])),
  };

  function crearRemisionBase(): PlanillaRemisionData {
    return {
      municipio: 'POPAYÁN',
      periodo: 'MINUTA_1',
      fechaInicio: '2026-10-19',
      fechaTerminacion: '2026-11-13',
      contratoNumero: 'CTR-001',
      operador: 'Operador PAE',
      institucionEducativa: 'IE Francisco Antonio Ulloa',
      sede: 'Sede Principal',
      codigoDane: '1190010001',
      modalidad: 'RPS',
      tipo: 'CAJ',
      diasAtender: 20,
      cupos: {
        preescolar: 10,
        primaria13: 30,
        primaria45: 20,
        secundaria: 40,
        media: 20,
        totalCupos: 120,
        racionesTotales: 2400,
      },
      ciclosMenus: '1 - 20',
      noPerecederos: [],
      perecederos: [],
      aseo: [],
      firmas: {
        manipuladoraNombre: 'Ana Manipuladora',
        manipuladoraCedula: '1061111222',
        rectorNombre: 'Rector Prueba',
        rectorCedula: '76000001',
        rectorTelefono: '3110000000',
        rectorCargo: 'RECTOR / DIRECTIVO DOCENTE',
        operadorNombre: '_________________',
        operadorCedula: '_________________',
        operadorTelefono: '_________________',
        operadorCargo: 'SUPERVISOR / OPERADOR PAE',
        supervisorFirma: null,
      },
    };
  }

  beforeEach(async () => {
    localStorage.clear();
    vi.clearAllMocks();

    await TestBed.configureTestingModule({
      imports: [PlanillasOperativasComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthService, useValue: authStub },
        { provide: SweetAlertService, useValue: alertasStub },
        { provide: EntregasService, useValue: entregasStub },
        { provide: SiraeService, useValue: siraeStub },
      ],
    }).compileComponents();

    planillasService = TestBed.inject(PlanillasOperativasService);
    vi.spyOn(planillasService, 'obtenerPlanillasDesdeBackend').mockImplementation((params) => {
      const claveFirmas = planillasService.claveFirmasRemision(
        params.institucionId,
        params.sedeId || 0,
        params.periodo,
        params.fechaInicio
      );
      return of({
        remision: planillasService.aplicarFirmasGuardadasARemision(crearRemisionBase(), claveFirmas),
        kardex: planillasService.crearPlanillaKardexVacia(params),
        minutaPatron: [],
        resumenActividad: { entregas_count: 0, salidas_count: 0, entradas_count: 0, asistencias_count: 0 },
        origenCupos: 'CONTRATO',
      });
    });

    fixture = TestBed.createComponent(PlanillasOperativasComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve, 40));
    fixture.detectChanges();
  });

  it('precarga datos del supervisor autenticado cuando las casillas tienen placeholder', async () => {
    await component.abrirModalFirmaSupervisor();

    expect(component.modalFirmaAbierto).toBe(true);
    expect(component.tipoFirmanteActivo).toBe('supervisor');
    expect(component.firmaModalNombre).toBe('Laura Gómez');
    expect(component.firmaModalCedula).toBe('1061000222');
  });

  it('advierte al supervisor si hay facturas en tránsito antes de firmar la remisión', async () => {
    if (component.planillaRemision) {
      component.planillaRemision.controlEntregas = {
        totalFacturas: 1,
        facturasRecibidas: 0,
        facturasEnTransito: 1,
        facturasConNovedad: 0,
        facturasRechazadas: 0,
        listoParaFirmaSupervisor: false,
        facturas: [
          {
            numeroFactura: 'FAC-20261201-0001',
            fecha: '2026-12-01',
            estado: 'EN_TRANSITO',
            totalProductos: 3,
            recibidos: 0,
            enTransito: 3,
            conNovedad: 0,
            receptor: '',
          },
        ],
      };
    }
    alertasStub.confirm.mockResolvedValueOnce({ isConfirmed: false });

    await component.abrirModalFirmaSupervisor();

    expect(alertasStub.confirm).toHaveBeenCalled();
    expect(component.modalFirmaAbierto).toBe(false);
  });

  it('guarda, persiste y elimina solo la firma digital del supervisor manteniendo intacta la manipuladora', async () => {
    const firmaSup: FirmaDigitalRegistro = {
      imagenDataUrl: 'data:image/png;base64,BBB',
      firmanteNombre: 'Laura Gómez',
      firmanteCedula: '1061000222',
      firmanteTelefono: '3109998888',
      cargo: 'SUPERVISOR / OPERADOR PAE',
      fechaHora: '2026-12-01T15:05:00.000Z',
      codigoVerificacion: 'PAE-SUP-5678EFGH',
    };

    await component.abrirModalFirmaSupervisor();
    component.guardarFirmaDigital(firmaSup);

    expect(component.planillaRemision?.firmas.supervisorFirma?.codigoVerificacion).toBe('PAE-SUP-5678EFGH');
    expect(component.planillaRemision?.firmas.manipuladoraNombre).toBe('Ana Manipuladora');
    expect(fixture.nativeElement.textContent).toContain('Firmado digitalmente');
    expect(fixture.nativeElement.textContent).toContain('PAE-SUP-5678EFGH');
    expect(fixture.nativeElement.textContent).not.toContain('Firmar Manipuladora');

    // Simular recarga desde backend y verificar que conserva la firma del supervisor
    component.sincronizarConManipuladoras();
    await new Promise(resolve => setTimeout(resolve, 20));
    fixture.detectChanges();

    expect(component.planillaRemision?.firmas.supervisorFirma?.codigoVerificacion).toBe('PAE-SUP-5678EFGH');

    await component.eliminarFirmaSupervisor();
    expect(component.planillaRemision?.firmas.supervisorFirma).toBeNull();
  });
});

describe('PlanillasOperativasService - Conexión completa de fuentes', () => {
  let service: PlanillasOperativasService;
  let httpMock: HttpTestingController;

  const entregasServiceStub = {
    cargar: vi.fn(() =>
      of([
        {
          id: 101,
          idInstitucion: 10,
          idSede: 25,
          documentoEntrega: 'FAC-20261019-9999',
          ingrediente: 'Arroz',
          tipoMercado: 'Granos',
          frecuencia: 'Mensual',
          cantidad: 50,
          unidad: 'Kg',
          fechaRecepcion: '2026-10-20',
          fechaVencimiento: '2027-01-01',
          estado: 'RECIBIDA',
          usuarioReceptorNombre: 'Ana Jefa',
        },
      ])
    ),
  };

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: EntregasService, useValue: entregasServiceStub },
        { provide: SiraeService, useValue: { getContratos: () => of([]) } },
      ],
    });
    service = TestBed.inject(PlanillasOperativasService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('cruza asistencia, grados dinámicos, platos personalizados, preparaciones y entregas en las planillas', () => {
    let resultado: any = null;

    service
      .obtenerPlanillasDesdeBackend({
        institucionId: 10,
        institucionNombre: 'IE Prueba',
        sedeId: 25,
        sedeNombre: 'Sede Principal',
        periodo: 'MINUTA_1',
        fechaInicio: '2026-10-19',
        fechaFin: '2026-11-13',
      })
      .subscribe((res) => {
        resultado = res;
      });

    httpMock
      .expectOne((r) => r.url === `${environment.apiUrl}/reportes/plantillas-operativas/datos/`)
      .flush({
        encabezado: { dias_atender: 20 },
        cupos: { preescolar: 20, primaria13: 40, primaria45: 20, secundaria: 20, media: 0, total: 100 },
        responsables: {},
        remision: { no_perecederos: [], perecederos: [], aseo: [] },
        kardex: {
          dias: ['2026-10-19', '2026-10-20'],
          raciones_dia: [0, 0],
          total_atendido: 0,
          alimentos: [
            {
              id_ingrediente: 501,
              nombre: 'ARROZ',
              unidad: 'Kg',
              entradaEntregas: 50,
              entradaInventarioManual: 0,
              gastos: [0, 0],
            },
          ],
        },
        minuta_patron: [],
      });

    httpMock.expectOne(`${environment.apiUrl}/menus/?page_size=500`).flush([
      {
        id_menu: 300,
        id_sede: 25,
        id_plato: 77,
        fecha: '2026-10-19',
        estado: 'Aprobado',
        ninos_presentes: 90,
        informacion_nutricional: '[SEDE:25] [MENU_CICLO:1] [Estipulado PAE] Arroz con pollo especial',
      },
      {
        id_menu: 301,
        id_sede: 25,
        id_plato: 77,
        fecha: '2026-10-20',
        estado: 'Rechazado',
        ninos_presentes: 90,
        informacion_nutricional: '[SEDE:25] [MENU_CICLO:2] Arroz rechazado',
      },
    ]);

    httpMock.expectOne(`${environment.apiUrl}/platos/?page_size=500`).flush([
      {
        id_plato: 77,
        nombre_plato: 'Arroz con pollo especial',
        receta_componentes: [{ id_ingrediente: 501, nombre_ingrediente: 'ARROZ' }],
      },
    ]);

    httpMock.expectOne(`${environment.apiUrl}/gramage/?page_size=500`).flush([
      {
        id_ingrediente: 501,
        nombre_ingrediente: 'ARROZ',
        id_grado: 888,
        cantidad_gramaje: 100,
        abreviatura_unidad_medida: 'g',
        estado: 'ACTIVO',
      },
    ]);

    httpMock.expectOne(`${environment.apiUrl}/grados/`).flush([
      { id_grado: 888, nombre_grado: 'Primero' },
    ]);

    httpMock.expectOne(`${environment.apiUrl}/asistencia-diaria/`).flush([
      { id_asistencia: 1, id_grado: 888, fecha: '2026-10-19', ninos_presentes: 80, id_usuario_manipuladora: 5 },
    ]);

    httpMock.expectOne(`${environment.apiUrl}/preparacion-asignada/`).flush([
      { id_preparacion_asignada: 11, id_menu: 300, id_plato: 77, fecha: '2026-10-19', estado_preparacion: 'Finalizado' },
    ]);

    httpMock.expectOne(`${environment.apiUrl}/detalle-platos/`).flush([
      { id_detalle_plato: 1, id_menu: 300, id_plato: 77, porcion_por_nino: 1, total_a_preparar: 80 },
    ]);

    expect(resultado).toBeTruthy();
    // Factura conectada en Remisión
    expect(resultado.remision.controlEntregas.totalFacturas).toBe(1);
    expect(resultado.remision.controlEntregas.facturasRecibidas).toBe(1);
    expect(resultado.remision.controlEntregas.facturas[0].numeroFactura).toBe('FAC-20261019-9999');

    // Día 1 (aprobado + asistencia 80) calcula consumo; Día 2 (rechazado) queda vacío
    const dia1 = resultado.kardex.diasCalendario[0];
    const dia2 = resultado.kardex.diasCalendario[1];
    expect(dia1.raciones).toBe(80);
    expect(dia1.preparacionEstado).toBe('Finalizado');
    expect(dia1.porcionesPreparadas).toBe(80);
    expect(dia2.origen).toBe('VACIO');

    // Fila de ARROZ en Kárdex descontada por asistencia real (80 niños * ~g ponderado en Kg)
    const filaArroz = resultado.kardex.filas[0];
    expect(filaArroz.semanas[0].dias[0].cantidad).toBeGreaterThan(0);
    expect(filaArroz.semanas[0].dias[1].cantidad).toBe(0);
    expect(resultado.kardex.totalAtendido).toBe(80);
  });
});
