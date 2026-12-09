import { Component, OnInit, AfterViewInit, OnDestroy, ViewChild, ElementRef, inject, ChangeDetectorRef, HostListener, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { RouterModule, Router, Route } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { of, forkJoin, interval } from 'rxjs';
import { catchError, timeout, finalize, switchMap, map, filter } from 'rxjs/operators';
import Chart from 'chart.js/auto';

import { AuthService } from '../services/auth.service';
import { SiraeService } from '../features/contratos/services/contratos_pae.service';
import { BancoDatosService } from '../features/banco-datos/services/banco-datos.service';
import { EntregasService, Entrega } from '../features/entregas/services/entregas.service';
import { SweetAlertService } from '../sweet-alert.service';
import { environment } from '../../environments/environment';

// Fuente y color global de las gráficas
Chart.defaults.font.family = "'Roboto', system-ui, -apple-system, sans-serif";
Chart.defaults.color = '#64748b';

// Paleta institucional tipo semáforo (Super Administrador)
const VERDE = '#2B5424';
const VERDE_BORDE = '#1d3f1b';
const AMARILLO = '#F5B81F';
const AMARILLO_BORDE = '#d4a01b';
const ROJO = '#dc2626';
const ROJO_BORDE = '#b91c1c';
const LIMA = '#84cc16';
const LIMA_BORDE = '#65a30d';

// Colores de las gráficas del Administrador Institucional
const VERDE_VIVO = '#16a34a';
const AMARILLO_VIVO = '#F5B81F';
const TRACK_GAUGE = '#e2e8f0';

const TOOLTIP_BLANCO = {
  backgroundColor: '#ffffff',
  titleColor: '#0f172a',
  bodyColor: '#334155',
  borderColor: '#e2e8f0',
  borderWidth: 1,
  padding: 10,
  cornerRadius: 8,
  boxPadding: 4,
  usePointStyle: true
};

interface ContratoDashboard {
  id?: number;
  numero_contrato: string;
  vigencia: string;
  estado: 'VIGENTE' | 'POR_VENCER' | 'FINALIZADO' | string;
  raciones: number;
  valor?: number;
}

interface MetricasSuperAdmin {
  totalContratos: number;
  contratosVigentes: number;
  totalInstituciones: number;
  totalSedes: number;
  totalFacturas: number;
  lotesEnRiesgo: number;
  totalEntregas: number;
}

interface ResumenLotesVencimiento {
  criticos: number; // Menor o igual a 7 días
  alerta: number;   // Entre 8 y 15 días
  proximos: number; // Entre 16 y 30 días
  optimos: number;  // Más de 30 días
}

export interface SedeAdminDashboard {
  id: number;
  nombre: string;
  codigoDane?: string;
  direccion: string;
  beneficiarios: number;
  racionesAsignadas: number;
  racionesServidas: number;
  porcentajeCumplimiento: number;
  jornadas: string;
  estadoComedor: 'OPERATIVO' | 'EN_SERVICIO' | 'ABASTECIDO';
  responsableCocina: string;
  stockEstado: 'OPTIMO' | 'BAJO' | 'CRITICO';
}

export interface InsumoAdminDashboard {
  id: number;
  idInventario?: number;
  idIngrediente?: number;
  idUnidadMedida?: number;
  nombre: string;
  categoria: 'Abarrotes' | 'Lácteos' | 'Cárnicos y Huevos' | 'Frutas y Verduras';
  stockActual: number;
  stockMinimo: number;
  unidad: string;
  estado: 'OPTIMO' | 'BAJO' | 'CRITICO';
  diasVencimientoProximo: number;
  lote: string;
}

export interface MovimientoAdminReciente {
  id: number;
  tipo: 'ENTRADA' | 'SALIDA';
  insumo: string;
  cantidad: number;
  unidad: string;
  fechaHora: string;
  origenDestino: string;
  responsable: string;
}

export interface MetricasAdminInstitucional {
  totalSedes: number;
  sedesOperativas: number;
  totalBeneficiarios: number;
  totalRacionesDia: number;
  racionesServidasDia: number;
  porcentajeCumplimiento: number;
  totalInsumos: number;
  insumosCriticos: number;
  insumosBajos: number;
  insumosOptimos: number;
  lotesPorVencer7Dias: number;
  lotesPorVencer15Dias: number;
  entregasRecibidasMes: number;
}

@Component({
  selector: 'app-inicio',
  standalone: true,
  imports: [CommonModule, RouterModule, FormsModule],
  templateUrl: './inicio.html',
  styleUrls: ['./inicio.css']
})
export class InicioComponent implements OnInit, AfterViewInit, OnDestroy {
  private authService = inject(AuthService);
  private router = inject(Router);
  private siraeService = inject(SiraeService);
  private bancoDatosService = inject(BancoDatosService);
  private entregasService = inject(EntregasService);
  private http = inject(HttpClient);
  private sweetAlert = inject(SweetAlertService);
  private cdRef = inject(ChangeDetectorRef);

  usuario = this.authService.obtenerUsuario();
  nombreUsuario = this.obtenerNombreUsuario();
  rolUsuario = this.usuario?.rol || 'Sin rol asignado';
  esSuperAdministrador = this.authService.esSuperAdministrador(this.usuario?.rol);
  esAdministrador = (this.authService.normalizarRol(this.usuario?.rol) === 'administrador' || this.authService.normalizarRol(this.usuario?.rol) === 'admin') && !this.esSuperAdministrador;

  fechaActual = new Intl.DateTimeFormat('es-CO', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(new Date());

  // Canvases para Chart.js (Super Admin)
  @ViewChild('chartContratosCanvas') chartContratosCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('chartFacturasCanvas') chartFacturasCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('chartLotesCanvas') chartLotesCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('chartSedesCanvas') chartSedesCanvas?: ElementRef<HTMLCanvasElement>;

  // Canvases para Chart.js (Administrador Institucional)
  @ViewChild('chartAdminTopIngredientesCanvas') chartAdminTopIngredientesCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('chartAdminStockCanvas') chartAdminStockCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('chartAdminAsistenciaCanvas') chartAdminAsistenciaCanvas?: ElementRef<HTMLCanvasElement>;

  // Instancias de Chart.js
  private chartContratos: Chart | null = null;
  private chartFacturas: Chart | null = null;
  private chartLotes: Chart | null = null;
  private chartSedes: Chart | null = null;
  private chartAdminTopIngredientes: Chart | null = null;
  private chartAdminStock: Chart | null = null;
  private chartAdminAsistencia: Chart | null = null;
  private timerRender: any = null;
  private timerRenderAdmin: any = null;
  private ultimaSincronizacionAdminMs = 0;
  private cuposAdminEnriquecidos = false;

  // Estado calendario operativo y tendencia (Administrador Institucional)
  rangoAsistenciaAdmin: 7 | 14 = 7;
  calendarioMesActual = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  fechaCalendarioSeleccionada = '';

  // Estado de carga
  cargandoDatos = false;

  // Vigencia fija: año en curso
  filtroPeriodo: string = String(new Date().getFullYear());

  // Selector de rango de días del banner (8 o 20)
  rangoDias: 8 | 20 = 20;

  // Datos base
  contratosBase: ContratoDashboard[] = [];
  entregasBase: Entrega[] = [];
  institucionesBase: any[] = [];
  sedesBase: any[] = [];
  facturasBase: any[] = [];
  datosRealesSuperAdmin = false;

  // =========================================================================
  //  ESTADO DEL DASHBOARD DEL ADMINISTRADOR INSTITUCIONAL
  // =========================================================================
  sedeFiltroSeleccionada: string = 'TODAS';
  categoriaFiltroInventario: string = 'TODAS';
  filtroSoloAlertas: boolean = false;
  busquedaInsumo: string = '';
  refrescandoDatos: boolean = false;

  // Persistencia Local
  private readonly STORAGE_INVENTARIO = 'sirae_admin_inventario';
  private readonly STORAGE_SEDES = 'sirae_admin_sedes';
  private readonly STORAGE_MOVIMIENTOS = 'sirae_admin_movimientos';

  // Modal 1: Ajuste Rápido de Stock
  modalAjusteAbierto: boolean = false;
  itemAjuste: InsumoAdminDashboard | null = null;
  tipoAjuste: 'ENTRADA' | 'SALIDA' | 'DIRECTO' = 'ENTRADA';
  cantidadAjuste: number | null = null;
  motivoAjuste: string = '';

  // Modal 2: Registrar Nuevo Insumo
  modalNuevoInsumoAbierto: boolean = false;
  nuevoInsumoForm = {
    nombre: '',
    categoria: 'Abarrotes' as 'Abarrotes' | 'Lácteos' | 'Cárnicos y Huevos' | 'Frutas y Verduras',
    stockActual: null as number | null,
    stockMinimo: null as number | null,
    unidad: 'Kg',
    lote: '',
    diasVencimiento: 30
  };

  // Modal 3: Registrar Raciones por Sede
  modalRacionesSedeAbierto: boolean = false;
  sedeRacionesSeleccionada: SedeAdminDashboard | null = null;
  racionesServidasInput: number | null = null;
  estadoComedorInput: 'OPERATIVO' | 'EN_SERVICIO' | 'ABASTECIDO' = 'OPERATIVO';

  get institucionNombre(): string {
    return this.usuario?.institucion_nombre?.trim()
      || this.usuario?.institucion?.trim()
      || 'Institución Educativa';
  }

  metricasAdmin: MetricasAdminInstitucional = {
    totalSedes: 0,
    sedesOperativas: 0,
    totalBeneficiarios: 0,
    totalRacionesDia: 0,
    racionesServidasDia: 0,
    porcentajeCumplimiento: 0,
    totalInsumos: 0,
    insumosCriticos: 0,
    insumosBajos: 0,
    insumosOptimos: 0,
    lotesPorVencer7Dias: 0,
    lotesPorVencer15Dias: 0,
    entregasRecibidasMes: 0
  };

  sedesAdmin: SedeAdminDashboard[] = [];
  private sedesAdminOrigen: SedeAdminDashboard[] = [];
  private insumosAdminOrigen: any[] = [];
  private entregasBaseOrigen: any[] = [];
  private salidasAdminOrigen: any[] = [];
  private asistenciasAdminOrigen: any[] = [];
  private usuariosAdminOrigen: any[] = [];
  salidasAdmin: any[] = [];
  asistenciasAdmin: any[] = [];
  usuariosAdmin: any[] = [];
  private destroyRef = inject(DestroyRef);

  insumosAdmin: InsumoAdminDashboard[] = [];

  movimientosAdmin: MovimientoAdminReciente[] = [];

  private ingredientesCatalogo: any[] = [];
  private unidadesCatalogo: any[] = [];

  // Nombres de meses en español
  mesesNombres = [
    'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun',
    'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'
  ];

  mesesCompletos = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];

  mesActual = new Date().getMonth();

  // Facturas mensuales (12 meses)
  facturasPorMes: number[] = new Array(12).fill(0);

  // Lotes por vencer
  resumenLotes: ResumenLotesVencimiento = {
    criticos: 0,
    alerta: 0,
    proximos: 0,
    optimos: 0
  };

  // Métricas calculadas
  metricas: MetricasSuperAdmin = {
    totalContratos: 0,
    contratosVigentes: 0,
    totalInstituciones: 0,
    totalSedes: 0,
    totalFacturas: 0,
    lotesEnRiesgo: 0,
    totalEntregas: 0
  };

  ngOnInit(): void {
    if (this.authService.esSupervisor(this.usuario?.rol)) {
      this.router.navigate(['/dashboard-supervisor']);
      return;
    }

    if (this.esSuperAdministrador) {
      // Iniciar vacío sin datos quemados y sincronizar directo desde el backend
      this.contratosBase = [];
      this.entregasBase = [];
      this.institucionesBase = [];
      this.sedesBase = [];
      this.recalcularMetricas();

      // Exponer referencia global para integración/pruebas
      (window as any).siraeSuperAdmin = this;

      // SINCRONIZACIÓN ASÍNCRONA CON EL SERVIDOR
      this.cargarDatosDashboard();
    } else {
      // CARGA DE DASHBOARD ADMINISTRADOR INSTITUCIONAL
      this.authService.sedeActiva$
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => {
          this.aplicarFiltroSedeActivaAdmin();
        });
      this.cargarDatosAdmin();

      // Auto-sincronización ligera cada 60s solo mientras el dashboard está visible
      interval(60000)
        .pipe(
          takeUntilDestroyed(this.destroyRef),
          filter(() => typeof document === 'undefined' || !document.hidden)
        )
        .subscribe(() => {
          this.cargarDatosAdmin();
        });
    }
  }

  @HostListener('window:focus')
  @HostListener('document:visibilitychange')
  onVentanaActivaAdmin(): void {
    if (this.esSuperAdministrador) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (Date.now() - this.ultimaSincronizacionAdminMs < 15000) return;
    this.cargarDatosAdmin();
  }

  ngAfterViewInit(): void {
    if (this.esSuperAdministrador) {
      this.programarRenderGraficos(15);
    } else {
      this.programarRenderGraficosAdmin(25);
    }
  }

  ngOnDestroy(): void {
    if (this.timerRender) clearTimeout(this.timerRender);
    if (this.timerRenderAdmin) clearTimeout(this.timerRenderAdmin);
    this.destruirGraficos();
    this.destruirGraficosAdmin();
    if ((window as any).siraeSuperAdmin === this) {
      delete (window as any).siraeSuperAdmin;
    }
  }

  // =========================================================================
  //  MÉTODOS Y ACCIONES DEL DASHBOARD DE ADMINISTRADOR INSTITUCIONAL
  // =========================================================================

  private obtenerClaveStorage(base: string): string {
    const instId = this.usuario?.id_institucion;
    if (instId) return `${base}_inst_${instId}`;
    const usrId = this.usuario?.id_usuario;
    if (usrId) return `${base}_usr_${usrId}`;
    return base;
  }

  private calcularEstadoStock(stock: number, minimo: number): 'OPTIMO' | 'BAJO' | 'CRITICO' {
    if (stock <= 0) return 'CRITICO';
    if (minimo > 0 && stock < minimo * 0.5) return 'CRITICO';
    if (minimo > 0 && stock <= minimo) return 'BAJO';
    return 'OPTIMO';
  }

  private normalizarTextoClave(txt: string): string {
    return (txt || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  private calcularDiasHasta(fechaIso?: string | null): number {
    if (!fechaIso) return 999;
    const partes = String(fechaIso).slice(0, 10).split('-');
    const dVenc = partes.length === 3
      ? new Date(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2]))
      : new Date(fechaIso);
    if (isNaN(dVenc.getTime())) return 999;
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    return Math.round((dVenc.getTime() - hoy.getTime()) / (1000 * 60 * 60 * 24));
  }

  private clasificarCategoriaAdmin(nombreCat: string, nombreIng: string): 'Abarrotes' | 'Lácteos' | 'Cárnicos y Huevos' | 'Frutas y Verduras' {
    const txt = `${nombreCat || ''} ${nombreIng || ''}`.toLowerCase();
    if (txt.includes('lact') || txt.includes('láct') || txt.includes('leche') || txt.includes('queso') || txt.includes('yogur') || txt.includes('avena')) {
      return 'Lácteos';
    }
    if (txt.includes('carn') || txt.includes('cárn') || txt.includes('pollo') || txt.includes('res') || txt.includes('cerdo') || txt.includes('pescado') || txt.includes('atun') || txt.includes('atún') || txt.includes('huevo') || txt.includes('prote')) {
      return 'Cárnicos y Huevos';
    }
    if (txt.includes('frut') || txt.includes('verdu') || txt.includes('hortal') || txt.includes('papa') || txt.includes('platano') || txt.includes('plátano') || txt.includes('tomate') || txt.includes('cebolla') || txt.includes('zanahoria')) {
      return 'Frutas y Verduras';
    }
    return 'Abarrotes';
  }

  cargarPersistenciaAdmin(): void {
    try {
      const invGuardado = localStorage.getItem(this.obtenerClaveStorage(this.STORAGE_INVENTARIO));
      if (invGuardado) {
        const parsed = JSON.parse(invGuardado);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this.insumosAdmin = parsed;
        }
      }

      const sedesGuardadas = localStorage.getItem(this.obtenerClaveStorage(this.STORAGE_SEDES));
      if (sedesGuardadas) {
        const parsed = JSON.parse(sedesGuardadas);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this.sedesAdmin = parsed;
        }
      }

      const movGuardados = localStorage.getItem(this.obtenerClaveStorage(this.STORAGE_MOVIMIENTOS));
      if (movGuardados) {
        const parsed = JSON.parse(movGuardados);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this.movimientosAdmin = parsed;
        }
      }
    } catch (e) {
      console.warn('Error cargando persistencia del admin:', e);
    }
  }

  guardarPersistenciaAdmin(): void {
    try {
      localStorage.setItem(this.obtenerClaveStorage(this.STORAGE_INVENTARIO), JSON.stringify(this.insumosAdmin));
      localStorage.setItem(this.obtenerClaveStorage(this.STORAGE_SEDES), JSON.stringify(this.sedesAdmin));
      localStorage.setItem(this.obtenerClaveStorage(this.STORAGE_MOVIMIENTOS), JSON.stringify(this.movimientosAdmin));
      window.dispatchEvent(new CustomEvent('sirae:datos-actualizados', { detail: { origen: 'inicio-admin-persistencia' } }));
    } catch (e) {
      console.warn('Error guardando persistencia del admin:', e);
    }
  }

  private cargandoAdminEnCurso = false;

  cargarDatosAdmin(): void {
    // 1. Cargar datos persistidos por institución mientras responde el servidor
    this.cargarPersistenciaAdmin();
    this.recalcularMetricasAdmin();

    if (this.cargandoAdminEnCurso) {
      return;
    }
    this.cargandoAdminEnCurso = true;
    this.ultimaSincronizacionAdminMs = Date.now();

    // 2. Sincronizar sedes, inventario, entregas, salidas, asistencia, usuarios y catálogos en paralelo
    forkJoin({
      sedes: this.http.get<unknown>(`${environment.apiUrl}/sedes/`).pipe(timeout(45000), catchError(() => of(null))),
      inventario: this.http.get<unknown>(`${environment.apiUrl}/inventario/`).pipe(timeout(45000), catchError(() => of(null))),
      entregas: this.http.get<unknown>(`${environment.apiUrl}/entregas/`).pipe(timeout(45000), catchError(() => of(null))),
      ingredientes: this.http.get<unknown>(`${environment.apiUrl}/ingredientes/`).pipe(timeout(45000), catchError(() => of(null))),
      unidades: this.http.get<unknown>(`${environment.apiUrl}/unidades_medida/`).pipe(timeout(45000), catchError(() => of(null))),
      salidas: this.http.get<unknown>(`${environment.apiUrl}/salidas-inventario/`).pipe(timeout(45000), catchError(() => of(null))),
      asistencias: this.http.get<unknown>(`${environment.apiUrl}/asistencia-diaria/`).pipe(timeout(45000), catchError(() => of(null))),
      usuarios: this.http.get<unknown>(`${environment.apiUrl}/usuarios/`).pipe(timeout(45000), catchError(() => of(null)))
    }).pipe(
      finalize(() => {
        this.cargandoAdminEnCurso = false;
      })
    ).subscribe({
      next: ({ sedes, inventario, entregas, ingredientes, unidades, salidas, asistencias, usuarios }) => {
        if (ingredientes !== null) {
          this.ingredientesCatalogo = this.extraerLista(ingredientes);
        }
        if (unidades !== null) {
          this.unidadesCatalogo = this.extraerLista(unidades);
        }

        const userInstId = Number(this.authService.obtenerUsuario()?.id_institucion || 0) || null;
        const ingMap = new Map<number, { nombre: string; unidad?: string }>();
        for (const ing of this.ingredientesCatalogo) {
          const idIng = Number(ing.id_ingrediente || ing.id || 0);
          if (idIng > 0) {
            ingMap.set(idIng, {
              nombre: ing.nombre_ingrediente || ing.nombre || `Insumo #${idIng}`,
              unidad: ing.unidad_medida_nombre || ing.unidad || ''
            });
          }
        }
        const uniMap = new Map<number, string>();
        for (const u of this.unidadesCatalogo) {
          const idU = Number(u.id_unidad_medida || u.id || 0);
          if (idU > 0) {
            uniMap.set(idU, u.nombre_unidad || u.abreviatura || u.nombre || 'Kg');
          }
        }

        const listaUsuarios = this.extraerLista(usuarios);
        if (usuarios !== null && Array.isArray(listaUsuarios)) {
          this.usuariosAdminOrigen = listaUsuarios
            .filter((u: any) => u.is_active !== false)
            .filter((u: any) => {
              const uInst = typeof u.id_institucion === 'object'
                ? (u.id_institucion?.id_institucion || u.id_institucion?.id || null)
                : u.id_institucion;
              return !userInstId || !uInst || Number(uInst) === userInstId;
            })
            .map((u: any) => {
              const rolNombre =
                u.rol_detalle?.nombre_rol ||
                u.rol_detalle?.nombre ||
                u.rol_nombre ||
                (typeof u.rol === 'object' && u.rol !== null ? (u.rol.nombre_rol || u.rol.nombre || '') : '') ||
                (typeof u.rol === 'string' ? u.rol : '');
              const rolNorm = this.authService.normalizarRol(rolNombre);
              const uSede = typeof u.id_sede === 'object' && u.id_sede !== null
                ? (u.id_sede.id_sede || u.id_sede.id || null)
                : u.id_sede;
              const nombreCompleto = `${u.nombre || u.first_name || ''} ${u.apellido || u.last_name || ''}`.trim() || u.username || u.email || 'Usuario PAE';
              return {
                id: Number(u.id_usuario || u.id || 0),
                nombre: nombreCompleto,
                rolRaw: String(rolNombre || ''),
                rolNorm,
                idSede: uSede != null ? Number(uSede) : null,
                sedeNombre: u.sede_nombre || u.nombre_sede || u.id_sede?.nombre_sede || '',
                email: u.email || '',
                telefono: u.telefono || ''
              };
            });
          this.usuariosAdmin = [...this.usuariosAdminOrigen];
        } else if (usuarios !== null) {
          this.usuariosAdminOrigen = [];
          this.usuariosAdmin = [];
        }

        const usuarioSedeMap = new Map<number, number>();
        const jefaPorSede = new Map<number, string>();
        for (const u of this.usuariosAdminOrigen) {
          if (u.id > 0 && u.idSede != null) {
            usuarioSedeMap.set(u.id, u.idSede);
          }
          if (u.idSede != null && (u.rolNorm === 'jefamanipuladoras' || u.rolRaw.toLowerCase().includes('jefa'))) {
            if (!jefaPorSede.has(u.idSede)) {
              jefaPorSede.set(u.idSede, u.nombre);
            }
          }
        }

        const vencimientoPorIngrediente = new Map<string, { dias: number; lote: string }>();
        const listaEnt = this.extraerLista(entregas);
        if (Array.isArray(listaEnt)) {
          const filtradasInst = userInstId
            ? listaEnt.filter((e: any) => !e.id_institucion || Number(e.id_institucion) === userInstId)
            : listaEnt;

          this.entregasBaseOrigen = filtradasInst.map((e: any, idx: number) => ({
            id: Number(e.id_entrega || e.id || idx + 1),
            idSede: e.id_sede != null ? Number(e.id_sede) : null,
            numeroFactura: e.numero_factura || e.numeroFactura || e.codigo_remision || `ENT-${e.id_entrega || e.id || idx + 1}`,
            loteRegistro: e.lote || e.loteRegistro || '',
            ingrediente: e.ingrediente_nombre || e.nombre_ingrediente || e.ingrediente || 'Insumo PAE',
            tipoMercado: e.tipo_mercado || e.tipoMercado || 'No Perecedero',
            frecuencia: e.frecuencia || 'Semanal',
            cantidad: Number(e.cantidad ?? 0),
            unidad: e.unidad_medida_nombre || e.unidad || 'kg',
            fechaRecepcion: e.fecha_recepcion || e.fecha_entrega || e.fechaRecepcion || '',
            fechaVencimiento: e.fecha_vencimiento || e.fechaVencimiento || '',
            estado: (e.estado || 'PENDIENTE') as any,
            institucionNombre: e.institucion_nombre || e.institucionNombre || '',
            sedeNombre: e.sede_nombre || e.nombre_sede || e.sedeNombre || ''
          }));
          this.entregasBase = [...this.entregasBaseOrigen];

          for (const ent of this.entregasBase) {
            const clave = this.normalizarTextoClave(ent.ingrediente);
            const dias = this.calcularDiasHasta(ent.fechaVencimiento);
            const actual = vencimientoPorIngrediente.get(clave);
            if (clave && (!actual || dias < actual.dias)) {
              vencimientoPorIngrediente.set(clave, { dias, lote: ent.loteRegistro || '' });
            }
          }

          const recibidas = this.entregasBase.filter((e: any) =>
            String(e.estado || '').toUpperCase() === 'RECIBIDA' || String(e.estado || '').toUpperCase() === 'CON_NOVEDAD'
          );
          this.metricasAdmin.entregasRecibidasMes = recibidas.length;
        }

        const listaSedes = this.extraerLista(sedes);
        if (Array.isArray(listaSedes) && listaSedes.length > 0) {
          const previasPorId = new Map(this.sedesAdmin.map(s => [Number(s.id), s]));
          const sedesApi: SedeAdminDashboard[] = listaSedes.map((item: any, idx: number) => {
            const idSede = Number(item.id_sede || item.id || idx + 1);
            const previa = previasPorId.get(idSede);
            const cuposReales = Number(item.cupos_totales ?? item.cupos ?? previa?.racionesAsignadas ?? 0);
            const racionesAsignadas = cuposReales > 0 ? cuposReales : (previa?.racionesAsignadas || 0);
            const racionesServidas = previa && previa.racionesAsignadas === racionesAsignadas
              ? previa.racionesServidas
              : racionesAsignadas;
            const cumplimiento = racionesAsignadas > 0
              ? Number(((racionesServidas / racionesAsignadas) * 100).toFixed(1))
              : 100;

            return {
              id: idSede,
              nombre: item.nombre_sede || item.nombre || `Sede ${idx + 1}`,
              codigoDane: item.codigo_dane || previa?.codigoDane || '',
              direccion: item.direccion || 'Dirección registrada en institución',
              beneficiarios: racionesAsignadas,
              racionesAsignadas,
              racionesServidas,
              porcentajeCumplimiento: cumplimiento,
              jornadas: item.jornadas_nombres || previa?.jornadas || 'Jornada PAE',
              estadoComedor: previa?.estadoComedor || 'OPERATIVO',
              responsableCocina: jefaPorSede.get(idSede) || item.jefa_nombre || previa?.responsableCocina || 'Sin jefa asignada',
              stockEstado: previa?.stockEstado || 'OPTIMO'
            };
          });
          this.sedesAdminOrigen = sedesApi;
          this.sedesAdmin = sedesApi;
        } else if (sedes !== null) {
          this.sedesAdminOrigen = [];
          this.sedesAdmin = [];
        }

        const listaSalidas = this.extraerLista(salidas);
        if (salidas !== null && Array.isArray(listaSalidas)) {
          this.salidasAdminOrigen = listaSalidas
            .filter((s: any) => !userInstId || !s.id_institucion || Number(s.id_institucion) === userInstId)
            .map((s: any) => {
              const idIng = Number(s.id_ingrediente || 0);
              const obs = String(s.observaciones || '');
              const matchSede = obs.match(/id_sede=(\d+)/i) || obs.match(/\[SEDE:(\d+)\]/i);
              const idUsuSal = Number(s.id_usuario || 0);
              const idSedeSal = s.id_sede != null
                ? Number(s.id_sede)
                : (s.sede_id != null
                    ? Number(s.sede_id)
                    : (matchSede
                        ? Number(matchSede[1])
                        : (idUsuSal > 0 ? (usuarioSedeMap.get(idUsuSal) ?? null) : null)));
              const idUni = Number(s.id_unidad_medida || 0);
              const ingInfo = ingMap.get(idIng);
              const nombreIng = s.ingrediente_nombre || s.nombre_ingrediente || ingInfo?.nombre || `Insumo #${idIng}`;
              const unidad = s.unidad_medida_nombre || s.unidad || uniMap.get(idUni) || ingInfo?.unidad || 'g';
              return {
                id: Number(s.id_salida || s.id || 0),
                idIngrediente: idIng,
                nombre: nombreIng,
                cantidad: Number(s.cantidad ?? 0),
                unidad,
                fecha: String(s.fecha || '').slice(0, 10),
                idSede: idSedeSal
              };
            });
          this.salidasAdmin = [...this.salidasAdminOrigen];
        } else if (salidas !== null) {
          this.salidasAdminOrigen = [];
          this.salidasAdmin = [];
        }

        const listaAsistencias = this.extraerLista(asistencias);
        if (asistencias !== null && Array.isArray(listaAsistencias)) {
          this.asistenciasAdminOrigen = listaAsistencias
            .filter((a: any) => !userInstId || !a.id_institucion || Number(a.id_institucion) === userInstId)
            .map((a: any) => {
              const idManip = Number(a.id_usuario_manipuladora || a.id_usuario || 0);
              const idSedeAsist = a.id_sede != null
                ? Number(a.id_sede)
                : (idManip > 0 ? (usuarioSedeMap.get(idManip) ?? null) : null);
              return {
                id: Number(a.id_asistencia || a.id || 0),
                fecha: String(a.fecha || '').slice(0, 10),
                ninosPresentes: Number(a.ninos_presentes ?? 0),
                idGrado: Number(a.id_grado || 0),
                idSede: idSedeAsist
              };
            });
          this.asistenciasAdmin = [...this.asistenciasAdminOrigen];
        } else if (asistencias !== null) {
          this.asistenciasAdminOrigen = [];
          this.asistenciasAdmin = [];
        }

        const listaInv = this.extraerLista(inventario);
        if (Array.isArray(listaInv) && listaInv.length > 0) {
          this.insumosAdmin = listaInv.map((inv: any, idx: number) => {
            const idIng = Number(inv.id_ingrediente);
            const stock = Number(inv.cantidad_actual ?? 0);
            const minimo = Number(inv.stock_minimo ?? 0);
            const estado = this.calcularEstadoStock(stock, minimo);

            const nombreIng = inv.ingrediente_nombre || inv.nombre_ingrediente || `Insumo #${idIng}`;
            const nombreCat = inv.categoria_nombre || '';
            const unidadTxt = inv.unidad_medida_nombre || 'Kg';
            const matchEnt = vencimientoPorIngrediente.get(this.normalizarTextoClave(nombreIng));
            const diasVenc = inv.fecha_vencimiento
              ? this.calcularDiasHasta(inv.fecha_vencimiento)
              : (matchEnt?.dias ?? 999);

            return {
              id: Number(inv.id_inventario || idx + 1),
              idSede: inv.id_sede != null ? Number(inv.id_sede) : null,
              idInventario: Number(inv.id_inventario) || undefined,
              idIngrediente: idIng || undefined,
              idUnidadMedida: Number(inv.id_unidad_medida) || 1,
              nombre: nombreIng,
              categoria: this.clasificarCategoriaAdmin(nombreCat, nombreIng),
              stockActual: stock,
              stockMinimo: minimo,
              unidad: unidadTxt,
              estado,
              diasVencimientoProximo: diasVenc,
              lote: inv.lote || matchEnt?.lote || `INV-${inv.id_inventario || idx + 1}`
            };
          });
          this.insumosAdminOrigen = this.insumosAdmin;
        } else if (inventario !== null) {
          this.insumosAdminOrigen = [];
          this.insumosAdmin = [];
        }

        this.aplicarFiltroSedeActivaAdmin();
        if (!this.cuposAdminEnriquecidos) {
          this.cuposAdminEnriquecidos = true;
          this.enriquecerCuposRealesAdmin(userInstId);
        }
      },
      error: () => {}
    });
  }

  private enriquecerCuposRealesAdmin(userInstId: number | null): void {
    const sedesIds = this.sedesAdminOrigen.map(s => Number(s.id)).filter(id => id > 0).slice(0, 15);
    if (sedesIds.length === 0) return;

    forkJoin({
      distribuciones: this.http.get<unknown>(`${environment.apiUrl}/contratos/`).pipe(
        timeout(30000),
        catchError(() => of([])),
        switchMap((contratos) => {
          const listaContratos = this.extraerLista(contratos)
            .filter((c: any) => !userInstId || !c.id_institucion || Number(c.id_institucion) === userInstId)
            .sort((a: any, b: any) => {
              const actA = String(a.estado || '').toLowerCase() === 'activo' ? 1 : 0;
              const actB = String(b.estado || '').toLowerCase() === 'activo' ? 1 : 0;
              if (actA !== actB) return actB - actA;
              return Number(b.id_contrato || b.id || 0) - Number(a.id_contrato || a.id || 0);
            });
          if (listaContratos.length === 0) return of([]);
          return forkJoin(
            listaContratos.slice(0, 10).map((c: any) =>
              this.http.get<any>(`${environment.apiUrl}/contratos/${Number(c.id_contrato || c.id)}/distribucion/`).pipe(
                timeout(30000),
                catchError(() => of(null))
              )
            )
          );
        })
      ),
      sedesConfig: forkJoin(
        sedesIds.map(idS =>
          this.http.get<any>(`${environment.apiUrl}/sedes/${idS}/configuracion/`).pipe(
            timeout(30000),
            map((cfg) => ({ idSede: idS, cupos: Number(cfg?.cupos_totales || 0) })),
            catchError(() => of({ idSede: idS, cupos: 0 }))
          )
        )
      )
    }).subscribe(({ distribuciones, sedesConfig }) => {
      const cuposPorSede = new Map<number, number>();
      if (Array.isArray(distribuciones)) {
        for (const dist of distribuciones) {
          if (!dist || !Array.isArray(dist.sedes)) continue;
          for (const sd of dist.sedes) {
            const idS = Number(sd.id_sede || sd.id || 0);
            const cup = Number(sd.cupos_asignados ?? sd.cuposAsignados ?? sd.cupos ?? 0);
            if (idS > 0 && cup > 0 && !cuposPorSede.has(idS)) {
              cuposPorSede.set(idS, cup);
            }
          }
        }
      }
      if (Array.isArray(sedesConfig)) {
        for (const cfg of sedesConfig) {
          if (cfg && cfg.idSede > 0 && cfg.cupos > 0 && !cuposPorSede.has(Number(cfg.idSede))) {
            cuposPorSede.set(Number(cfg.idSede), Number(cfg.cupos));
          }
        }
      }
      if (cuposPorSede.size > 0) {
        this.sedesAdminOrigen = this.sedesAdminOrigen.map(s => {
          const cupReal = cuposPorSede.get(Number(s.id));
          if (cupReal && cupReal > 0) {
            return { ...s, beneficiarios: cupReal, racionesAsignadas: cupReal };
          }
          return s;
        });
        this.aplicarFiltroSedeActivaAdmin();
      }
    });
  }

  // --- MODAL 1: AJUSTE DE STOCK ---
  abrirModalAjuste(item: InsumoAdminDashboard): void {
    this.itemAjuste = { ...item };
    this.tipoAjuste = 'ENTRADA';
    this.cantidadAjuste = null;
    this.motivoAjuste = '';
    this.modalAjusteAbierto = true;
    this.cdRef.markForCheck();
  }

  cerrarModalAjuste(): void {
    this.modalAjusteAbierto = false;
    this.itemAjuste = null;
    this.cantidadAjuste = null;
    this.motivoAjuste = '';
    this.cdRef.markForCheck();
  }

  guardarAjuste(): void {
    if (!this.itemAjuste || this.cantidadAjuste === null || this.cantidadAjuste < 0) {
      this.sweetAlert.warning('Cantidad inválida', 'Por favor ingresa una cantidad válida para el ajuste.');
      return;
    }

    const idx = this.insumosAdmin.findIndex(i => i.id === this.itemAjuste!.id);
    if (idx === -1) return;

    const actual = this.insumosAdmin[idx].stockActual;
    let nuevoStock = actual;
    const cant = Number(this.cantidadAjuste);

    if (this.tipoAjuste === 'ENTRADA') {
      nuevoStock = actual + cant;
    } else if (this.tipoAjuste === 'SALIDA') {
      if (cant > actual) {
        this.sweetAlert.warning('Stock Insuficiente', `No puedes retirar ${cant} ${this.itemAjuste.unidad} porque solo hay ${actual} en bodega.`);
        return;
      }
      nuevoStock = Math.max(0, actual - cant);
    } else {
      nuevoStock = cant;
    }

    this.insumosAdmin[idx].stockActual = nuevoStock;

    // Actualizar estado según stock mínimo
    this.insumosAdmin[idx].estado = this.calcularEstadoStock(nuevoStock, this.insumosAdmin[idx].stockMinimo);

    // Registrar en movimientos
    const horaActual = new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date());
    const tipoMov = this.tipoAjuste === 'SALIDA' ? 'SALIDA' : 'ENTRADA';
    const motivoTexto = this.motivoAjuste?.trim() || (this.tipoAjuste === 'SALIDA' ? 'Despacho a cocina escolar' : 'Ajuste / Entrada en bodega');

    this.movimientosAdmin.unshift({
      id: Date.now(),
      tipo: tipoMov,
      insumo: this.insumosAdmin[idx].nombre,
      cantidad: cant,
      unidad: this.insumosAdmin[idx].unidad,
      fechaHora: `Hoy · ${horaActual}`,
      origenDestino: motivoTexto,
      responsable: this.nombreUsuario || 'Administrador'
    });

    if (this.movimientosAdmin.length > 8) {
      this.movimientosAdmin.pop();
    }

    const insumoRef = this.insumosAdmin[idx];
    if (insumoRef.idInventario && insumoRef.idIngrediente) {
      const payloadInv: any = {
        id_ingrediente: insumoRef.idIngrediente,
        cantidad_actual: nuevoStock,
        stock_minimo: insumoRef.stockMinimo ?? 0,
        id_unidad_medida: insumoRef.idUnidadMedida || 1,
      };
      if (this.usuario?.id_institucion) {
        payloadInv.id_institucion = this.usuario.id_institucion;
      }
      this.http.put(`${environment.apiUrl}/inventario/${insumoRef.idInventario}/`, payloadInv)
        .pipe(catchError(() => of(null)))
        .subscribe();
    }

    this.guardarPersistenciaAdmin();
    this.recalcularMetricasAdmin();
    this.actualizarGraficosAdmin();
    this.cerrarModalAjuste();
    this.sweetAlert.success('Stock Actualizado', `${this.insumosAdmin[idx].nombre} ahora tiene ${nuevoStock} ${this.insumosAdmin[idx].unidad} en bodega.`);
    (this.cdRef as any).detectChanges?.();
  }

  // --- MODAL 2: NUEVO INSUMO ---
  abrirModalNuevoInsumo(): void {
    const anio = new Date().getFullYear();
    const rand = Math.floor(100 + Math.random() * 900);
    this.nuevoInsumoForm = {
      nombre: '',
      categoria: 'Abarrotes',
      stockActual: null,
      stockMinimo: null,
      unidad: 'Kg',
      lote: `LOT-${anio}-INS-${rand}`,
      diasVencimiento: 45
    };
    this.modalNuevoInsumoAbierto = true;
    this.cdRef.markForCheck();
  }

  cerrarModalNuevoInsumo(): void {
    this.modalNuevoInsumoAbierto = false;
    this.cdRef.markForCheck();
  }

  guardarNuevoInsumo(): void {
    if (!this.nuevoInsumoForm.nombre?.trim()) {
      this.sweetAlert.warning('Nombre Requerido', 'Por favor ingresa el nombre del insumo o alimento.');
      return;
    }
    if (this.nuevoInsumoForm.stockActual === null || this.nuevoInsumoForm.stockActual < 0) {
      this.sweetAlert.warning('Stock Inválido', 'Ingresa la cantidad física actual en bodega.');
      return;
    }
    if (this.nuevoInsumoForm.stockMinimo === null || this.nuevoInsumoForm.stockMinimo <= 0) {
      this.sweetAlert.warning('Stock Mínimo Requerido', 'Ingresa un stock mínimo de seguridad válido.');
      return;
    }

    const stock = Number(this.nuevoInsumoForm.stockActual);
    const min = Number(this.nuevoInsumoForm.stockMinimo);
    const estado = this.calcularEstadoStock(stock, min);
    const nombreIng = this.nuevoInsumoForm.nombre.trim();
    const nombreNorm = this.normalizarTextoClave(nombreIng);
    const unidadNorm = this.normalizarTextoClave(this.nuevoInsumoForm.unidad);

    const ingMatch = this.ingredientesCatalogo.find((i: any) =>
      this.normalizarTextoClave(i.nombre_ingrediente || i.nombre || '') === nombreNorm
    );
    const unitMatch = this.unidadesCatalogo.find((u: any) =>
      this.normalizarTextoClave(u.nombre_unidad || u.nombre || u.abreviatura || '') === unidadNorm
    );
    const idIngrediente = Number(ingMatch?.id_ingrediente || ingMatch?.id) || undefined;
    const idUnidadMedida = Number(unitMatch?.id_unidad_medida || unitMatch?.id) || 1;

    const nuevo: InsumoAdminDashboard = {
      id: Date.now(),
      idIngrediente,
      idUnidadMedida,
      nombre: nombreIng,
      categoria: this.nuevoInsumoForm.categoria,
      stockActual: stock,
      stockMinimo: min,
      unidad: this.nuevoInsumoForm.unidad,
      estado,
      diasVencimientoProximo: Number(this.nuevoInsumoForm.diasVencimiento) || 30,
      lote: this.nuevoInsumoForm.lote || `LOT-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`
    };

    this.insumosAdmin.unshift(nuevo);

    const horaActual = new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date());
    this.movimientosAdmin.unshift({
      id: Date.now(),
      tipo: 'ENTRADA',
      insumo: nuevo.nombre,
      cantidad: stock,
      unidad: nuevo.unidad,
      fechaHora: `Hoy · ${horaActual}`,
      origenDestino: 'Registro de nuevo insumo en bodega',
      responsable: this.nombreUsuario || 'Administrador'
    });

    if (idIngrediente) {
      const payloadInv: any = {
        id_ingrediente: idIngrediente,
        cantidad_actual: stock,
        stock_minimo: min,
        id_unidad_medida: idUnidadMedida,
      };
      if (this.usuario?.id_institucion) {
        payloadInv.id_institucion = this.usuario.id_institucion;
      }
      this.http.post<any>(`${environment.apiUrl}/inventario/`, payloadInv)
        .pipe(catchError(() => of(null)))
        .subscribe((creado) => {
          const idInv = Number(creado?.id_inventario ?? creado?.id);
          if (idInv > 0) {
            nuevo.idInventario = idInv;
            this.guardarPersistenciaAdmin();
          }
        });
    }

    this.guardarPersistenciaAdmin();
    this.recalcularMetricasAdmin();
    this.actualizarGraficosAdmin();
    this.cerrarModalNuevoInsumo();
    this.sweetAlert.success('Insumo Registrado', `${nuevo.nombre} ha sido agregado al inventario institucional.`);
  }

  // --- MODAL 3: REGISTRO DE RACIONES POR SEDE ---
  abrirModalRacionesSede(sede: SedeAdminDashboard): void {
    this.sedeRacionesSeleccionada = { ...sede };
    this.racionesServidasInput = sede.racionesServidas;
    this.estadoComedorInput = sede.estadoComedor;
    this.modalRacionesSedeAbierto = true;
    this.cdRef.markForCheck();
  }

  cerrarModalRacionesSede(): void {
    this.modalRacionesSedeAbierto = false;
    this.sedeRacionesSeleccionada = null;
    this.racionesServidasInput = null;
    this.cdRef.markForCheck();
  }

  guardarRacionesSede(): void {
    if (!this.sedeRacionesSeleccionada || this.racionesServidasInput === null || this.racionesServidasInput < 0) {
      this.sweetAlert.warning('Dato Inválido', 'Ingresa una cantidad de raciones servidas válida.');
      return;
    }

    const idx = this.sedesAdmin.findIndex(s => s.id === this.sedeRacionesSeleccionada!.id);
    if (idx === -1) return;

    const servidas = Number(this.racionesServidasInput);
    const asignadas = this.sedesAdmin[idx].racionesAsignadas;
    this.sedesAdmin[idx].racionesServidas = servidas;
    this.sedesAdmin[idx].estadoComedor = this.estadoComedorInput;
    this.sedesAdmin[idx].porcentajeCumplimiento = asignadas > 0 ? Number(((servidas / asignadas) * 100).toFixed(1)) : 100;

    this.guardarPersistenciaAdmin();
    this.recalcularMetricasAdmin();
    this.actualizarGraficosAdmin();
    this.cerrarModalRacionesSede();
    this.sweetAlert.success('Raciones Actualizadas', `Se registró la entrega de ${servidas} raciones en ${this.sedesAdmin[idx].nombre}.`);
  }

  // --- ACCIONES GENERALES ---
  refrescarDatosAdmin(): void {
    this.refrescandoDatos = true;
    setTimeout(() => {
      this.cargarDatosAdmin();
      this.refrescandoDatos = false;
      this.sweetAlert.success('Datos Actualizados', 'Información de sedes e inventario sincronizada.');
      this.cdRef.markForCheck();
    }, 450);
  }

  restablecerDatosAdmin(): void {
    this.sweetAlert.confirm('¿Restablecer datos?', 'Volverás a sincronizar los datos institucionales desde el servidor.', 'Sí, restablecer').then((res: any) => {
      if (res && res.isConfirmed) {
        localStorage.removeItem(this.obtenerClaveStorage(this.STORAGE_INVENTARIO));
        localStorage.removeItem(this.obtenerClaveStorage(this.STORAGE_SEDES));
        localStorage.removeItem(this.obtenerClaveStorage(this.STORAGE_MOVIMIENTOS));
        this.movimientosAdmin = [];
        this.cargarDatosAdmin();
        this.sweetAlert.success('Datos Sincronizados', 'La información institucional fue recargada desde el servidor.');
        this.cdRef.markForCheck();
      }
    });
  }

  limpiarFiltros(): void {
    this.sedeFiltroSeleccionada = 'TODAS';
    this.categoriaFiltroInventario = 'TODAS';
    this.filtroSoloAlertas = false;
    this.busquedaInsumo = '';
    this.actualizarGraficosAdmin();
    this.cdRef.markForCheck();
  }

  programarRenderGraficosAdmin(delay = 20): void {
    if (this.timerRenderAdmin) clearTimeout(this.timerRenderAdmin);
    this.timerRenderAdmin = setTimeout(() => {
      this.inicializarGraficosAdmin();
    }, delay);
  }

  private inicializarGraficosAdmin(intentos = 0): void {
    const c1 = this.chartAdminTopIngredientesCanvas?.nativeElement;
    const c2 = this.chartAdminStockCanvas?.nativeElement;
    const c3 = this.chartAdminAsistenciaCanvas?.nativeElement;

    if (!c1 || !c2 || !c3 || c1.clientWidth === 0 || c2.clientWidth === 0 || c3.clientWidth === 0) {
      if (intentos < 20) {
        if (this.timerRenderAdmin) clearTimeout(this.timerRenderAdmin);
        this.timerRenderAdmin = setTimeout(() => this.inicializarGraficosAdmin(intentos + 1), 80);
      }
      return;
    }

    this.crearGraficoAdminTopIngredientes();
    this.crearGraficoAdminStock();
    this.crearGraficoAdminAsistencia();
  }

  // Gráfica 1: Top 5 Ingredientes Más Consumidos (Barras horizontales)
  private crearGraficoAdminTopIngredientes(): void {
    try {
      const canvas = this.chartAdminTopIngredientesCanvas?.nativeElement;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (this.chartAdminTopIngredientes) {
        this.chartAdminTopIngredientes.destroy();
        this.chartAdminTopIngredientes = null;
      }

      const top = this.topIngredientesConsumidos;
      const sinDatos = top.length === 0;

      this.chartAdminTopIngredientes = new Chart(ctx, {
        type: 'bar',
        data: {
          labels: sinDatos ? ['Sin salidas registradas'] : top.map(t => t.nombre),
          datasets: [{
            label: 'Consumo',
            data: sinDatos ? [0] : top.map(t => t.cantidad),
            backgroundColor: sinDatos
              ? [TRACK_GAUGE]
              : top.map((_, idx) => idx % 2 === 0 ? VERDE : AMARILLO),
            borderRadius: 8,
            maxBarThickness: 28
          }]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 200 },
          plugins: {
            legend: { display: false },
            tooltip: {
              ...TOOLTIP_BLANCO,
              enabled: !sinDatos,
              callbacks: {
                label: (c) => {
                  const item = top[c.dataIndex];
                  return ` ${item ? item.cantidad : c.parsed.x} ${item?.unidad || ''}`.trim();
                }
              }
            }
          },
          scales: {
            x: {
              beginAtZero: true,
              suggestedMax: sinDatos ? 10 : undefined,
              grid: { color: '#f1f5f9' },
              ticks: { font: { size: 11 } }
            },
            y: {
              grid: { display: false },
              ticks: { font: { size: 11, weight: 'bold' as const }, color: '#334155' }
            }
          }
        }
      });
    } catch (err) {
      console.error('[AdminChart TopIngredientes]', err);
    }
  }

  // Gráfica 2: Estado del Inventario en Sede (Dona: Óptimo / Stock Bajo / Agotado)
  private crearGraficoAdminStock(): void {
    try {
      const canvas = this.chartAdminStockCanvas?.nativeElement;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (this.chartAdminStock) {
        this.chartAdminStock.destroy();
        this.chartAdminStock = null;
      }

      const c = this.conteoInventarioAdmin;
      const sinDatos = c.total === 0;

      this.chartAdminStock = new Chart(ctx, {
        type: 'doughnut',
        data: {
          labels: sinDatos ? ['Sin inventario'] : ['Óptimo', 'Stock bajo', 'Agotado'],
          datasets: [{
            data: sinDatos ? [1] : [c.optimo, c.bajo, c.agotado],
            backgroundColor: sinDatos ? [TRACK_GAUGE] : [VERDE, AMARILLO, ROJO],
            borderWidth: 0,
            borderRadius: 6,
            spacing: sinDatos ? 0 : 3
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '72%',
          animation: { duration: 200 },
          plugins: {
            legend: { display: false },
            tooltip: {
              ...TOOLTIP_BLANCO,
              enabled: !sinDatos,
              callbacks: {
                label: (ctxTip) => ` ${ctxTip.label}: ${ctxTip.parsed} insumos`
              }
            }
          }
        }
      });
    } catch (err) {
      console.error('[AdminChart Stock]', err);
    }
  }

  cambiarRangoAsistenciaAdmin(dias: 7 | 14): void {
    if (this.rangoAsistenciaAdmin === dias) return;
    this.rangoAsistenciaAdmin = dias;
    this.crearGraficoAdminAsistencia();
    this.cdRef.markForCheck();
  }

  // Gráfica 3: Tendencia de Asistencia Diaria (Curva suave)
  private crearGraficoAdminAsistencia(): void {
    try {
      const canvas = this.chartAdminAsistenciaCanvas?.nativeElement;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (this.chartAdminAsistencia) {
        this.chartAdminAsistencia.destroy();
        this.chartAdminAsistencia = null;
      }

      const totalDias = this.rangoAsistenciaAdmin;
      const labels: string[] = [];
      const datosAsistencia: number[] = [];
      const cuposRef = this.cuposAutorizadosAdmin;
      const datosCupos: number[] = [];

      const hoy = new Date();
      const mesesCortos = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

      for (let i = totalDias - 1; i >= 0; i--) {
        const d = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - i);
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        labels.push(`${d.getDate()} ${mesesCortos[d.getMonth()]}`);
        const sumaDia = this.asistenciasAdmin
          .filter(a => a.fecha === iso)
          .reduce((sum, a) => sum + (a.ninosPresentes || 0), 0);
        datosAsistencia.push(sumaDia);
        datosCupos.push(cuposRef);
      }

      const gradienteVerde = ctx.createLinearGradient(0, 0, 0, 210);
      gradienteVerde.addColorStop(0, 'rgba(43, 84, 36, 0.22)');
      gradienteVerde.addColorStop(1, 'rgba(43, 84, 36, 0.01)');

      this.chartAdminAsistencia = new Chart(ctx, {
        type: 'line',
        data: {
          labels,
          datasets: [
            {
              label: 'Asistencia diaria',
              data: datosAsistencia,
              borderColor: VERDE,
              backgroundColor: gradienteVerde,
              borderWidth: 2.5,
              tension: 0.4,
              fill: true,
              pointRadius: 3.5,
              pointHoverRadius: 5,
              pointBackgroundColor: '#ffffff',
              pointBorderColor: VERDE,
              pointBorderWidth: 2
            },
            {
              label: 'Cupos autorizados',
              data: datosCupos,
              borderColor: AMARILLO,
              borderWidth: 2,
              borderDash: [5, 5],
              tension: 0,
              fill: false,
              pointRadius: 0
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 200 },
          plugins: {
            legend: {
              position: 'bottom',
              labels: { usePointStyle: true, boxWidth: 8, padding: 12, font: { size: 11, weight: 'bold' as const } }
            },
            tooltip: {
              ...TOOLTIP_BLANCO,
              callbacks: {
                label: (c) => ` ${c.dataset.label}: ${c.parsed.y} estudiantes`
              }
            }
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 11 }, color: '#64748b' } },
            y: { beginAtZero: true, suggestedMax: cuposRef > 0 ? cuposRef + 20 : 10, grid: { color: '#f1f5f9' }, ticks: { precision: 0, font: { size: 11 }, color: '#64748b' } }
          }
        }
      });
    } catch (err) {
      console.error('[AdminChart Asistencia]', err);
    }
  }

  private actualizarGraficosAdmin(): void {
    if (!this.chartAdminTopIngredientes ||
        !this.chartAdminStock ||
        !this.chartAdminAsistencia) {
      this.programarRenderGraficosAdmin(30);
      return;
    }
    this.crearGraficoAdminTopIngredientes();
    this.crearGraficoAdminStock();
    this.crearGraficoAdminAsistencia();
  }

  private destruirGraficosAdmin(): void {
    if (this.chartAdminTopIngredientes) {
      this.chartAdminTopIngredientes.destroy();
      this.chartAdminTopIngredientes = null;
    }
    if (this.chartAdminStock) {
      this.chartAdminStock.destroy();
      this.chartAdminStock = null;
    }
    if (this.chartAdminAsistencia) {
      this.chartAdminAsistencia.destroy();
      this.chartAdminAsistencia = null;
    }
  }

  private aplicarFiltroSedeActivaAdmin(): void {
    const sedeActiva = this.authService.obtenerSedeActiva();
    const idSede = sedeActiva && Number(sedeActiva.id_sede) > 0 ? Number(sedeActiva.id_sede) : null;
    const nomSede = (sedeActiva?.nombre_sede || '').trim().toLowerCase();

    if (this.sedesAdminOrigen.length > 0) {
      this.sedesAdmin = idSede
        ? this.sedesAdminOrigen.filter(s => Number(s.id) === idSede)
        : [...this.sedesAdminOrigen];
    }
    if (this.insumosAdminOrigen.length > 0) {
      this.insumosAdmin = idSede
        ? this.insumosAdminOrigen.filter(i => i.idSede == null || Number(i.idSede) === idSede)
        : [...this.insumosAdminOrigen];
    }
    if (this.entregasBaseOrigen.length > 0) {
      this.entregasBase = idSede
        ? this.entregasBaseOrigen.filter(e =>
            (e.idSede != null && Number(e.idSede) === idSede) ||
            (nomSede && String(e.sedeNombre || '').trim().toLowerCase() === nomSede)
          )
        : [...this.entregasBaseOrigen];
    }
    const esUnicaSede = this.sedesAdminOrigen.length <= 1;
    this.salidasAdmin = idSede
      ? this.salidasAdminOrigen.filter(s =>
          (s.idSede != null && Number(s.idSede) === idSede) ||
          (s.idSede == null && esUnicaSede)
        )
      : [...this.salidasAdminOrigen];
    this.asistenciasAdmin = idSede
      ? this.asistenciasAdminOrigen.filter(a =>
          (a.idSede != null && Number(a.idSede) === idSede) ||
          (a.idSede == null && esUnicaSede)
        )
      : [...this.asistenciasAdminOrigen];
    this.usuariosAdmin = idSede
      ? this.usuariosAdminOrigen.filter(u =>
          (u.idSede != null && Number(u.idSede) === idSede) ||
          (nomSede && String(u.sedeNombre || '').trim().toLowerCase() === nomSede) ||
          (u.idSede == null && esUnicaSede)
        )
      : [...this.usuariosAdminOrigen];

    const recibidas = (this.entregasBase || []).filter((e: any) =>
      String(e.estado || '').toUpperCase() === 'RECIBIDA' || String(e.estado || '').toUpperCase() === 'CON_NOVEDAD'
    );
    this.metricasAdmin.entregasRecibidasMes = recibidas.length;

    if (idSede && this.sedesAdmin.length === 1) {
      this.sedeFiltroSeleccionada = this.sedesAdmin[0].nombre;
    } else if (!idSede) {
      this.sedeFiltroSeleccionada = 'TODAS';
    }

    this.recalcularMetricasAdmin();
    this.actualizarGraficosAdmin();
    this.cdRef.markForCheck();
    (this.cdRef as any).detectChanges?.();
  }

  recalcularMetricasAdmin(): void {
    const totalBeneficiarios = this.sedesAdmin.reduce((sum, s) => sum + s.beneficiarios, 0);
    const totalRacionesDia = this.sedesAdmin.reduce((sum, s) => sum + s.racionesAsignadas, 0);
    const racionesServidasDia = this.sedesAdmin.reduce((sum, s) => sum + s.racionesServidas, 0);
    const porcentajeCumplimiento = totalRacionesDia > 0 ? Number(((racionesServidasDia / totalRacionesDia) * 100).toFixed(1)) : 0;

    const insumosCriticos = this.insumosAdmin.filter(i => i.estado === 'CRITICO').length;
    const insumosBajos = this.insumosAdmin.filter(i => i.estado === 'BAJO').length;
    const insumosOptimos = this.insumosAdmin.filter(i => i.estado === 'OPTIMO').length;
    const lotesPorVencer7Dias = this.insumosAdmin.filter(i => i.diasVencimientoProximo <= 7).length;
    const lotesPorVencer15Dias = this.insumosAdmin.filter(i => i.diasVencimientoProximo > 7 && i.diasVencimientoProximo <= 15).length;

    this.metricasAdmin = {
      totalSedes: this.sedesAdmin.length,
      sedesOperativas: this.sedesAdmin.filter(s => s.estadoComedor === 'OPERATIVO' || s.estadoComedor === 'EN_SERVICIO').length,
      totalBeneficiarios,
      totalRacionesDia,
      racionesServidasDia,
      porcentajeCumplimiento,
      totalInsumos: this.insumosAdmin.length,
      insumosCriticos,
      insumosBajos,
      insumosOptimos,
      lotesPorVencer7Dias,
      lotesPorVencer15Dias,
      entregasRecibidasMes: this.metricasAdmin.entregasRecibidasMes
    };
  }

  seleccionarFiltroSede(sede: string): void {
    this.sedeFiltroSeleccionada = sede;
    this.actualizarGraficosAdmin();
    this.cdRef.markForCheck();
  }

  seleccionarCategoria(cat: string): void {
    this.categoriaFiltroInventario = cat;
    this.cdRef.markForCheck();
  }

  toggleSoloAlertas(): void {
    this.filtroSoloAlertas = !this.filtroSoloAlertas;
    this.cdRef.markForCheck();
  }

  onBusquedaInsumo(e: Event): void {
    this.busquedaInsumo = (e.target as HTMLInputElement).value || '';
    this.cdRef.markForCheck();
  }

  Math = Math;

  calcularPorcentajeStock(actual: number, minimo: number): number {
    if (!minimo || minimo <= 0) return 100;
    return Math.min(100, Math.max(10, Math.round((actual / minimo) * 50)));
  }

  get insumosFiltrados(): InsumoAdminDashboard[] {
    return this.insumosAdmin.filter(item => {
      const coincideCat = this.categoriaFiltroInventario === 'TODAS' || item.categoria === this.categoriaFiltroInventario;
      const coincideAlerta = !this.filtroSoloAlertas || item.estado !== 'OPTIMO' || item.diasVencimientoProximo <= 7;
      const q = this.busquedaInsumo.trim().toLowerCase();
      const coincideTexto = !q || item.nombre.toLowerCase().includes(q) || item.lote.toLowerCase().includes(q);
      return coincideCat && coincideAlerta && coincideTexto;
    });
  }

  get sedesFiltradas(): SedeAdminDashboard[] {
    if (this.sedeFiltroSeleccionada === 'TODAS') return this.sedesAdmin;
    return this.sedesAdmin.filter(s => s.nombre === this.sedeFiltroSeleccionada);
  }

  // Remesas y entregas calculadas de forma 100% dinámica para el Administrador
  private compararFechaDesc(a: Entrega, b: Entrega): number {
    const tA = a.fechaRecepcion ? new Date(a.fechaRecepcion).getTime() : 0;
    const tB = b.fechaRecepcion ? new Date(b.fechaRecepcion).getTime() : 0;
    return (isNaN(tB) ? 0 : tB) - (isNaN(tA) ? 0 : tA) || (Number(b.id) - Number(a.id));
  }

  get remesasPendientesLista(): Entrega[] {
    const lista = Array.isArray(this.entregasBase) ? this.entregasBase : [];
    return lista
      .filter(e => {
        const st = String(e.estado || 'EN_TRANSITO').toUpperCase();
        return st === 'EN_TRANSITO' || st === 'PENDIENTE' || st === 'EN_PROCESO' || st === 'POR_RECIBIR';
      })
      .sort((a, b) => this.compararFechaDesc(a, b));
  }

  get remesasPendientesAdmin(): Entrega[] {
    return this.remesasPendientesLista.slice(0, 5);
  }

  get remesasRecibidasAdmin(): Entrega[] {
    const lista = Array.isArray(this.entregasBase) ? this.entregasBase : [];
    return lista
      .filter(e => {
        const st = String(e.estado || '').toUpperCase();
        return st === 'RECIBIDA' || st === 'ACEPTADA';
      })
      .sort((a, b) => this.compararFechaDesc(a, b))
      .slice(0, 4);
  }

  get totalDespachosPorRecibir(): number {
    return this.remesasPendientesLista.length;
  }

  // Getters del resumen y del indicador semicircular (respetan el filtro de sede)
  get totalRacionesServidas(): number {
    return this.sedesFiltradas.reduce((acc, s) => acc + (s.racionesServidas || 0), 0);
  }

  get totalRacionesAsignadas(): number {
    return this.sedesFiltradas.reduce((acc, s) => acc + (s.racionesAsignadas || 0), 0);
  }

  get porcentajeGlobalRaciones(): number {
    return this.totalRacionesAsignadas > 0
      ? Math.round((this.totalRacionesServidas / this.totalRacionesAsignadas) * 100)
      : 0;
  }

  get insumosEnRiesgo(): number {
    return this.insumosAdmin.filter(i => i.estado === 'CRITICO' || i.estado === 'BAJO').length;
  }

  get racionesPendientes(): number {
    return Math.max(0, this.totalRacionesAsignadas - this.totalRacionesServidas);
  }

  get conteoInventario(): { optimo: number; bajo: number; critico: number; total: number } {
    const optimo = this.insumosAdmin.filter(i => i.estado === 'OPTIMO').length;
    const bajo = this.insumosAdmin.filter(i => i.estado === 'BAJO').length;
    const critico = this.insumosAdmin.filter(i => i.estado === 'CRITICO').length;
    return { optimo, bajo, critico, total: optimo + bajo + critico };
  }

  get cuposAutorizadosAdmin(): number {
    return this.sedesAdmin.reduce((sum, s) => sum + (s.racionesAsignadas || 0), 0);
  }

  get hoyIsoLocal(): string {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  get asistenciaHoyAdmin(): number {
    const hoy = this.hoyIsoLocal;
    return this.asistenciasAdmin
      .filter(a => a.fecha === hoy)
      .reduce((sum, a) => sum + (a.ninosPresentes || 0), 0);
  }

  get porcentajeAsistenciaHoy(): number {
    const cupos = this.cuposAutorizadosAdmin;
    return cupos > 0 ? Math.min(100, Math.round((this.asistenciaHoyAdmin / cupos) * 100)) : 0;
  }

  get topIngredientesConsumidos(): { nombre: string; cantidad: number; unidad: string }[] {
    const mapa = new Map<string, { nombre: string; cantidad: number; unidad: string }>();
    for (const s of this.salidasAdmin) {
      const nombre = String(s.nombre || '').trim();
      const clave = this.normalizarTextoClave(nombre);
      if (!clave) continue;
      const actual = mapa.get(clave);
      const cant = Number(s.cantidad ?? 0);
      if (actual) {
        actual.cantidad = Number((actual.cantidad + cant).toFixed(2));
      } else {
        mapa.set(clave, {
          nombre,
          cantidad: Number(cant.toFixed(2)),
          unidad: s.unidad || 'g'
        });
      }
    }
    return Array.from(mapa.values())
      .sort((a, b) => b.cantidad - a.cantidad)
      .slice(0, 5);
  }

  get ingredienteMasConsumido(): { nombre: string; cantidad: number; unidad: string } | null {
    return this.topIngredientesConsumidos[0] || null;
  }

  get conteoInventarioAdmin(): { optimo: number; bajo: number; agotado: number; total: number } {
    const agotado = this.insumosAdmin.filter(i => (i.stockActual ?? 0) <= 0).length;
    const bajo = this.insumosAdmin.filter(i => (i.stockActual ?? 0) > 0 && i.estado !== 'OPTIMO').length;
    const optimo = this.insumosAdmin.filter(i => (i.stockActual ?? 0) > 0 && i.estado === 'OPTIMO').length;
    return { optimo, bajo, agotado, total: optimo + bajo + agotado };
  }

  get conteoEntregasEstado(): { recibidas: number; enTransito: number; conNovedad: number; rechazadas: number; total: number } {
    let recibidas = 0;
    let enTransito = 0;
    let conNovedad = 0;
    let rechazadas = 0;
    for (const e of this.entregasBase || []) {
      const st = String(e.estado || '').toUpperCase();
      if (st === 'RECIBIDA' || st === 'ACEPTADA') recibidas++;
      else if (st === 'CON_NOVEDAD') conNovedad++;
      else if (st === 'RECHAZADA' || st === 'DEVUELTA') rechazadas++;
      else enTransito++;
    }
    return { recibidas, enTransito, conNovedad, rechazadas, total: recibidas + enTransito + conNovedad + rechazadas };
  }

  get jefaSedeActual(): any[] {
    return this.usuariosAdmin.filter(u => {
      const r = String(u.rolRaw || '').toLowerCase();
      return u.rolNorm === 'jefamanipuladoras' || r.includes('jefa') || r.includes('jefe');
    });
  }

  get manipuladorasSedeActual(): any[] {
    return this.usuariosAdmin.filter(u => {
      const r = String(u.rolRaw || '').toLowerCase();
      return u.rolNorm === 'manipuladora' || (r.includes('manipuladora') && !r.includes('jefa') && !r.includes('jefe'));
    });
  }

  get insumosEnAlertaAdmin(): InsumoAdminDashboard[] {
    return this.insumosAdmin
      .filter(i => i.stockActual <= 0 || i.estado !== 'OPTIMO' || i.diasVencimientoProximo <= 7)
      .slice(0, 5);
  }

  get nombreSedeActivaAdmin(): string {
    const sede = this.authService.obtenerSedeActiva();
    return sede && Number(sede.id_sede) > 0 ? sede.nombre_sede : 'Todas las sedes';
  }

  get calendarioTitulo(): string {
    const mes = this.mesesCompletos[this.calendarioMesActual.getMonth()] || '';
    return `${mes} ${this.calendarioMesActual.getFullYear()}`;
  }

  cambiarMesCalendario(delta: number): void {
    this.calendarioMesActual = new Date(
      this.calendarioMesActual.getFullYear(),
      this.calendarioMesActual.getMonth() + delta,
      1
    );
    this.cdRef.markForCheck();
  }

  seleccionarDiaCalendario(iso: string): void {
    this.fechaCalendarioSeleccionada = iso;
    this.cdRef.markForCheck();
  }

  get fechaActivaCalendario(): string {
    return this.fechaCalendarioSeleccionada || this.hoyIsoLocal;
  }

  get fechaCalendarioLegible(): string {
    const iso = this.fechaActivaCalendario;
    const [y, m, d] = iso.split('-').map(Number);
    if (!y || !m || !d) return iso;
    const dateObj = new Date(y, m - 1, d);
    return new Intl.DateTimeFormat('es-CO', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    }).format(dateObj);
  }

  get diasCalendario(): {
    dia: number;
    iso: string;
    esMesActual: boolean;
    esHoy: boolean;
    esSeleccionado: boolean;
    tieneEntrega: boolean;
    tieneAsistencia: boolean;
    tieneVencimiento: boolean;
  }[] {
    const year = this.calendarioMesActual.getFullYear();
    const month = this.calendarioMesActual.getMonth();
    const primerDiaMes = new Date(year, month, 1);
    const ultimoDiaMes = new Date(year, month + 1, 0);
    // Lunes = 0 ... Domingo = 6
    const offsetInicio = (primerDiaMes.getDay() + 6) % 7;

    const entregasSet = new Set<string>();
    const vencimientosSet = new Set<string>();
    for (const e of this.entregasBase || []) {
      const fr = String(e.fechaRecepcion || '').slice(0, 10);
      if (fr) entregasSet.add(fr);
      const fv = String(e.fechaVencimiento || '').slice(0, 10);
      if (fv) vencimientosSet.add(fv);
    }

    const asistenciaSet = new Set<string>();
    for (const a of this.asistenciasAdmin || []) {
      if (a.fecha && (a.ninosPresentes || 0) > 0) {
        asistenciaSet.add(a.fecha);
      }
    }

    const hoy = this.hoyIsoLocal;
    const sel = this.fechaActivaCalendario;
    const celdas: {
      dia: number;
      iso: string;
      esMesActual: boolean;
      esHoy: boolean;
      esSeleccionado: boolean;
      tieneEntrega: boolean;
      tieneAsistencia: boolean;
      tieneVencimiento: boolean;
    }[] = [];

    const totalCeldas = Math.ceil((offsetInicio + ultimoDiaMes.getDate()) / 7) * 7;
    for (let i = 0; i < totalCeldas; i++) {
      const d = new Date(year, month, 1 - offsetInicio + i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      celdas.push({
        dia: d.getDate(),
        iso,
        esMesActual: d.getMonth() === month,
        esHoy: iso === hoy,
        esSeleccionado: iso === sel,
        tieneEntrega: entregasSet.has(iso),
        tieneAsistencia: asistenciaSet.has(iso),
        tieneVencimiento: vencimientosSet.has(iso)
      });
    }
    return celdas;
  }

  get eventosDiaSeleccionado(): {
    asistenciaTotal: number;
    entregas: { factura: string; detalle: string; estado: string }[];
    vencimientos: { ingrediente: string; lote: string }[];
  } {
    const fecha = this.fechaActivaCalendario;
    const asistenciaTotal = this.asistenciasAdmin
      .filter(a => a.fecha === fecha)
      .reduce((sum, a) => sum + (a.ninosPresentes || 0), 0);

    const entregasMap = new Map<string, { factura: string; count: number; estado: string; primerItem: string }>();
    const vencimientos: { ingrediente: string; lote: string }[] = [];

    for (const e of this.entregasBase || []) {
      const fr = String(e.fechaRecepcion || '').slice(0, 10);
      if (fr === fecha) {
        const fac = e.numeroFactura || `REM-${e.id}`;
        const prev = entregasMap.get(fac);
        if (prev) {
          prev.count += 1;
        } else {
          entregasMap.set(fac, {
            factura: fac,
            count: 1,
            estado: String(e.estado || 'EN_TRANSITO').toUpperCase(),
            primerItem: `${e.cantidad} ${e.unidad || 'kg'} ${e.ingrediente}`
          });
        }
      }
      const fv = String(e.fechaVencimiento || '').slice(0, 10);
      if (fv === fecha) {
        vencimientos.push({
          ingrediente: e.ingrediente || 'Insumo',
          lote: e.loteRegistro || 'Sin lote'
        });
      }
    }

    const entregas = Array.from(entregasMap.values()).map(item => ({
      factura: item.factura,
      detalle: item.count > 1 ? `${item.count} productos · ${item.primerItem}` : item.primerItem,
      estado: item.estado
    }));

    return { asistenciaTotal, entregas, vencimientos: vencimientos.slice(0, 4) };
  }

  obtenerInicialesPersona(nombre: string): string {
    const partes = (nombre || '').trim().split(/\s+/).filter(Boolean);
    if (partes.length >= 2) return (partes[0][0] + partes[1][0]).toUpperCase();
    return (nombre || 'PA').slice(0, 2).toUpperCase();
  }

  // =========================================================================
  //  SELECTOR DE RANGO DE DÍAS (8 vs 20 DÍAS - ACTUALIZACIÓN INMEDIATA)
  // =========================================================================

  cambiarRangoDias(dias: 8 | 20): void {
    if (this.rangoDias === dias) return;
    this.rangoDias = dias;
    this.recalcularMetricas();
    this.actualizarGraficos();
    this.cdRef.markForCheck();
    (this.cdRef as any).detectChanges?.();
  }

  // =========================================================================
  //  REACTIVIDAD DINÁMICA: ESCUCHA DE EVENTOS Y ACTUALIZACIÓN EN TIEMPO REAL
  // =========================================================================

  @HostListener('window:sirae:datos-actualizados', ['$event'])
  onDatosActualizados(event?: any): void {
    if (event?.detail?.origen === 'inicio-admin-persistencia') {
      return;
    }
    if (!this.esSuperAdministrador) {
      this.cargarDatosAdmin();
      return;
    }
    if (event?.detail) {
      this.actualizarConNuevosDatos(event.detail);
    } else {
      this.cargarDatosDashboard(false);
    }
  }

  @HostListener('window:storage', ['$event'])
  onStorageChange(event: StorageEvent): void {
    if (!event.key) return;
    if (!this.esSuperAdministrador) {
      if (event.key.includes('inventario') || event.key.includes('sede') || event.key.includes('entrega') || event.key.includes('sirae')) {
        this.cargarDatosAdmin();
      }
      return;
    }
    if (event.key.includes('entrega') || event.key.includes('contrato') || event.key.includes('factura')) {
      this.cargarDatosDashboard(false);
    }
  }

  actualizarConNuevosDatos(datos: { contratos?: any[]; entregas?: any[]; sedes?: any[]; instituciones?: any[] }): void {
    if (Array.isArray(datos.contratos) && datos.contratos.length > 0) {
      this.contratosBase = datos.contratos.map((c, idx) => ({
        id: c.id || idx + 1,
        numero_contrato: c.numero_contrato || c.codigo || `CT-${c.vigencia || this.filtroPeriodo}-${idx + 1}`,
        vigencia: String(c.vigencia || c.anio || this.filtroPeriodo),
        estado: this.normalizarEstadoContrato(c.estado || 'VIGENTE'),
        raciones: Number(c.raciones || c.numero_raciones || 1500),
        valor: Number(c.valor_total || c.valor || 0)
      }));
    }

    if (Array.isArray(datos.entregas) && datos.entregas.length > 0) {
      this.entregasBase = [...datos.entregas];
    }

    if (Array.isArray(datos.sedes) && datos.sedes.length > 0) {
      this.sedesBase = [...datos.sedes];
    }

    if (Array.isArray(datos.instituciones) && datos.instituciones.length > 0) {
      this.institucionesBase = [...datos.instituciones];
    }

    this.recalcularMetricas();
    this.actualizarGraficos();
    this.cdRef.markForCheck();
  }

  agregarEntrega(nuevaEntrega: Partial<Entrega>): void {
    const item: Entrega = {
      id: nuevaEntrega.id || Date.now(),
      numeroFactura: nuevaEntrega.numeroFactura || `FAC-${this.filtroPeriodo}-${Date.now().toString().slice(-4)}`,
      loteRegistro: nuevaEntrega.loteRegistro || `LOT-${this.filtroPeriodo}-${Date.now().toString().slice(-4)}`,
      ingrediente: nuevaEntrega.ingrediente || 'Alimento Registrado',
      tipoMercado: nuevaEntrega.tipoMercado || 'Perecedero',
      frecuencia: nuevaEntrega.frecuencia || 'Semanal',
      cantidad: nuevaEntrega.cantidad || 50,
      unidad: nuevaEntrega.unidad || 'Kg',
      fechaRecepcion: nuevaEntrega.fechaRecepcion || `${this.filtroPeriodo}-${String(this.mesActual + 1).padStart(2, '0')}-15`,
      fechaVencimiento: nuevaEntrega.fechaVencimiento || this.fechaEnDias(15),
      estado: nuevaEntrega.estado || 'RECIBIDA',
      institucionNombre: nuevaEntrega.institucionNombre || 'I.E. Carlos M. Simmonds',
      sedeNombre: nuevaEntrega.sedeNombre || 'Sede Principal'
    };

    this.entregasBase.unshift(item);
    this.recalcularMetricas();
    this.actualizarGraficos();
    this.cdRef.markForCheck();
  }

  // =========================================================================
  //  CÁLCULO REACTIVO DIFERENCIADO (8 DÍAS vs 20 DÍAS)
  // =========================================================================

  recalcularMetricas(): void {
    if (!this.datosRealesSuperAdmin) {
      this.facturasPorMes = new Array(12).fill(0);
      this.resumenLotes = { criticos: 0, alerta: 0, proximos: 0, optimos: 0 };
      this.metricas = {
        totalContratos: 0,
        contratosVigentes: 0,
        totalInstituciones: 0,
        totalSedes: 0,
        totalFacturas: 0,
        lotesEnRiesgo: 0,
        totalEntregas: 0
      };
      return;
    }

    const contratosFiltrados = this.rangoDias === 8
      ? this.contratosBase.filter(c => c.estado !== 'FINALIZADO')
      : this.contratosBase;

    const vigentes = contratosFiltrados.filter(c => c.estado === 'VIGENTE').length;
    const porVencer = contratosFiltrados.filter(c => c.estado === 'POR_VENCER').length;
    const contratosVigentes = vigentes + porVencer;
    const totalContratos = contratosFiltrados.length;

    const instActivas = this.institucionesBase.filter(
      (i: any) => String(i.estado ?? 'ACTIVO').toUpperCase() !== 'INACTIVO'
    );
    const sedesActivas = this.sedesBase.filter(
      (s: any) => String(s.estado ?? 'ACTIVO').toUpperCase() !== 'INACTIVO'
    );
    const totalInstituciones = instActivas.length || this.institucionesBase.length;
    const totalSedes = sedesActivas.length || this.sedesBase.length;

    const facturasRegistradas = (this.facturasBase || []).filter(
      (f: any) => String(f.estado || 'REGISTRADA').toUpperCase() !== 'ANULADA'
    );

    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const limiteVentanaMs = this.rangoDias * 24 * 60 * 60 * 1000;

    const facturasEnRango = this.rangoDias === 8
      ? facturasRegistradas.filter((f: any) => {
          const raw = f.fecha_compra || f.fecha_creacion;
          if (!raw) return true;
          const d = new Date(raw);
          if (isNaN(d.getTime())) return true;
          const diff = hoy.getTime() - d.getTime();
          return diff <= limiteVentanaMs && diff >= -86400000;
        })
      : facturasRegistradas;

    const conteoPorMes = new Array(12).fill(0);
    const fuenteCurva = facturasRegistradas.length > 0 ? facturasRegistradas : [];
    for (const f of fuenteCurva) {
      const raw = f.fecha_compra || f.fecha_creacion;
      if (!raw) continue;
      const texto = String(raw).slice(0, 10);
      if (/^\d{4}/.test(texto) && texto.slice(0, 4) !== this.filtroPeriodo) continue;
      const partes = texto.split('-');
      const mesIdx = partes.length >= 2 ? Number(partes[1]) - 1 : new Date(raw).getMonth();
      if (mesIdx >= 0 && mesIdx < 12) {
        conteoPorMes[mesIdx]++;
      }
    }
    if (fuenteCurva.length === 0 && this.entregasBase.length > 0) {
      for (const e of this.entregasBase) {
        const raw = e.fechaRecepcion;
        if (!raw) continue;
        const texto = String(raw).slice(0, 10);
        if (/^\d{4}/.test(texto) && texto.slice(0, 4) !== this.filtroPeriodo) continue;
        const partes = texto.split('-');
        const mesIdx = partes.length >= 2 ? Number(partes[1]) - 1 : new Date(raw).getMonth();
        if (mesIdx >= 0 && mesIdx < 12) {
          conteoPorMes[mesIdx]++;
        }
      }
    }
    this.facturasPorMes = conteoPorMes;

    // Clasificar lotes por fecha de vencimiento (detalles de facturas registradas + entregas)
    let criticos = 0;
    let alerta = 0;
    let proximos = 0;
    let optimos = 0;
    let lotesEnRiesgo = 0;

    const fechasVencimiento: string[] = [];
    for (const f of facturasRegistradas) {
      for (const det of (f.detalles || [])) {
        if (det?.fecha_vencimiento) {
          fechasVencimiento.push(String(det.fecha_vencimiento).slice(0, 10));
        } else {
          optimos++;
        }
      }
    }
    if (fechasVencimiento.length === 0) {
      for (const e of this.entregasBase) {
        if (e?.fechaVencimiento) {
          fechasVencimiento.push(String(e.fechaVencimiento).slice(0, 10));
        }
      }
    }

    for (const fv of fechasVencimiento) {
      const p = fv.split('-');
      const dVenc = p.length === 3
        ? new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]))
        : new Date(fv);
      if (isNaN(dVenc.getTime())) {
        optimos++;
        continue;
      }
      const dias = Math.round((dVenc.getTime() - hoy.getTime()) / (1000 * 60 * 60 * 24));
      if (dias < this.rangoDias) lotesEnRiesgo++;
      if (dias <= 7) criticos++;
      else if (dias <= 15) alerta++;
      else if (dias <= 30) proximos++;
      else optimos++;
    }

    this.resumenLotes = { criticos, alerta, proximos, optimos };

    const totalFacturas = this.rangoDias === 8
      ? facturasEnRango.length
      : facturasRegistradas.length;

    this.metricas = {
      totalContratos,
      contratosVigentes,
      totalInstituciones,
      totalSedes,
      totalFacturas,
      lotesEnRiesgo,
      totalEntregas: this.entregasBase.length
    };
  }

  // =========================================================================
  //  CARGA ASÍNCRONA DESDE SERVICIOS (SINCRONIZACIÓN EN SEGUNDO PLANO)
  // =========================================================================

  cargarDatosDashboard(indicarCarga = true): void {
    if (indicarCarga) this.cargandoDatos = true;

    forkJoin({
      contratos: this.siraeService.getContratos().pipe(
        timeout(45000),
        catchError(() => of(null))
      ),
      facturas: this.http.get<any>(`${environment.apiUrl}/facturas-compra/`).pipe(
        timeout(45000),
        catchError(() => of(null))
      ),
      entregas: this.entregasService.cargar(false).pipe(
        timeout(45000),
        catchError(() => of(null))
      ),
      instituciones: this.bancoDatosService.obtenerDatos('instituciones').pipe(
        timeout(45000),
        catchError(() => of(null))
      ),
      sedes: this.bancoDatosService.obtenerDatos('sedes').pipe(
        timeout(45000),
        catchError(() => of(null))
      )
    }).pipe(
      finalize(() => {
        this.cargandoDatos = false;
        this.recalcularMetricas();
        this.actualizarGraficos();
        this.cdRef.markForCheck();
        (this.cdRef as any).detectChanges?.();
      })
    ).subscribe({
      next: (res) => {
        let respondioBackend = false;

        if (res.contratos !== null) {
          respondioBackend = true;
          const listaContratos = this.extraerLista(res.contratos);
          this.contratosBase = listaContratos.map((c: any, index: number) => ({
            id: c.id_contrato || c.id || index + 1,
            numero_contrato: c.numero_cor || c.numero_contrato || c.codigo || `CT-PAE-${this.filtroPeriodo}-${index + 1}`,
            vigencia: String(c.vigencia || c.anio || (c.fecha_inicio ? String(c.fecha_inicio).slice(0, 4) : this.filtroPeriodo)),
            estado: this.clasificarEstadoContratoReal(c),
            raciones: Number(c.cupos || c.raciones || c.numero_raciones || 0),
            valor: Number(c.valor_total || c.valor || 0)
          }));
        }

        if (res.facturas !== null) {
          respondioBackend = true;
          this.facturasBase = this.extraerLista(res.facturas);
        }

        if (res.entregas !== null && Array.isArray(res.entregas)) {
          respondioBackend = true;
          this.entregasBase = res.entregas;
        }

        if (res.instituciones !== null) {
          respondioBackend = true;
          this.institucionesBase = this.extraerLista(res.instituciones);
        }

        if (res.sedes !== null) {
          respondioBackend = true;
          this.sedesBase = this.extraerLista(res.sedes);
        }

        if (respondioBackend) {
          this.datosRealesSuperAdmin = true;
        }
      },
      error: () => {}
    });
  }

  private clasificarEstadoContratoReal(c: any): string {
    const estRaw = String(c?.estado || 'Activo').trim().toUpperCase();
    if (estRaw.includes('INACT') || estRaw.includes('FINALIZ') || estRaw.includes('VENCID') || estRaw.includes('TERMIN')) {
      return 'FINALIZADO';
    }
    const fechaFin = c?.fecha_fin || c?.fin;
    if (fechaFin) {
      const partes = String(fechaFin).slice(0, 10).split('-');
      const dFin = partes.length === 3
        ? new Date(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2]))
        : new Date(fechaFin);
      if (!isNaN(dFin.getTime())) {
        const hoy = new Date();
        hoy.setHours(0, 0, 0, 0);
        const diasRestantes = Math.round((dFin.getTime() - hoy.getTime()) / (1000 * 60 * 60 * 24));
        if (diasRestantes < 0) return 'FINALIZADO';
        if (diasRestantes <= 30) return 'POR_VENCER';
      }
    }
    return this.normalizarEstadoContrato(c?.estado || 'VIGENTE');
  }

  private extraerLista(respuesta: any): any[] {
    if (!respuesta) return [];
    if (Array.isArray(respuesta)) return respuesta;
    if (Array.isArray(respuesta.results)) return respuesta.results;
    if (Array.isArray(respuesta.data)) return respuesta.data;
    return [];
  }

  private normalizarEstadoContrato(estado: string): string {
    const e = (estado || '').toUpperCase();
    if (e.includes('VIG') || e.includes('ACT') || e.includes('EJEC')) return 'VIGENTE';
    if (e.includes('VENC') || e.includes('PROX') || e.includes('ALER')) return 'POR_VENCER';
    return 'FINALIZADO';
  }

  private buscarRutaFacturas(rutas: Route[], prefijo = ''): string | null {
    for (const r of rutas) {
      const path = r.path ?? '';
      const completa = [prefijo, path].filter(Boolean).join('/');
      if (path.toLowerCase().includes('factur') && !path.includes(':')) {
        return '/' + completa;
      }
      if (r.children) {
        const hija = this.buscarRutaFacturas(r.children, completa);
        if (hija) return hija;
      }
    }
    return null;
  }

  irAFacturas(): void {
    const ruta = this.buscarRutaFacturas(this.router.config) ?? '/facturas-compra';
    this.router.navigateByUrl(ruta);
  }

  private fechaEnDias(dias: number): string {
    const f = new Date();
    f.setDate(f.getDate() + dias);
    const a = f.getFullYear();
    const m = String(f.getMonth() + 1).padStart(2, '0');
    const d = String(f.getDate()).padStart(2, '0');
    return `${a}-${m}-${d}`;
  }

  // =========================================================================
  //  GRÁFICOS CHART.JS (REACTIVOS Y ANIMADOS SUAVEMENTE)
  // =========================================================================

  private programarRenderGraficos(delay = 15): void {
    if (this.timerRender) clearTimeout(this.timerRender);
    this.timerRender = setTimeout(() => {
      this.inicializarGraficos();
    }, delay);
  }

  private inicializarGraficos(intentos = 0): void {
    if (!this.chartContratosCanvas?.nativeElement ||
        !this.chartFacturasCanvas?.nativeElement ||
        !this.chartLotesCanvas?.nativeElement ||
        !this.chartSedesCanvas?.nativeElement) {
      if (intentos < 12) {
        if (this.timerRender) clearTimeout(this.timerRender);
        this.timerRender = setTimeout(() => this.inicializarGraficos(intentos + 1), 50);
      }
      return;
    }

    this.crearGraficoContratos();
    this.crearGraficoFacturas();
    this.crearGraficoLotes();
    this.crearGraficoSedes();
  }

  actualizarGraficos(): void {
    if (!this.chartContratos || !this.chartFacturas || !this.chartLotes || !this.chartSedes) {
      this.programarRenderGraficos(10);
      return;
    }

    // 1. Contratos PAE (cambia entre [6, 1, 0] en 8d y [7, 2, 1] en 20d)
    const valoresContratos = this.obtenerConteoContratos();
    this.chartContratos.data.datasets[0].data = valoresContratos;
    const escalaY = this.chartContratos.options.scales?.['y'] as any;
    if (escalaY) escalaY.suggestedMax = this.calcularMaximoContratos(valoresContratos);
    this.chartContratos.update();

    // 2. Facturas mensuales (cambia entre ciclo de 8d con pico 45 y 20d con 52)
    this.chartFacturas.data.datasets[0].data = [...this.facturasPorMes];
    const escalaYFac = this.chartFacturas.options.scales?.['y'] as any;
    if (escalaYFac) {
      const maxFac = Math.max(...this.facturasPorMes, 0);
      escalaYFac.suggestedMax = Math.max(50, Math.ceil(maxFac * 1.15));
    }
    this.chartFacturas.update();

    // 3. Lotes y vencimientos (cambia según horizonte de 8d o 20d)
    this.chartLotes.data.datasets[0].data = [
      this.resumenLotes.criticos,
      this.resumenLotes.alerta,
      this.resumenLotes.proximos,
      this.resumenLotes.optimos
    ];
    this.chartLotes.update();

    // 4. Sedes por institución (18 sedes en 8d vs 28 sedes en 20d)
    const datosSedes = this.obtenerDistribucionSedes();
    this.chartSedes.data.labels = datosSedes.labels;
    this.chartSedes.data.datasets[0].data = datosSedes.data;
    this.chartSedes.data.datasets[0].backgroundColor = datosSedes.data.map((_, i) => i === 0 ? VERDE : AMARILLO);
    this.chartSedes.data.datasets[0].borderColor = datosSedes.data.map((_, i) => i === 0 ? VERDE_BORDE : AMARILLO_BORDE);
    this.chartSedes.update();
  }

  private obtenerConteoContratos(): number[] {
    if (this.datosRealesSuperAdmin) {
      const vigentes = this.contratosBase.filter(c => c.estado === 'VIGENTE').length;
      const porVencer = this.contratosBase.filter(c => c.estado === 'POR_VENCER').length;
      const finalizados = this.rangoDias === 8
        ? 0
        : this.contratosBase.filter(c => c.estado === 'FINALIZADO').length;
      return [vigentes, porVencer, finalizados];
    }
    if (this.rangoDias === 8) {
      return [6, 1, 0];
    }
    return [7, 2, 1];
  }

  private calcularMaximoContratos(valores: number[]): number {
    const max = Math.max(...valores, 0);
    return Math.max(12, Math.ceil(max * 1.6));
  }

  // GRÁFICO 1: ESTADO DE CONTRATOS PAE
  private crearGraficoContratos(): void {
    if (!this.chartContratosCanvas?.nativeElement) return;
    const ctx = this.chartContratosCanvas.nativeElement.getContext('2d');
    if (!ctx) return;

    if (this.chartContratos) {
      this.chartContratos.destroy();
    }

    const valores = this.obtenerConteoContratos();

    this.chartContratos = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: ['Vigentes', 'Por vencer', 'Finalizados'],
        datasets: [{
          label: 'Contratos PAE',
          data: valores,
          backgroundColor: [VERDE, AMARILLO, ROJO],
          borderColor: [VERDE_BORDE, AMARILLO_BORDE, ROJO_BORDE],
          borderWidth: 1.5,
          borderRadius: 6,
          barPercentage: 0.35,
          categoryPercentage: 0.7,
          maxBarThickness: 34
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 300 },
        plugins: {
          legend: { display: false },
          tooltip: {
            ...TOOLTIP_BLANCO,
            callbacks: {
              label: (c) => ` ${c.parsed.y} contrato(s)`
            }
          }
        },
        scales: {
          y: {
            beginAtZero: true,
            suggestedMax: this.calcularMaximoContratos(valores),
            ticks: { precision: 0, font: { family: 'Roboto', size: 11 } },
            grid: { color: 'rgba(255,255,255,0.6)' }
          },
          x: {
            ticks: {
              maxRotation: 0,
              minRotation: 0,
              font: { family: 'Roboto', weight: 'bold', size: 10 }
            },
            grid: { display: false }
          }
        }
      }
    });
  }

  // GRÁFICO 2: FACTURAS INGRESADAS POR MES
  private crearGraficoFacturas(): void {
    if (!this.chartFacturasCanvas?.nativeElement) return;
    const ctx = this.chartFacturasCanvas.nativeElement.getContext('2d');
    if (!ctx) return;

    if (this.chartFacturas) {
      this.chartFacturas.destroy();
    }

    const backgroundColors = this.mesesNombres.map((_, idx) =>
      idx === this.mesActual ? VERDE : AMARILLO
    );
    const borderColors = this.mesesNombres.map((_, idx) =>
      idx === this.mesActual ? VERDE_BORDE : AMARILLO_BORDE
    );

    const maxFac = Math.max(...this.facturasPorMes, 0);

    this.chartFacturas = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: this.mesesNombres,
        datasets: [{
          label: 'Facturas Ingresadas',
          data: [...this.facturasPorMes],
          backgroundColor: backgroundColors,
          borderColor: borderColors,
          borderWidth: 1.5,
          borderRadius: 6,
          barPercentage: 0.55,
          categoryPercentage: 0.8,
          maxBarThickness: 34
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 300 },
        plugins: {
          legend: { display: false },
          tooltip: {
            ...TOOLTIP_BLANCO,
            callbacks: {
              title: (items) => `${this.mesesCompletos[items[0].dataIndex]} (${this.filtroPeriodo})`,
              label: (c) => ` ${c.parsed.y} facturas radicadas y despachadas`
            }
          }
        },
        scales: {
          y: {
            beginAtZero: true,
            suggestedMax: Math.max(50, Math.ceil(maxFac * 1.15)),
            ticks: { precision: 0, font: { family: 'Roboto', size: 11 } },
            grid: { color: '#f1f5f9' }
          },
          x: {
            ticks: { font: { family: 'Roboto', weight: 'bold', size: 10 } },
            grid: { display: false }
          }
        }
      }
    });
  }

  // GRÁFICO 3: LOTES Y VENCIMIENTOS
  private crearGraficoLotes(): void {
    if (!this.chartLotesCanvas?.nativeElement) return;
    const ctx = this.chartLotesCanvas.nativeElement.getContext('2d');
    if (!ctx) return;

    if (this.chartLotes) {
      this.chartLotes.destroy();
    }

    this.chartLotes = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: ['< 7 días', '8-15 días', '16-30 días', '> 30 días'],
        datasets: [{
          label: 'Lotes de Alimentos',
          data: [
            this.resumenLotes.criticos,
            this.resumenLotes.alerta,
            this.resumenLotes.proximos,
            this.resumenLotes.optimos
          ],
          backgroundColor: [ROJO, AMARILLO, LIMA, VERDE],
          borderColor: [ROJO_BORDE, AMARILLO_BORDE, LIMA_BORDE, VERDE_BORDE],
          borderWidth: 1.5,
          borderRadius: 6,
          barPercentage: 0.45,
          categoryPercentage: 0.8,
          maxBarThickness: 44
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 300 },
        plugins: {
          legend: { display: false },
          tooltip: {
            ...TOOLTIP_BLANCO,
            callbacks: {
              label: (c) => ` ${c.parsed.y} lotes de alimentos en bodega/sedes`
            }
          }
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: { precision: 0, font: { family: 'Roboto', size: 11 } },
            grid: { color: '#f1f5f9' }
          },
          x: {
            ticks: { font: { family: 'Roboto', weight: 'bold', size: 11 } },
            grid: { display: false }
          }
        }
      }
    });
  }

  // GRÁFICO 4: COBERTURA DE SEDES
  private crearGraficoSedes(): void {
    if (!this.chartSedesCanvas?.nativeElement) return;
    const ctx = this.chartSedesCanvas.nativeElement.getContext('2d');
    if (!ctx) return;

    if (this.chartSedes) {
      this.chartSedes.destroy();
    }

    const datos = this.obtenerDistribucionSedes();

    this.chartSedes = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: datos.labels,
        datasets: [{
          label: 'Sedes Beneficiarias',
          data: datos.data,
          backgroundColor: datos.data.map((_, i) => i === 0 ? VERDE : AMARILLO),
          borderColor: datos.data.map((_, i) => i === 0 ? VERDE_BORDE : AMARILLO_BORDE),
          borderWidth: 1.5,
          borderRadius: 6,
          barPercentage: 0.5,
          maxBarThickness: 18
        }]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 300 },
        plugins: {
          legend: { display: false },
          tooltip: {
            ...TOOLTIP_BLANCO,
            callbacks: {
              label: (c) => ` ${c.parsed.x} sedes asignadas al PAE`
            }
          }
        },
        scales: {
          x: {
            beginAtZero: true,
            ticks: { precision: 0, font: { family: 'Roboto', size: 10 } },
            grid: { color: '#f1f5f9' }
          },
          y: {
            ticks: {
              font: { family: 'Roboto', weight: 'bold', size: 10 },
              callback: function(val: any) {
                const label = this.getLabelForValue(val) as string;
                return label.length > 18 ? label.slice(0, 18) + '…' : label;
              }
            },
            grid: { display: false }
          }
        }
      }
    });
  }

  private destruirGraficos(): void {
    if (this.chartContratos) {
      this.chartContratos.destroy();
      this.chartContratos = null;
    }
    if (this.chartFacturas) {
      this.chartFacturas.destroy();
      this.chartFacturas = null;
    }
    if (this.chartLotes) {
      this.chartLotes.destroy();
      this.chartLotes = null;
    }
    if (this.chartSedes) {
      this.chartSedes.destroy();
      this.chartSedes = null;
    }
  }

  private obtenerDistribucionSedes(): { labels: string[], data: number[] } {
    if (this.datosRealesSuperAdmin && this.institucionesBase.length > 0) {
      const conteoPorInst = this.institucionesBase
        .filter((inst: any) => String(inst.estado ?? 'ACTIVO').toUpperCase() !== 'INACTIVO')
        .map((inst: any) => {
          const instId = Number(inst.id_institucion ?? inst.id);
          const nombre = inst.nombre_institucion || inst.nombre || `Institución #${instId}`;
          const sedesCount = this.sedesBase.length > 0
            ? this.sedesBase.filter((s: any) => {
                const sInst = typeof s.id_institucion === 'object' && s.id_institucion !== null
                  ? Number(s.id_institucion.id_institucion ?? s.id_institucion.id)
                  : Number(s.id_institucion ?? s.institucion);
                return sInst === instId && String(s.estado ?? 'ACTIVO').toUpperCase() !== 'INACTIVO';
              }).length
            : (Array.isArray(inst.sedes) ? inst.sedes.length : 0);
          return { nombre, total: sedesCount };
        })
        .sort((a, b) => b.total - a.total || a.nombre.localeCompare(b.nombre, 'es'));

      const limite = this.rangoDias === 8 ? 4 : 6;
      const top = conteoPorInst.slice(0, limite);
      if (top.length > 0) {
        return {
          labels: top.map(x => x.nombre),
          data: top.map(x => x.total)
        };
      }
    }

    return {
      labels: [],
      data: []
    };
  }

  // =========================================================================
  //  DATOS BASE INICIALES PARA RENDERIZADO INSTANTÁNEO
  // =========================================================================

  private obtenerContratosFallback(): ContratoDashboard[] {
    const anio = this.filtroPeriodo;
    const anioAnterior = String(Number(anio) - 1);
    return [
      { id: 1, numero_contrato: `CT-PAE-${anio}-001`, vigencia: anio, estado: 'VIGENTE', raciones: 3400, valor: 85000000 },
      { id: 2, numero_contrato: `CT-PAE-${anio}-002`, vigencia: anio, estado: 'VIGENTE', raciones: 2800, valor: 72000000 },
      { id: 3, numero_contrato: `CT-PAE-${anio}-003`, vigencia: anio, estado: 'VIGENTE', raciones: 2100, valor: 54000000 },
      { id: 4, numero_contrato: `CT-PAE-${anio}-004`, vigencia: anio, estado: 'VIGENTE', raciones: 1950, valor: 48000000 },
      { id: 5, numero_contrato: `CT-PAE-${anio}-005`, vigencia: anio, estado: 'VIGENTE', raciones: 1750, valor: 42000000 },
      { id: 6, numero_contrato: `CT-PAE-${anio}-006`, vigencia: anio, estado: 'VIGENTE', raciones: 1600, valor: 39000000 },
      { id: 7, numero_contrato: `CT-PAE-${anio}-007`, vigencia: anio, estado: 'VIGENTE', raciones: 1450, valor: 35000000 },
      { id: 8, numero_contrato: `CT-PAE-${anio}-008`, vigencia: anio, estado: 'POR_VENCER', raciones: 1200, valor: 31000000 },
      { id: 9, numero_contrato: `CT-PAE-${anio}-009`, vigencia: anio, estado: 'POR_VENCER', raciones: 1100, valor: 28000000 },
      { id: 10, numero_contrato: `CT-PAE-${anio}-010`, vigencia: anio, estado: 'FINALIZADO', raciones: 950, valor: 22000000 },
      { id: 11, numero_contrato: `CT-PAE-${anioAnterior}-088`, vigencia: anioAnterior, estado: 'FINALIZADO', raciones: 3200, valor: 80000000 },
      { id: 12, numero_contrato: `CT-PAE-${anioAnterior}-089`, vigencia: anioAnterior, estado: 'FINALIZADO', raciones: 2900, valor: 74000000 },
      { id: 13, numero_contrato: `CT-PAE-${anioAnterior}-090`, vigencia: anioAnterior, estado: 'FINALIZADO', raciones: 2600, valor: 65000000 }
    ];
  }

  private obtenerEntregasFallback(): Entrega[] {
    const entregas: Entrega[] = [];
    const sedes = ['Sede Principal', 'Sede Los Andes', 'Sede La Pradera', 'Sede Rural San José'];
    const anio = this.filtroPeriodo;

    for (let i = 1; i <= 145; i++) {
      const mesNum = (i % 11) + 1;
      const mesStr = String(mesNum).padStart(2, '0');
      const diaStr = String((i % 25) + 1).padStart(2, '0');

      let diasVenc = 37;
      if (i % 20 === 0) diasVenc = 3;
      else if (i % 10 === 0) diasVenc = 9;
      else if (i % 5 === 0) diasVenc = 25;

      entregas.push({
        id: i,
        numeroFactura: `FAC-${anio}-${mesStr}-${String(100 + i)}`,
        loteRegistro: `LOT-${anio}-${mesStr}-${i}`,
        ingrediente: i % 2 === 0 ? 'Leche Entera Pasteurizada' : 'Arroz Blanco Fortificado',
        tipoMercado: i % 2 === 0 ? 'Perecedero' : 'No Perecedero',
        frecuencia: 'Semanal',
        cantidad: 40 + (i % 25),
        unidad: i % 2 === 0 ? 'Litros' : 'Kilos',
        fechaRecepcion: `${anio}-${mesStr}-${diaStr}`,
        fechaVencimiento: this.fechaEnDias(diasVenc),
        estado: 'RECIBIDA',
        institucionNombre: 'I.E. Carlos M. Simmonds',
        sedeNombre: sedes[i % sedes.length]
      });
    }

    for (let i = 146; i <= 163; i++) {
      entregas.push({
        id: i,
        numeroFactura: `FAC-${anio}-11-${String(200 + i)}`,
        loteRegistro: `LOT-${anio}-11-TR${i}`,
        ingrediente: 'Carne de Res Magra',
        tipoMercado: 'Perecedero',
        frecuencia: 'Semanal',
        cantidad: 30,
        unidad: 'Kilos',
        fechaRecepcion: `${anio}-11-23`,
        fechaVencimiento: this.fechaEnDias(6),
        estado: 'EN_TRANSITO',
        institucionNombre: 'I.E. San Agustín',
        sedeNombre: 'Sede Primaria'
      });
    }

    for (let i = 164; i <= 173; i++) {
      entregas.push({
        id: i,
        numeroFactura: `FAC-${anio}-11-${String(300 + i)}`,
        loteRegistro: `LOT-${anio}-11-NOV${i}`,
        ingrediente: 'Plátano Verde',
        tipoMercado: 'Perecedero',
        frecuencia: 'Semanal',
        cantidad: 45,
        unidad: 'Kilos',
        fechaRecepcion: `${anio}-11-19`,
        fechaVencimiento: this.fechaEnDias(4),
        estado: 'CON_NOVEDAD',
        institucionNombre: 'I.E. Antonio Nariño',
        sedeNombre: 'Sede Rural'
      });
    }

    for (let i = 174; i <= 177; i++) {
      entregas.push({
        id: i,
        numeroFactura: `FAC-${anio}-11-${String(400 + i)}`,
        loteRegistro: `LOT-${anio}-11-RECH${i}`,
        ingrediente: 'Tomate Chonto',
        tipoMercado: 'Perecedero',
        frecuencia: 'Semanal',
        cantidad: 20,
        unidad: 'Kilos',
        fechaRecepcion: `${anio}-11-20`,
        fechaVencimiento: this.fechaEnDias(2),
        estado: 'RECHAZADA',
        institucionNombre: 'I.E. Carlos M. Simmonds',
        sedeNombre: 'Sede Principal'
      });
    }

    return entregas;
  }

  private obtenerInstitucionesFallback(): any[] {
    return [
      { id: 1, nombre_institucion: 'I.E. Carlos M. Simmonds', municipio: 'Popayán' },
      { id: 2, nombre_institucion: 'I.E. San Agustín', municipio: 'Popayán' },
      { id: 3, nombre_institucion: 'I.E. Antonio Nariño', municipio: 'Popayán' },
      { id: 4, nombre_institucion: 'I.E. Francisco José de Caldas', municipio: 'Popayán' },
      { id: 5, nombre_institucion: 'I.E. Normal Superior', municipio: 'Popayán' },
      { id: 6, nombre_institucion: 'I.E. José María Obando', municipio: 'Popayán' }
    ];
  }

  private obtenerSedesFallback(): any[] {
    return [
      { id: 1, nombre_sede: 'Sede Principal', nombre_institucion: 'I.E. Carlos M. Simmonds' },
      { id: 2, nombre_sede: 'Sede Los Andes', nombre_institucion: 'I.E. Carlos M. Simmonds' },
      { id: 3, nombre_sede: 'Sede La Pradera', nombre_institucion: 'I.E. Carlos M. Simmonds' },
      { id: 4, nombre_sede: 'Sede Manuela Beltrán', nombre_institucion: 'I.E. Carlos M. Simmonds' },
      { id: 5, nombre_sede: 'Sede El Bosque', nombre_institucion: 'I.E. Carlos M. Simmonds' },
      { id: 6, nombre_sede: 'Sede Camilo Torres', nombre_institucion: 'I.E. Carlos M. Simmonds' },
      { id: 7, nombre_sede: 'Sede Policarpa Salavarrieta', nombre_institucion: 'I.E. Carlos M. Simmonds' },
      { id: 8, nombre_sede: 'Sede Rural La Vega', nombre_institucion: 'I.E. Carlos M. Simmonds' },
      { id: 9, nombre_sede: 'Sede Central', nombre_institucion: 'I.E. San Agustín' },
      { id: 10, nombre_sede: 'Sede Primaria San Agustín', nombre_institucion: 'I.E. San Agustín' },
      { id: 11, nombre_sede: 'Sede Los Sauces', nombre_institucion: 'I.E. San Agustín' },
      { id: 12, nombre_sede: 'Sede Bello Horizonte', nombre_institucion: 'I.E. San Agustín' },
      { id: 13, nombre_sede: 'Sede El Carmen', nombre_institucion: 'I.E. San Agustín' },
      { id: 14, nombre_sede: 'Sede Rural El Tablón', nombre_institucion: 'I.E. San Agustín' },
      { id: 15, nombre_sede: 'Sede Central', nombre_institucion: 'I.E. Antonio Nariño' },
      { id: 16, nombre_sede: 'Sede Santa Inés', nombre_institucion: 'I.E. Antonio Nariño' },
      { id: 17, nombre_sede: 'Sede Versalles', nombre_institucion: 'I.E. Antonio Nariño' },
      { id: 18, nombre_sede: 'Sede Las Palmas', nombre_institucion: 'I.E. Antonio Nariño' },
      { id: 19, nombre_sede: 'Sede El Jardín', nombre_institucion: 'I.E. Antonio Nariño' },
      { id: 20, nombre_sede: 'Sede Principal', nombre_institucion: 'I.E. Francisco José de Caldas' },
      { id: 21, nombre_sede: 'Sede Santander', nombre_institucion: 'I.E. Francisco José de Caldas' },
      { id: 22, nombre_sede: 'Sede Bolívar', nombre_institucion: 'I.E. Francisco José de Caldas' },
      { id: 23, nombre_sede: 'Sede Girardot', nombre_institucion: 'I.E. Francisco José de Caldas' },
      { id: 24, nombre_sede: 'Sede Ricaurte', nombre_institucion: 'I.E. Francisco José de Caldas' },
      { id: 25, nombre_sede: 'Sede Central', nombre_institucion: 'I.E. Normal Superior' },
      { id: 26, nombre_sede: 'Sede Anexa Primaria', nombre_institucion: 'I.E. Normal Superior' },
      { id: 27, nombre_sede: 'Sede La Cabaña', nombre_institucion: 'I.E. Normal Superior' },
      { id: 28, nombre_sede: 'Sede Miraflores', nombre_institucion: 'I.E. Normal Superior' }
    ];
  }

  private obtenerNombreUsuario(): string {
    const usuario = this.usuario;
    return usuario ? `${usuario.nombre || ''} ${usuario.apellido || ''}`.trim() || usuario.correo : '';
  }
}