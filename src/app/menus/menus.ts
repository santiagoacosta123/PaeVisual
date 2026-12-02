import { Component, OnInit, OnDestroy, ChangeDetectorRef, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { forkJoin, of, Subscription } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth';
import Swal from 'sweetalert2';
import { SweetAlertService } from '../sweet-alert.service';
import { NotificacionService } from '../notificaciones/notificacion.service';
import { CustomSelectComponent } from '../shared/custom-select/custom-select';
import { CATALOGO_PREPARACIONES_PAE } from '../banco-datos/recetas-pae-base';

export interface IngredienteComponenteReceta {
  id_ingrediente: number;
  nombre_ingrediente: string;
  unidad?: string;
  observacion?: string;
}

export interface PasoPreparacionReceta {
  numero_paso: number;
  descripcion_paso: string;
}

export interface ComponentePlatoReceta {
  id_temporal: string;
  tipo_componente: string;
  nombre_componente: string;
  ingredientes: IngredienteComponenteReceta[];
  pasos: PasoPreparacionReceta[];
  ingredienteTempId?: any;
  observacionTemp?: string;
}

export interface RecetaMenuExtendida {
  id_plato?: number;
  numero_menu?: number | null;
  nombre_plato: string;
  secciones?: string[];
  componentes: ComponentePlatoReceta[];
}

export interface MomentoDiaMinuta {
  momento: 'Desayuno' | 'Almuerzo' | 'Merienda';
  tiene_menu_registrado: boolean;
  numeroMenu?: number;
  id_menu?: number;
  id_plato?: number;
  nombre_plato: string;
  origen: 'PAE_ESTIPULADO' | 'SUGERENCIA_IA' | 'PENDIENTE';
  ninos_presentes: number;
  estado_aprobacion: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO' | 'CANCELADO' | 'SIN_SERVICIO';
  motivo_rechazo_o_cancelacion?: string;
  usuario_jefa?: string;
  usuario_evaluador?: string;
  fecha_evaluacion?: string;
  componentes: {
    bebida_leche: string;
    proteico: string;
    cereal: string;
    fruta: string;
    agua: string;
  };
  ingredientes: string[];
  pasos: string[];
}

export interface CeldaDiaMinutaSede {
  numeroMenu: number; // 1..20
  semana: number; // 1..4
  diaSemana: string; // Lunes..Viernes
  fecha: string;
  momentos: Record<'Desayuno' | 'Almuerzo' | 'Merienda', MomentoDiaMinuta>;
  // Propiedades auxiliares y de retrocompatibilidad
  tiene_menu_registrado: boolean;
  jornada?: string;
  seccion?: string;
  id_menu?: number;
  id_plato?: number;
  nombre_plato: string;
  origen: 'PAE_ESTIPULADO' | 'SUGERENCIA_IA' | 'PENDIENTE';
  ninos_presentes: number;
  estado: string;
  componentes: {
    bebida_leche: string;
    proteico: string;
    cereal: string;
    fruta: string;
    agua: string;
  };
  ingredientes: string[];
  pasos: string[];
}

export interface SemanaMinutaSede {
  numeroSemana: number;
  titulo: string;
  dias: CeldaDiaMinutaSede[];
}

@Component({
  selector: 'app-menus',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomSelectComponent],
  templateUrl: './menus.html',
  styleUrls: ['./menus.css']
})
export class MenusComponent implements OnInit, OnDestroy {
  private subs = new Subscription();
  private refreshMenusTimer: ReturnType<typeof setInterval> | null = null;
  private ultimoIdNotifMenuVisto = 0;
  private apiUrl = environment.apiUrl;
  private readonly STORAGE_MINUTA_SEDE_KEY = 'sirae_minutas_por_sede_v1';
  private readonly STORAGE_APROBACIONES_KEY = 'sirae_aprobaciones_minuta_v1';
  private readonly STORAGE_SEDES_MOMENTOS_KEY = 'sirae_sedes_momentos_v1';
  private readonly STORAGE_PLATOS_CATALOGO_KEY = 'sirae_platos_catalogo_personalizados_v6';
  private readonly STORAGE_COMP_CATALOGO_KEY = 'sirae_catalogo_componentes_pae_v2';

  pestanaActiva: 'minuta' | 'platos' | 'menus' | 'preparaciones' = 'platos';

  // Roles y contexto del usuario actual
  currentUser: any = null;
  esSuperAdmin = false;
  esAdministrador = false;
  esJefaManipuladoras = false;
  esSupervisor = false;

  // Sedes de la institución y Jefa asignada por sede
  sedesInstitucion: any[] = [];
  sedeSeleccionadaId: number | null = null;
  momentosPorSedeContrato: Record<number, string[]> = {};
  usuariosInstitucion: any[] = [];

  // Filtros de la Minuta de 20 días por Sede
  filtroSeccionMinuta: 'TODAS' | 'Desayuno' | 'Almuerzo' | 'Merienda' = 'TODAS';
  semanaSeleccionada: number = 2;
  vistaSemanaSupervisor: 'ACTUAL' | 'SIGUIENTE' = 'ACTUAL';
  semanaSupervisorOffset: number = 0; // 0 = actual, -1 = anterior, +1 = siguiente
  cicloOffset: number = 0;
  mostrarMinutasAnteriores: boolean = false;
  cicloAnteriorOffset: number = -1;

  // Filtros y estado del Catálogo de Platos y Recetas
  filtroMomentoPlatos: string = 'TODAS';
  busquedaPlatos: string = '';
  menuAccionAbiertoId: any = null;
  modalVerRecetaAbierto: boolean = false;
  platoVerReceta: any = null;

  // Filas desplegadas del catálogo de platos
  filasPlatosAbiertas = new Set<string | number>();

  // Momentos plegados en la minuta semanal (por defecto todos desplegados)
  momentosMinutaPlegados = new Set<string>();

  // Modal Oficial de Receta y Componentes (Idéntico a Banco de Datos / Super Admin)
  modalRecetaPlatoAbierto: boolean = false;
  modoEdicionReceta: boolean = true;
  guardandoReceta: boolean = false;
  platoRecetaSeleccionado: any = null;

  menuRecetaForm: RecetaMenuExtendida = {
    nombre_plato: '',
    componentes: []
  };

  opcionesIngredientes: any[] = [];

  readonly tiposComponentePAE = [
    { id: 'Bebida con leche', label: 'Bebida con leche' },
    { id: 'Alimento proteico', label: 'Alimento proteico' },
    { id: 'Cereal acompañante', label: 'Cereal acompañante' },
    { id: 'Fruta', label: 'Fruta' },
    { id: 'Agua / Sopa', label: 'Agua potable tratada / Sopa' }
  ];

  readonly momentosPlatoOpciones: string[] = ['Desayuno', 'Almuerzo', 'Merienda'];

  readonly filasComponentesPAE: {
    key: 'bebida_leche' | 'proteico' | 'cereal' | 'fruta' | 'agua';
    label: string;
    icon: string;
  }[] = [
      { key: 'bebida_leche', label: 'Bebida con leche', icon: 'local_cafe' },
      { key: 'proteico', label: 'Alimento proteico', icon: 'egg_alt' },
      { key: 'cereal', label: 'Cereal acompañante', icon: 'bakery_dining' },
      { key: 'fruta', label: 'Fruta', icon: 'nutrition' },
      { key: 'agua', label: 'Agua', icon: 'water_drop' }
    ];

  // Datos crudos del backend
  menusDiarios: any[] = [];
  platos: any[] = [];
  preparacionesAsignadas: any[] = [];
  detallesPlatoTodos: any[] = [];

  // Catálogos para selects
  jornadas: any[] = [];
  contratos: any[] = [];
  contratosSeccionesMenu: any[] = [];
  seccionesMenu: any[] = [
    { id_seccion: 1, nombre_seccion: 'Desayuno' },
    { id_seccion: 2, nombre_seccion: 'Almuerzo' },
    { id_seccion: 3, nombre_seccion: 'Merienda' }
  ];
  usuariosManipuladoras: any[] = [];

  // Sugerencias de IA + Platos Estipulados PAE por defecto
  cargandoSugerenciasIA = false;
  opcionesSugeridasIA: any[] = [];
  platosEstipuladosPAE: any[] = [];
  platosGeneradosIA: any[] = [];
  textoSugerenciaIA = '';
  modoFuenteEleccion: 'TODOS' | 'PAE_ESTIPULADO' | 'IA_INVENTARIO' = 'TODOS';
  preferenciaIA = '';

  // Modal de programación de Menú del Día por Sede (Jefa / Admin)
  mostrarModalProgramarDia = false;
  guardandoMenuDia = false;
  programarDiaForm = {
    id_sede: null as number | null,
    numero_menu_ciclo: 1,
    fecha: this.obtenerFechaManana(),
    id_seccion: 1,
    id_jornada: 1,
    ninos_presentes: 120,
    origen_eleccion: 'PAE_ESTIPULADO' as 'PAE_ESTIPULADO' | 'SUGERENCIA_IA',
    opcionSeleccionadaIndex: 0,
    id_plato: null as number | null,
    nombre_plato: '',
    bebida_leche: '',
    proteico: '',
    cereal: '',
    fruta: '',
    agua: 'Agua potable tratada',
    ingredientes: [] as string[],
    pasos: [] as string[]
  };

  // Modal para ver la Ficha Técnica de Receta de un día de la Minuta
  mostrarModalFichaReceta = false;
  celdaRecetaSeleccionada: CeldaDiaMinutaSede | null = null;

  // Modal de Rechazo obligatorio para el Supervisor
  mostrarModalRechazoSupervisor = false;
  rechazoForm = {
    dia: null as CeldaDiaMinutaSede | null,
    momento: '' as 'Desayuno' | 'Almuerzo' | 'Merienda' | '',
    motivo: ''
  };

  // Modal de Novedad (Cancelado de última hora / Sin servicio por no haber clase)
  mostrarModalNovedadMomento = false;
  novedadForm = {
    dia: null as CeldaDiaMinutaSede | null,
    momento: '' as 'Desayuno' | 'Almuerzo' | 'Merienda' | '',
    tipo: 'CANCELADO' as 'CANCELADO' | 'SIN_SERVICIO',
    motivo: ''
  };

  // Estados de formularios clásicos
  mostrarFormulario = false;
  esEdicion = false;
  idEditando: number | null = null;
  mostrarDetallePlato = false;
  platoSeleccionado: any = null;
  detallesPlato: any[] = [];

  menuForm = {
    id_jornada: null as number | null,
    fecha: '',
    ninos_presentes: null as number | null,
    id_contrato: null as number | null,
    id_seccion: 1 as number | null,
    id_sede: null as number | null,
    id_plato: null as number | null,
    estado: 'Programado',
    informacion_nutricional: ''
  };

  platoForm = {
    id_seccion: null as number | null,
    nombre_plato: '',
    componente: ''
  };

  preparacionForm = {
    id_menu: null as number | null,
    id_plato: null as number | null,
    id_usuario_manipuladora: null as number | null,
    fecha: '',
    hora_programada: '',
    estado_preparacion: 'Pendiente',
    observaciones: ''
  };

  detalleForm = {
    id_menu: null as number | null,
    porcion_por_nino: null as number | null,
    total_a_preparar: null as number | null,
    unidad_total: 'raciones',
    estado_preparacion: 'Pendiente'
  };

  constructor(
    private http: HttpClient,
    private cdr: ChangeDetectorRef,
    private authService: AuthService,
    private sweetAlert: SweetAlertService,
    private notificacionService: NotificacionService
  ) { }

  ngOnInit(): void {
    this.currentUser = this.authService.obtenerUsuario();
    this.esSuperAdmin = this.authService.esSuperAdministrador(this.currentUser?.rol);
    this.esAdministrador = this.authService.esAdministrador(this.currentUser?.rol);
    const rolNorm = (this.authService.normalizarRol(this.currentUser?.rol) || '').toLowerCase();
    this.esJefaManipuladoras = rolNorm.includes('jefa') || rolNorm.includes('jefe');
    this.esSupervisor = this.authService.esSupervisor(this.currentUser?.rol) || rolNorm.includes('supervisor') || rolNorm.includes('coordinador');

    this.cargarCatalogoBasePlatos();
    this.cargarContextoSedesYDatos();

    this.subs.add(
      this.authService.sedeActiva$?.subscribe((sede) => {
        const idSede = Number(sede?.id_sede || 0);
        if (idSede > 0 && idSede !== Number(this.sedeSeleccionadaId || 0)) {
          const existe = this.sedesInstitucion.some(s => Number(s.id_sede || s.id) === idSede);
          if (existe || this.sedesInstitucion.length === 0) {
            this.sedeSeleccionadaId = idSede;
            this.cargarMenus(true);
            this.cdr.detectChanges();
          }
        }
      })
    );

    // Tiempo real: al llegar notificación de programación/menú, recargar sin F5
    this.subs.add(
      this.notificacionService.notificaciones$.subscribe((lista) => {
        if (!Array.isArray(lista) || lista.length === 0) return;
        const maxId = lista.reduce((acc, n) => Math.max(acc, Number((n as any).id_notificacion || 0)), 0);
        if (this.ultimoIdNotifMenuVisto === 0) {
          this.ultimoIdNotifMenuVisto = maxId;
          return;
        }
        if (maxId > this.ultimoIdNotifMenuVisto) {
          const nuevas = lista.filter(n => Number((n as any).id_notificacion || 0) > this.ultimoIdNotifMenuVisto);
          this.ultimoIdNotifMenuVisto = maxId;
          const esDeMenu = nuevas.some(n => {
            const txt = `${n.titulo || ''} ${n.mensaje || ''} ${n.categoria || ''}`.toLowerCase();
            return txt.includes('programaci') || txt.includes('menú') || txt.includes('menu') || txt.includes('minuta') || txt.includes('aprob') || txt.includes('rechaz');
          });
          if (esDeMenu) {
            this.cargarMenus(true);
          }
        }
      })
    );

    this.refreshMenusTimer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        this.cargarMenus(true);
      }
    }, 15000);
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
    if (this.refreshMenusTimer) {
      clearInterval(this.refreshMenusTimer);
      this.refreshMenusTimer = null;
    }
  }

  seleccionarSemana(s: number): void {
    this.semanaSeleccionada = s;
    this.cargarMenus(true);
  }

  obtenerFechaManana(): string {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  cargarContextoSedesYDatos(): void {
    forkJoin({
      sedes: this.http.get<any>(`${this.apiUrl}/sedes/`).pipe(catchError(() => of([]))),
      jornadas: this.http.get<any>(`${this.apiUrl}/jornadas/`).pipe(catchError(() => of([]))),
      contratos: this.http.get<any>(`${this.apiUrl}/contratos/`).pipe(catchError(() => of([]))),
      contratosSecciones: this.http.get<any>(`${this.apiUrl}/contratos-secciones-menu/`).pipe(catchError(() => of([]))),
      secciones: this.http.get<any>(`${this.apiUrl}/secciones_menu/`).pipe(catchError(() => of([]))),
      platos: this.http.get<any>(`${this.apiUrl}/platos/`).pipe(catchError(() => of([]))),
      menus: this.http.get<any>(`${this.apiUrl}/menus/?page_size=500`).pipe(catchError(() => of([]))),
      detalles: this.http.get<any>(`${this.apiUrl}/detalle-platos/`).pipe(catchError(() => of([])))
    }).subscribe(({ sedes, jornadas, contratos, contratosSecciones, secciones, platos, menus, detalles }) => {
      const listaSedes = Array.isArray(sedes) ? sedes : (sedes?.results || []);

      const idInstUsuario = typeof this.currentUser?.id_institucion === 'object'
        ? (this.currentUser?.id_institucion?.id_institucion || this.currentUser?.id_institucion?.id)
        : this.currentUser?.id_institucion;
      const idSedeUsuario = typeof this.currentUser?.id_sede === 'object'
        ? (this.currentUser?.id_sede?.id_sede || this.currentUser?.id_sede?.id)
        : this.currentUser?.id_sede;

      const instActiva = this.authService.obtenerInstitucionActiva();
      const idInstSupervisor = instActiva?.id_institucion;

      if (this.esJefaManipuladoras && idSedeUsuario) {
        this.sedesInstitucion = listaSedes.filter((s: any) => Number(s.id_sede || s.id) === Number(idSedeUsuario));
      } else if (this.esSupervisor && idInstSupervisor) {
        const filtradas = listaSedes.filter((s: any) => {
          const sInst = typeof s.id_institucion === 'object'
            ? (s.id_institucion?.id_institucion || s.id_institucion?.id)
            : s.id_institucion;
          return Number(sInst) === Number(idInstSupervisor);
        });
        this.sedesInstitucion = filtradas;
      } else if (this.esAdministrador && idInstUsuario) {
        this.sedesInstitucion = listaSedes.filter((s: any) => {
          const sInst = typeof s.id_institucion === 'object'
            ? (s.id_institucion?.id_institucion || s.id_institucion?.id)
            : s.id_institucion;
          return Number(sInst) === Number(idInstUsuario);
        });
      } else {
        this.sedesInstitucion = listaSedes;
      }

      if (this.sedesInstitucion.length > 0) {
        const sedeActivaId = Number(this.authService.obtenerSedeActiva()?.id_sede || 0);
        const existeActiva = sedeActivaId > 0 && this.sedesInstitucion.some(s => Number(s.id_sede || s.id) === sedeActivaId);
        if (existeActiva) {
          this.sedeSeleccionadaId = sedeActivaId;
        } else if (!this.sedeSeleccionadaId) {
          this.sedeSeleccionadaId = Number(
            idSedeUsuario || this.sedesInstitucion[0].id_sede || this.sedesInstitucion[0].id
          );
        }
      }

      this.jornadas = Array.isArray(jornadas) ? jornadas : (jornadas?.results || []);
      this.contratos = Array.isArray(contratos) ? contratos : (contratos?.results || []);
      this.semanaSeleccionada = this.calcularSemanaActualDelCiclo();
      this.contratosSeccionesMenu = Array.isArray(contratosSecciones) ? contratosSecciones : (contratosSecciones?.results || []);
      const secApi = Array.isArray(secciones) ? secciones : (secciones?.results || []);
      if (secApi.length > 0) {
        this.seccionesMenu = secApi;
      }

      this.platos = Array.isArray(platos) ? platos : (platos?.results || []);
      this.menusDiarios = Array.isArray(menus) ? menus : (menus?.results || []);
      this.detallesPlatoTodos = Array.isArray(detalles) ? detalles : (detalles?.results || []);
      this.autoSeleccionarSemanaConMenus();

      // Cargar datos secundarios en segundo plano (sin bloquear el render inicial ni el skeleton global)
      const bgHeaders = { headers: { 'X-Skip-Loader': 'true' } };
      forkJoin({
        usuarios: this.http.get<any>(`${this.apiUrl}/usuarios/?page_size=500&funcionalidad=supervision_pae`, bgHeaders).pipe(catchError(() => of([]))),
        preparaciones: this.http.get<any>(`${this.apiUrl}/preparacion-asignada/`, bgHeaders).pipe(catchError(() => of([]))),
        ingredientes: this.http.get<any>(`${this.apiUrl}/ingredientes/`, bgHeaders).pipe(catchError(() => of([])))
      }).subscribe(({ usuarios, preparaciones, ingredientes }) => {
        const listaUsuarios = Array.isArray(usuarios) ? usuarios : (usuarios?.results || []);
        this.usuariosInstitucion = listaUsuarios;
        this.usuariosManipuladoras = listaUsuarios
          .filter((u: any) => {
            const rolNom = (u.rol_detalle?.nombre_rol || u.rol_detalle?.nombre || u.rol || '').toString().toLowerCase();
            return rolNom.includes('manipuladora') || rolNom.includes('jefa') || rolNom.includes('cocina');
          })
          .map((u: any) => ({
            id_usuario_manipuladora: u.id_usuario || u.id,
            nombre: `${u.nombre || ''} ${u.apellido || ''}`.trim() || u.correo,
            id_sede: typeof u.id_sede === 'object' ? (u.id_sede?.id_sede || u.id_sede?.id) : u.id_sede
          }));

        const preps = Array.isArray(preparaciones) ? preparaciones : (preparaciones?.results || []);
        this.preparacionesAsignadas = preps.map((p: any) => ({
          ...p,
          nombre_menu: `Menú #${p.id_menu}`,
          nombre_plato: this.getNombrePlato(p.id_plato),
          manipuladora: this.getNombreManipuladora(p.id_usuario_manipuladora)
        }));

        const listaIng = Array.isArray(ingredientes) ? ingredientes : (ingredientes?.results || []);
        if (listaIng.length > 0) {
          this.opcionesIngredientes = listaIng
            .filter((i: any) => !String(i.nombre_ingrediente ?? i.nombre ?? '').startsWith('[ELIMINAR]'))
            .map((i: any) => ({
              id: i.id_ingrediente || i.id,
              label: i.nombre_ingrediente || i.nombre || `Ingrediente #${i.id_ingrediente || i.id}`
            }));
        }
        this.cdr.detectChanges();
      });

      if (this.opcionesIngredientes.length === 0) {
        this.opcionesIngredientes = [
          { id: 1, label: 'Huevos tipo A' },
          { id: 2, label: 'Leche entera pasteurizada' },
          { id: 3, label: 'Arroz blanco de primera' },
          { id: 4, label: 'Pechuga de pollo' },
          { id: 5, label: 'Carne de res magra molida' },
          { id: 6, label: 'Lentejas secas' },
          { id: 7, label: 'Frijoles rojos' },
          { id: 8, label: 'Harina de maíz precocida' },
          { id: 9, label: 'Avena en hojuelas' },
          { id: 10, label: 'Chocolate en pastilla' },
          { id: 11, label: 'Panela en bloque' },
          { id: 12, label: 'Pasta alimenticia tipo fideos' },
          { id: 13, label: 'Papa común / parda' },
          { id: 14, label: 'Tomate chonto fresco' },
          { id: 15, label: 'Cebolla cabezona / junca' },
          { id: 16, label: 'Zanahoria fresca' },
          { id: 17, label: 'Banano maduro' },
          { id: 18, label: 'Papaya' },
          { id: 19, label: 'Mandarina' },
          { id: 20, label: 'Aceite vegetal comestible' }
        ];
      }

      this.cargarCatalogoBasePlatos();
      this.cargarMomentosRealesDesdeContrato();
      this.cdr.detectChanges();
    });
  }

  private extraerNombreRolUsuario(u: any): string {
    return (
      u?.rol_detalle?.nombre_rol ||
      u?.rol_detalle?.nombre ||
      u?.rol?.nombre_rol ||
      u?.rol?.nombre ||
      u?.rol_nombre ||
      u?.nombre_rol ||
      (typeof u?.rol === 'string' ? u.rol : '')
    ).toString().toLowerCase().trim();
  }

  private extraerIdSedeUsuario(u: any): number {
    const raw = typeof u?.id_sede === 'object' && u?.id_sede !== null
      ? (u.id_sede?.id_sede || u.id_sede?.id)
      : (u?.id_sede ?? u?.sede_id ?? u?.sede?.id_sede ?? u?.sede?.id);
    return Number(raw || 0);
  }

  // ============================================================
  // INFORMACIÓN DE SEDE Y JEFA DE MANIPULADORAS POR SEDE
  // ============================================================

  get sedeActualObj(): any | null {
    if (!this.sedeSeleccionadaId) return null;
    return this.sedesInstitucion.find(
      s => Number(s.id_sede || s.id) === Number(this.sedeSeleccionadaId)
    ) || null;
  }

  obtenerJefaDeSede(idSede: number | null): any | null {
    if (!idSede) return null;
    const sedeObj = this.sedesInstitucion.find(s => Number(s.id_sede || s.id) === Number(idSede));
    const nombreSedeObj = String(sedeObj?.nombre_sede || sedeObj?.nombre || '').trim().toLowerCase();
    return this.usuariosInstitucion.find(u => {
      if (u.is_active === false || String(u.estado || '').toLowerCase() === 'inactivo') return false;
      const rolNom = this.extraerNombreRolUsuario(u);
      if (!(rolNom.includes('jefa') || rolNom.includes('jefe'))) return false;
      const uSedeId = this.extraerIdSedeUsuario(u);
      if (uSedeId === Number(idSede)) return true;
      const uSedeNombre = String(u?.sede_nombre || u?.sede?.nombre_sede || '').trim().toLowerCase();
      return Boolean(nombreSedeObj && uSedeNombre && uSedeNombre === nombreSedeObj);
    }) || null;
  }

  obtenerNombreJefaDeSede(idSede: number | null): string {
    const jefa = this.obtenerJefaDeSede(idSede);
    if (!jefa) return 'Sin jefa asignada';
    return `${jefa.nombre || ''} ${jefa.apellido || ''}`.trim() || jefa.correo;
  }

  get nombreJefaSedeActual(): string {
    const jefa = this.obtenerJefaDeSede(this.sedeSeleccionadaId);
    if (!jefa) return 'Sin Jefa asignada en esta sede';
    return `${jefa.nombre || ''} ${jefa.apellido || ''}`.trim() || jefa.correo;
  }

  seleccionarSede(idSede: number): void {
    this.sedeSeleccionadaId = Number(idSede);
    const sedeObj = this.sedeActualObj;
    if (sedeObj) {
      const idInst = typeof sedeObj.id_institucion === 'object'
        ? (sedeObj.id_institucion?.id_institucion || sedeObj.id_institucion?.id)
        : sedeObj.id_institucion;
      const instActiva = this.authService.obtenerInstitucionActiva();
      this.authService.establecerSedeActiva({
        id_sede: Number(sedeObj.id_sede || sedeObj.id || idSede),
        nombre_sede: sedeObj.nombre_sede || sedeObj.nombre || 'Sede',
        id_institucion: idInst ? Number(idInst) : instActiva?.id_institucion,
        nombre_institucion: instActiva?.nombre_institucion
      });
    }
    this.cdr.detectChanges();
  }

  get sedesOpcionesSelect(): any[] {
    return this.sedesInstitucion.map(s => {
      const id = Number(s.id_sede || s.id);
      const jefa = this.obtenerJefaDeSede(id);
      const jefaTexto = jefa ? ` — Jefa: ${jefa.nombre} ${jefa.apellido || ''}`.trim() : ' — Sin Jefa asignada';
      return {
        id_sede: id,
        label: `${s.nombre_sede || s.nombre}${jefaTexto}`
      };
    });
  }

  // ============================================================
  // CONSTRUCCIÓN DINÁMICA DE LA MINUTA DE 20 DÍAS POR SEDE
  // ============================================================

  get momentosVisibles(): ('Desayuno' | 'Almuerzo' | 'Merienda')[] {
    const permitidos = this.obtenerMomentosDeSede(this.sedeSeleccionadaId) as ('Desayuno' | 'Almuerzo' | 'Merienda')[];
    if (this.filtroSeccionMinuta && this.filtroSeccionMinuta !== 'TODAS') {
      return permitidos.includes(this.filtroSeccionMinuta as any)
        ? [this.filtroSeccionMinuta as any]
        : permitidos;
    }
    return permitidos.length > 0 ? permitidos : ['Desayuno'];
  }

  crearMomentoVacio(momento: 'Desayuno' | 'Almuerzo' | 'Merienda'): MomentoDiaMinuta {
    return {
      momento,
      tiene_menu_registrado: false,
      nombre_plato: '',
      origen: 'PENDIENTE',
      ninos_presentes: 0,
      estado_aprobacion: 'PENDIENTE',
      motivo_rechazo_o_cancelacion: '',
      componentes: {
        bebida_leche: '—',
        proteico: '—',
        cereal: '—',
        fruta: '—',
        agua: '—'
      },
      ingredientes: [],
      pasos: []
    };
  }

  private leerMinutasLocalesPorSede(): Record<string, Record<string, any>> {
    try {
      const raw = localStorage.getItem(this.STORAGE_MINUTA_SEDE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  guardarMomentoEnMinutaLocalSede(
    idSede: number,
    numeroMenu: number,
    momento: string,
    datos: Partial<MomentoDiaMinuta>
  ): void {
    try {
      const todo = this.leerMinutasLocalesPorSede();
      const key = String(idSede);
      if (!todo[key]) todo[key] = {};
      const slotKey = `${numeroMenu}_${momento.toLowerCase()}`;
      todo[key][slotKey] = {
        ...(todo[key][slotKey] || {}),
        ...datos,
        momento: momento as any,
        tiene_menu_registrado: datos.tiene_menu_registrado !== undefined ? datos.tiene_menu_registrado : true
      };
      localStorage.setItem(this.STORAGE_MINUTA_SEDE_KEY, JSON.stringify(todo));
    } catch (e) {
      console.warn('No se pudo guardar minuta local de la sede:', e);
    }
  }

  private guardarDiaEnMinutaLocalSede(idSede: number, numeroMenu: number, datos: any): void {
    const sec = datos.seccion || 'Almuerzo';
    this.guardarMomentoEnMinutaLocalSede(idSede, numeroMenu, sec, {
      ...datos,
      momento: sec as any,
      estado_aprobacion: datos.estado_aprobacion || 'PENDIENTE'
    });
  }

  extraerComponentesDesdePlato(nombrePlato: string, componenteTexto: string, platoObj?: any): {
    bebida_leche: string;
    proteico: string;
    cereal: string;
    fruta: string;
    agua: string;
  } {
    const base = {
      bebida_leche: '—',
      proteico: '—',
      cereal: '—',
      fruta: '—',
      agua: '—'
    };

    // 1. Revisar componentes estructurados del objeto plato
    if (platoObj && Array.isArray(platoObj.componentes)) {
      for (const comp of platoObj.componentes) {
        const tipo = (comp.tipo_componente || '').toLowerCase();
        const nom = (comp.nombre_componente || '').trim();
        if (!nom) continue;
        if (tipo.includes('bebida') || tipo.includes('leche')) base.bebida_leche = nom;
        else if (tipo.includes('proteico') || tipo.includes('proteina')) base.proteico = nom;
        else if (tipo.includes('cereal')) base.cereal = nom;
        else if (tipo.includes('fruta')) base.fruta = nom;
        else if (tipo.includes('agua')) base.agua = nom;
      }
    }

    if (platoObj && Array.isArray(platoObj.receta_componentes)) {
      for (const rc of platoObj.receta_componentes) {
        const tipo = (rc.tipo_componente || '').toLowerCase();
        const nom = (rc.nombre_componente || rc.nombre_ingrediente || '').trim();
        if (!nom) continue;
        if ((tipo.includes('bebida') || tipo.includes('leche')) && base.bebida_leche === '—') base.bebida_leche = nom;
        else if ((tipo.includes('proteico') || tipo.includes('proteina')) && base.proteico === '—') base.proteico = nom;
        else if (tipo.includes('cereal') && base.cereal === '—') base.cereal = nom;
        else if (tipo.includes('fruta') && base.fruta === '—') base.fruta = nom;
        else if (tipo.includes('agua') && base.agua === '—') base.agua = nom;
      }
    }

    // 2. Extraer desde el texto del componente o nombre del plato
    const texto = `${componenteTexto || ''} | ${nombrePlato || ''}`;
    const partes = texto.split(/[,•|\/]+/).map(s => s.trim()).filter(Boolean);

    for (const p of partes) {
      const low = p.toLowerCase();
      if ((low.includes('bebida') || low.includes('leche') || low.includes('avena') || low.includes('colada') || low.includes('chocolate') || low.includes('café') || low.includes('peto')) && base.bebida_leche === '—') {
        base.bebida_leche = p.replace(/^bebida con leche:\s*/i, '').trim();
      } else if ((low.includes('proteico') || low.includes('huevo') || low.includes('pollo') || low.includes('carne') || low.includes('queso') || low.includes('lenteja') || low.includes('frijol')) && base.proteico === '—') {
        base.proteico = p.replace(/^alimento proteico:\s*/i, '').trim();
      } else if ((low.includes('cereal') || low.includes('arepa') || low.includes('arroz') || low.includes('pan') || low.includes('papa') || low.includes('maduro') || low.includes('bollo') || low.includes('galleta') || low.includes('envuelto') || low.includes('pasta') || low.includes('fideos')) && base.cereal === '—') {
        base.cereal = p.replace(/^cereal acompañante:\s*/i, '').trim();
      } else if ((low.includes('fruta') || low.includes('mango') || low.includes('mandarina') || low.includes('pera') || low.includes('banano') || low.includes('melón') || low.includes('manzana') || low.includes('granadilla') || low.includes('papaya') || low.includes('guayaba') || low.includes('piña')) && base.fruta === '—') {
        base.fruta = p.replace(/^fruta:\s*/i, '').trim();
      } else if (low.includes('agua') && base.agua === '—') {
        base.agua = p.replace(/^agua:\s*/i, '').trim();
      }
    }

    return base;
  }

  limpiarNombrePlato(nombre: string): string {
    if (!nombre) return '';
    return nombre.replace(/^men[uú]\s*\d+\s*:\s*/i, '').trim();
  }

  private getCatalogo20MenusBasePAE(): {
    numeroMenu: number;
    semana: number;
    nombre_plato: string;
    seccion: string;
    secciones: string[];
    componentes: { bebida_leche: string; proteico: string; cereal: string; fruta: string; agua: string };
    ingredientes: string[];
    pasos: string[];
  }[] {
    return [
      {
        numeroMenu: 1, semana: 1, seccion: 'Desayuno',
        secciones: ['Desayuno'],
        nombre_plato: 'Pericos con arroz',
        componentes: { bebida_leche: 'Refresco de avena', proteico: 'Huevos pericos', cereal: 'Arroz blanco', fruta: '—', agua: 'Agua potable' },
        ingredientes: ['Avena', 'Leche líquida', 'Azúcar', 'Huevos', 'Tomate', 'Cebolla', 'Arroz', 'Ajo', 'Aceite vegetal', 'Sal', 'Agua potable'],
        pasos: ['Preparar el refresco de avena con leche líquida y azúcar.', 'Elaborar los huevos pericos bien cocidos con tomate y cebolla.', 'Cocinar el arroz blanco con ajo y sal, servir con agua potable.']
      },
      {
        numeroMenu: 2, semana: 1, seccion: 'Almuerzo',
        secciones: ['Almuerzo'],
        nombre_plato: 'Pollo en salsa blanca con pasta',
        componentes: { bebida_leche: 'Jugo de fruta en leche', proteico: 'Pollo en salsa blanca', cereal: 'Pasta', fruta: '—', agua: '—' },
        ingredientes: ['Leche líquida', 'Azúcar', 'Mango', 'Pollo', 'Harina de trigo', 'Mantequilla', 'Pasta', 'Sal', 'Agua potable'],
        pasos: ['Licuar el jugo de fruta en leche líquida con azúcar.', 'Cocinar el pollo y preparar en salsa blanca suave.', 'Cocinar la pasta al dente y servir caliente.']
      },
      {
        numeroMenu: 3, semana: 1, seccion: 'Desayuno',
        secciones: ['Desayuno', 'Merienda'],
        nombre_plato: 'Arepa con chocolate',
        componentes: { bebida_leche: 'Chocolate en leche', proteico: '—', cereal: 'Arepa de maíz', fruta: 'Banano', agua: '—' },
        ingredientes: ['Chocolate', 'Leche líquida', 'Azúcar', 'Harina de maíz', 'Mantequilla', 'Sal', 'Banano'],
        pasos: ['Preparar el chocolate en leche líquida caliente con azúcar.', 'Asar la arepa de maíz en plancha limpia.', 'Lavar y entregar el banano para el servicio.']
      },
      {
        numeroMenu: 4, semana: 1, seccion: 'Almuerzo',
        secciones: ['Almuerzo'],
        nombre_plato: 'Lentejas con arroz',
        componentes: { bebida_leche: 'Jugo de fruta en leche', proteico: 'Lentejas con papa guisada', cereal: 'Arroz blanco', fruta: '—', agua: '—' },
        ingredientes: ['Leche líquida', 'Azúcar', 'Mango', 'Lentejas', 'Papa', 'Tomate', 'Cebolla', 'Ajo', 'Arroz', 'Aceite vegetal', 'Sal', 'Agua potable'],
        pasos: ['Preparar el jugo de fruta en leche líquida.', 'Cocinar las lentejas guisadas con papa, tomate y cebolla.', 'Preparar el arroz blanco con ajo y servir.']
      },
      {
        numeroMenu: 5, semana: 1, seccion: 'Desayuno',
        secciones: ['Desayuno'],
        nombre_plato: 'Torta de huevo con arroz',
        componentes: { bebida_leche: 'Bebida dulce en leche', proteico: 'Torta de huevo', cereal: 'Arroz blanco', fruta: '—', agua: '—' },
        ingredientes: ['Leche líquida', 'Azúcar', 'Huevos', 'Tomate', 'Cebolla', 'Arroz', 'Ajo', 'Aceite vegetal', 'Sal', 'Agua potable'],
        pasos: ['Preparar la bebida dulce en leche líquida con azúcar.', 'Cocinar completamente la torta de huevo con tomate y cebolla.', 'Acompañar con arroz blanco recién hecho con ajo y sal.']
      },
      {
        numeroMenu: 6, semana: 2, seccion: 'Almuerzo',
        secciones: ['Almuerzo'],
        nombre_plato: 'Carne guisada con arroz',
        componentes: { bebida_leche: 'Refresco de avena', proteico: 'Carne de res guisada', cereal: 'Arroz blanco', fruta: '—', agua: '—' },
        ingredientes: ['Avena', 'Leche líquida', 'Azúcar', 'Carne de res', 'Tomate', 'Cebolla', 'Pimentón', 'Ajo', 'Arroz', 'Aceite vegetal', 'Sal', 'Agua potable'],
        pasos: ['Preparar el refresco de avena en leche líquida con azúcar.', 'Guisar la carne de res con tomate, cebolla y pimentón hasta que esté blanda.', 'Servir acompañada de arroz blanco con ajo.']
      },
      {
        numeroMenu: 7, semana: 2, seccion: 'Merienda',
        secciones: ['Merienda', 'Desayuno'],
        nombre_plato: 'Hojaldras con chocolate',
        componentes: { bebida_leche: 'Chocolate en leche', proteico: '—', cereal: 'Hojaldras', fruta: 'Papaya', agua: 'Agua potable' },
        ingredientes: ['Chocolate', 'Leche líquida', 'Azúcar', 'Harina de trigo', 'Polvo de hornear', 'Aceite vegetal', 'Sal', 'Papaya', 'Agua potable'],
        pasos: ['Preparar el chocolate en leche líquida caliente.', 'Elaborar y freír las hojaldras hasta dorar.', 'Porcionar la papaya limpia y entregar con agua potable.']
      },
      {
        numeroMenu: 8, semana: 2, seccion: 'Almuerzo',
        secciones: ['Almuerzo'],
        nombre_plato: 'Frijoles guisados con arroz',
        componentes: { bebida_leche: 'Bebida dulce en leche', proteico: 'Frijoles guisados con papa', cereal: 'Arroz con fideos', fruta: '—', agua: '—' },
        ingredientes: ['Leche líquida', 'Azúcar', 'Frijoles', 'Papa', 'Tomate', 'Cebolla', 'Ajo', 'Arroz', 'Pasta', 'Aceite vegetal', 'Sal', 'Agua potable'],
        pasos: ['Preparar la bebida dulce en leche líquida con azúcar.', 'Cocinar los frijoles guisados con papa.', 'Preparar el arroz con fideos dorados y servir.']
      },
      {
        numeroMenu: 9, semana: 2, seccion: 'Merienda',
        secciones: ['Merienda', 'Desayuno'],
        nombre_plato: 'Galleta cuca con leche',
        componentes: { bebida_leche: 'Leche líquida', proteico: 'Galleta', cereal: 'Maní salado', fruta: 'Mango', agua: '—' },
        ingredientes: ['Leche líquida', 'Galleta', 'Maní salado', 'Mango'],
        pasos: ['Servir la porción de leche líquida.', 'Acompañar con galleta y maní salado.', 'Entregar con mango lavado y porcionado.']
      },
      {
        numeroMenu: 10, semana: 2, seccion: 'Desayuno',
        secciones: ['Desayuno'],
        nombre_plato: 'Huevos revueltos con arroz',
        componentes: { bebida_leche: 'Jugo de fruta en leche', proteico: 'Huevos revueltos', cereal: 'Arroz blanco', fruta: '—', agua: '—' },
        ingredientes: ['Leche líquida', 'Azúcar', 'Mango', 'Huevos', 'Arroz', 'Ajo', 'Aceite vegetal', 'Sal', 'Agua potable'],
        pasos: ['Preparar el jugo de fruta en leche líquida.', 'Cocinar los huevos revueltos bien cocidos en sartén caliente.', 'Servir con arroz blanco recién hecho con ajo y sal.']
      },
      {
        numeroMenu: 11, semana: 3, seccion: 'Almuerzo',
        secciones: ['Almuerzo'],
        nombre_plato: 'Pollo guisado con arroz',
        componentes: { bebida_leche: 'Refresco de avena', proteico: 'Pollo guisado', cereal: 'Arroz blanco', fruta: '—', agua: '—' },
        ingredientes: ['Avena', 'Leche líquida', 'Azúcar', 'Pollo', 'Tomate', 'Cebolla', 'Pimentón', 'Ajo', 'Papa', 'Arroz', 'Aceite vegetal', 'Sal', 'Agua potable'],
        pasos: ['Preparar el refresco de avena en leche líquida con azúcar.', 'Cocinar el pollo guisado con tomate, cebolla, pimentón y papa.', 'Servir con arroz blanco con ajo.']
      },
      {
        numeroMenu: 12, semana: 3, seccion: 'Merienda',
        secciones: ['Merienda', 'Desayuno'],
        nombre_plato: 'Torta pastel con yogurt',
        componentes: { bebida_leche: 'Yogurt', proteico: '—', cereal: 'Torta pastel', fruta: 'Manzana', agua: '—' },
        ingredientes: ['Yogurt', 'Harina de trigo', 'Huevos', 'Azúcar', 'Mantequilla', 'Polvo de hornear', 'Leche líquida', 'Manzana'],
        pasos: ['Servir el yogurt frío.', 'Entregar con porción de torta pastel.', 'Acompañar con manzana lavada y desinfectada.']
      },
      {
        numeroMenu: 13, semana: 3, seccion: 'Almuerzo',
        secciones: ['Almuerzo'],
        nombre_plato: 'Arroz con cerdo y verduras',
        componentes: { bebida_leche: 'Jugo de fruta en leche', proteico: 'Arroz con carne de cerdo y verduras', cereal: 'Arroz con carne de cerdo y verduras', fruta: '—', agua: 'Agua potable' },
        ingredientes: ['Leche líquida', 'Azúcar', 'Mango', 'Carne de cerdo', 'Arroz', 'Zanahoria', 'Pimentón', 'Ajo', 'Aceite vegetal', 'Sal', 'Agua potable'],
        pasos: ['Preparar el jugo de fruta en leche líquida.', 'Cocinar la carne de cerdo salteada con verduras e integrar con el arroz.', 'Servir con agua potable.']
      },
      {
        numeroMenu: 14, semana: 4, seccion: 'Merienda',
        secciones: ['Merienda', 'Desayuno'],
        nombre_plato: 'Arroz con leche y galletas',
        componentes: { bebida_leche: 'Arroz con leche y canela', proteico: '—', cereal: 'Galleta tipo crackers', fruta: 'Papaya', agua: 'Agua potable' },
        ingredientes: ['Arroz', 'Leche líquida', 'Azúcar', 'Canela', 'Galleta tipo crackers', 'Papaya', 'Agua potable'],
        pasos: ['Preparar el arroz con leche líquida, azúcar y canela.', 'Acompañar con galleta tipo crackers.', 'Entregar con porción de papaya fresca y agua potable.']
      },
      {
        numeroMenu: 15, semana: 4, seccion: 'Almuerzo',
        secciones: ['Almuerzo'],
        nombre_plato: 'Pollo con verduras y papas',
        componentes: { bebida_leche: 'Refresco de avena', proteico: 'Pollo en julianas con verduras', cereal: 'Papas en casco', fruta: '—', agua: '—' },
        ingredientes: ['Avena', 'Leche líquida', 'Azúcar', 'Pollo', 'Zanahoria', 'Pimentón', 'Cebolla', 'Papa', 'Aceite vegetal', 'Sal', 'Agua potable'],
        pasos: ['Preparar el refresco de avena en leche líquida con azúcar.', 'Saltear y cocinar el pollo en julianas con verduras.', 'Asar las papas en casco y servir.']
      }
    ];
  }

  // ============================================================
  // CONFIGURACIÓN DE MOMENTOS (SECCIONES) POR SEDE (100% DESDE CONTRATO)
  // ============================================================

  private normalizarNombreMomento(idSec?: number, nomSec?: string): string | null {
    const n = (nomSec || '').toLowerCase().trim();
    if (idSec === 1 || n.includes('desayun')) return 'Desayuno';
    if (idSec === 2 || n.includes('almuerz')) return 'Almuerzo';
    if (idSec === 3 || n.includes('meriend') || n.includes('refrigerio')) return 'Merienda';
    return null;
  }

  private cargarMomentosRealesDesdeContrato(): void {
    const mapa: Record<number, string[]> = {};
    const ordenados = [...(this.contratos || [])].sort((a, b) => {
      const aAct = String(a.estado || '').toLowerCase() === 'activo' ? 1 : 0;
      const bAct = String(b.estado || '').toLowerCase() === 'activo' ? 1 : 0;
      if (aAct !== bAct) return bAct - aAct;
      return Number(b.id_contrato || b.id || 0) - Number(a.id_contrato || a.id || 0);
    });

    const idsContratosRelevantes = Array.from(new Set(
      ordenados.map(c => Number(c.id_contrato || c.id || 0)).filter(id => id > 0)
    ));

    // 1. Revisar distribuciones guardadas localmente del contrato (si existen)
    for (const idC of idsContratosRelevantes) {
      try {
        const rawDist = localStorage.getItem(`sirae_distribucion_contrato_${idC}`);
        if (!rawDist) continue;
        const dist = JSON.parse(rawDist);
        if (Array.isArray(dist?.sedes)) {
          for (const s of dist.sedes) {
            const idS = Number(s.id_sede || s.id || 0);
            if (!idS || mapa[idS]?.length) continue;
            const secs: string[] = [];
            if (Array.isArray(s.secciones_ids)) {
              for (const secId of s.secciones_ids) {
                const nom = this.normalizarNombreMomento(Number(secId), this.getNombreSeccion(Number(secId)));
                if (nom && !secs.includes(nom)) secs.push(nom);
              }
            }
            if (secs.length > 0) mapa[idS] = secs;
          }
        }
      } catch (_) { }
    }

    this.momentosPorSedeContrato = { ...mapa };

    // 2. Consultar en tiempo real /contratos/{id}/distribucion/ y /sedes/{id}/configuracion/
    const instSedesIds = new Set(this.sedesInstitucion.map(s => Number(s.id_sede || s.id || 0)).filter(Boolean));
    const contratosDeInst = ordenados.filter(c => {
      const cInst = typeof c.id_institucion === 'object' ? (c.id_institucion?.id_institucion || c.id_institucion?.id) : c.id_institucion;
      const cSede = typeof c.id_sede === 'object' ? (c.id_sede?.id_sede || c.id_sede?.id) : c.id_sede;
      return (cSede && instSedesIds.has(Number(cSede))) ||
        this.sedesInstitucion.some(s => {
          const sInst = typeof s.id_institucion === 'object' ? (s.id_institucion?.id_institucion || s.id_institucion?.id) : s.id_institucion;
          return Number(sInst) === Number(cInst);
        });
    });

    const contratosAConsultar = (contratosDeInst.length > 0 ? contratosDeInst : ordenados).slice(0, 3);
    const bgHeaders = { headers: { 'X-Skip-Loader': 'true' } };
    const distRequests = contratosAConsultar.map(c => {
      const idC = Number(c.id_contrato || c.id);
      return this.http.get<any>(`${this.apiUrl}/contratos/${idC}/distribucion/`, bgHeaders).pipe(catchError(() => of(null)));
    });
    const sedesConfigRequests = (this.esSuperAdmin || this.esAdministrador)
      ? this.sedesInstitucion.map(s => {
        const idS = Number(s.id_sede || s.id);
        return this.http.get<any>(`${this.apiUrl}/sedes/${idS}/configuracion/`, bgHeaders).pipe(catchError(() => of(null)));
      })
      : [];

    forkJoin({
      dists: distRequests.length > 0 ? forkJoin(distRequests) : of([]),
      configs: sedesConfigRequests.length > 0 ? forkJoin(sedesConfigRequests) : of([])
    }).subscribe(({ dists, configs }) => {
      const nuevoMapa: Record<number, string[]> = { ...this.momentosPorSedeContrato };

      // A) Secciones explícitas desde /contratos/{id}/distribucion/
      for (const dist of (dists as any[])) {
        if (!dist || !Array.isArray(dist.sedes)) continue;
        for (const s of dist.sedes) {
          const idS = Number(s.id_sede || s.id || 0);
          if (!idS) continue;
          const secs: string[] = [];
          if (Array.isArray(s.secciones_ids)) {
            for (const secId of s.secciones_ids) {
              const nom = this.normalizarNombreMomento(Number(secId), this.getNombreSeccion(Number(secId)));
              if (nom && !secs.includes(nom)) secs.push(nom);
            }
          }
          if (Array.isArray(s.secciones)) {
            for (const sec of s.secciones) {
              const sid = typeof sec === 'object' ? Number(sec.id_seccion || sec.id || 0) : Number(sec);
              const snom = typeof sec === 'object' ? (sec.nombre_seccion || sec.nombre) : String(sec);
              const nom = this.normalizarNombreMomento(sid || undefined, snom);
              if (nom && !secs.includes(nom)) secs.push(nom);
            }
          }
          if (secs.length > 0) {
            nuevoMapa[idS] = secs;
          }
        }
      }

      // B) Si la distribución no trajo secciones_ids por sede, revisar /sedes/{id}/configuracion/
      (configs as any[]).forEach((conf, idx) => {
        const s = this.sedesInstitucion[idx];
        const idS = Number(s?.id_sede || s?.id || 0);
        if (!idS || (nuevoMapa[idS] && nuevoMapa[idS].length > 0)) return;
        const secs: string[] = [];
        if (conf && Array.isArray(conf.jornadas)) {
          for (const j of conf.jornadas) {
            if (!j.habilitada && !(Number(j.cupos || 0) > 0) && !(Array.isArray(j.secciones) && j.secciones.length > 0)) continue;
            for (const sec of (j.secciones || [])) {
              const sid = Number(sec.id_seccion || sec.id || 0);
              const snom = sec.nombre_seccion || sec.nombre || '';
              const nom = this.normalizarNombreMomento(sid || undefined, snom);
              if (nom && !secs.includes(nom)) secs.push(nom);
            }
          }
        }
        if (secs.length > 0) {
          nuevoMapa[idS] = secs;
        }
      });

      // C) Si /sedes/{id}/configuracion/ no está autorizado para Supervisor o no trajo secciones,
      // cruzar contratosSeccionesMenu del contrato con las jornadas habilitadas de cada sede en /distribucion/
      for (let dIdx = 0; dIdx < (dists as any[]).length; dIdx++) {
        const dist = (dists as any[])[dIdx];
        const idContratoDist = Number(dist?.id_contrato || contratosAConsultar[dIdx]?.id_contrato || contratosAConsultar[dIdx]?.id || 0);
        if (!dist || !Array.isArray(dist.sedes)) continue;

        const relsContrato = (this.contratosSeccionesMenu || []).filter(rel => {
          const relCId = typeof rel.id_contrato === 'object'
            ? (rel.id_contrato?.id_contrato || rel.id_contrato?.id)
            : rel.id_contrato;
          return !idContratoDist || Number(relCId) === idContratoDist;
        });

        for (const s of dist.sedes) {
          const idS = Number(s.id_sede || s.id || 0);
          if (!idS || (nuevoMapa[idS] && nuevoMapa[idS].length > 0)) continue;

          const jNombres = Array.isArray(s.jornadas) ? s.jornadas.map((j: any) => String(j).toLowerCase()) : [];
          const tieneManana = Boolean(s.jornada_manana) || jNombres.some((j: string) => j.includes('mañan') || j.includes('manan'));
          const tieneTarde = Boolean(s.jornada_tarde) || jNombres.some((j: string) => j.includes('tard'));

          const secs: string[] = [];
          for (const r of relsContrato) {
            const secId = typeof r.id_seccion === 'object'
              ? (r.id_seccion?.id_seccion || r.id_seccion?.id)
              : r.id_seccion;
            const secNomObj = typeof r.id_seccion === 'object'
              ? (r.id_seccion?.nombre_seccion || r.id_seccion?.nombre)
              : (r.nombre_seccion || this.getNombreSeccion(Number(secId)));
            const nom = this.normalizarNombreMomento(Number(secId), secNomObj);
            if (!nom) continue;

            const esManana = nom === 'Desayuno';
            const esTarde = nom === 'Almuerzo' || nom === 'Merienda';
            const coincide = (!tieneManana && !tieneTarde) || (tieneManana && esManana) || (tieneTarde && esTarde);
            if (coincide && !secs.includes(nom)) {
              secs.push(nom);
            }
          }

          if (secs.length === 0) {
            if (tieneManana) secs.push('Desayuno');
            if (tieneTarde) secs.push('Almuerzo');
          }
          if (secs.length > 0) {
            nuevoMapa[idS] = secs;
          }
        }
      }

      this.momentosPorSedeContrato = nuevoMapa;
      this.cdr.detectChanges();
    });
  }

  obtenerMomentosDeSede(idSede: number | null): string[] {
    if (!idSede) return [];
    const delContrato = this.momentosPorSedeContrato[Number(idSede)];
    if (delContrato && delContrato.length > 0) {
      return delContrato;
    }

    // Fallback al contrato directo de la sede o contratosSeccionesMenu (sin datos quemados)
    const contratosSede = (this.contratos || []).filter(c => {
      const cSede = typeof c.id_sede === 'object' ? (c.id_sede?.id_sede || c.id_sede?.id) : c.id_sede;
      return Number(cSede) === Number(idSede);
    });

    if (contratosSede.length > 0) {
      const idsContratos = contratosSede.map(c => Number(c.id_contrato || c.id));
      const rels = (this.contratosSeccionesMenu || []).filter(rel => {
        const relContratoId = typeof rel.id_contrato === 'object'
          ? (rel.id_contrato?.id_contrato || rel.id_contrato?.id)
          : rel.id_contrato;
        return idsContratos.includes(Number(relContratoId));
      });

      const momentosContrato: string[] = [];
      for (const r of rels) {
        const secId = typeof r.id_seccion === 'object'
          ? (r.id_seccion?.id_seccion || r.id_seccion?.id)
          : r.id_seccion;
        const secNom = this.normalizarNombreMomento(Number(secId), this.getNombreSeccion(Number(secId)));
        if (secNom && !momentosContrato.includes(secNom)) {
          momentosContrato.push(secNom);
        }
      }
      if (momentosContrato.length > 0) {
        return momentosContrato;
      }
    }

    return [];
  }

  obtenerOpcionesFiltroMomentoSede(idSede: number | null): string[] {
    const permitidos = this.obtenerMomentosDeSede(idSede);
    return ['TODAS', ...permitidos];
  }

  sedeManejaMomento(idSede: number | null, momento: string): boolean {
    return this.obtenerMomentosDeSede(idSede).includes(momento);
  }

  toggleMomentoEnSede(idSede: number | null, momento: string): void {
    if (!idSede) return;
    const momentosActuales = [...this.obtenerMomentosDeSede(idSede)];
    const idx = momentosActuales.indexOf(momento);
    if (idx >= 0) {
      if (momentosActuales.length <= 1) {
        this.sweetAlert.warning('Momento requerido', 'La sede debe manejar al menos un momento de menú (ej. Desayuno).');
        return;
      }
      momentosActuales.splice(idx, 1);
    } else {
      momentosActuales.push(momento);
    }

    try {
      const raw = localStorage.getItem(this.STORAGE_SEDES_MOMENTOS_KEY);
      const mapa = raw ? JSON.parse(raw) : {};
      mapa[String(idSede)] = momentosActuales;
      localStorage.setItem(this.STORAGE_SEDES_MOMENTOS_KEY, JSON.stringify(mapa));
      this.sweetAlert.success(
        'Modalidad de Sede Actualizada',
        `Esta sede ahora atenderá: ${momentosActuales.join(', ')}.`
      );
      this.cdr.detectChanges();
    } catch (e) {
      console.error('Error al guardar momentos de la sede:', e);
    }
  }

  // ============================================================
  // CATÁLOGO DE PLATOS Y RECETAS PAE (SUPERVISOR Y COCINA)
  // ============================================================
  private normalizarTextoComp(t: any): string {
    return (t || '')
      .toString()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '')
      .trim();
  }

  private obtenerFirmaComponentesPlato(comp: any): string {
    if (!comp) return '';
    const b = this.normalizarTextoComp(comp.bebida_leche);
    const p = this.normalizarTextoComp(comp.proteico);
    const c = this.normalizarTextoComp(comp.cereal);
    const f = this.normalizarTextoComp(comp.fruta);
    const contenido = [b, p, c, f].filter(x => x && x !== '' && x !== '—');
    if (contenido.length === 0) return '';
    return `${b}|${p}|${c}|${f}`;
  }

  private obtenerClaveCanonicaPlato(nombre: string): string {
    const norm = (nombre || '')
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .trim();

    if (norm.includes('frijol')) return 'frijoles_guisados_arroz';
    if (norm.includes('perico')) return 'pericos_con_arroz';
    if (norm.includes('torta de huevo')) return 'torta_huevo_arroz';
    if (norm.includes('lenteja')) return 'lentejas_con_arroz';
    if (norm.includes('pollo') && (norm.includes('salsa blanca') || norm.includes('pasta'))) return 'pollo_salsa_blanca_pasta';
    if (norm.includes('pollo') && norm.includes('guisado')) return 'pollo_guisado_arroz';
    if (norm.includes('pollo') && (norm.includes('verdura') || norm.includes('papa'))) return 'pollo_verduras_papas';
    if (norm.includes('carne') && norm.includes('guisada')) return 'carne_guisada_arroz';
    if (norm.includes('arepa') && norm.includes('chocolate')) return 'arepa_con_chocolate';
    if (norm.includes('hojaldra')) return 'hojaldras_con_chocolate';
    if (norm.includes('cuca')) return 'galleta_cuca_leche';
    if (norm.includes('revuelto')) return 'huevos_revueltos_arroz';
    if (norm.includes('pastel') || norm.includes('yogurt')) return 'torta_pastel_yogurt';
    if (norm.includes('cerdo')) return 'arroz_cerdo_verduras';
    if (norm.includes('arroz con leche')) return 'arroz_leche_galletas';

    return norm.replace(/[^a-z0-9]/g, '');
  }

  cargarCatalogoBasePlatos(): void {
    // 1. Limpiar versiones anteriores del almacenamiento local para que no persistan duplicados ni momentos desactualizados
    try {
      localStorage.removeItem('sirae_platos_catalogo_personalizados_v1');
      localStorage.removeItem('sirae_platos_catalogo_personalizados_v2');
      localStorage.removeItem('sirae_platos_catalogo_personalizados_v3');
      localStorage.removeItem('sirae_platos_catalogo_personalizados_v4');
      localStorage.removeItem('sirae_platos_catalogo_personalizados_v5');
      localStorage.removeItem('sirae_catalogo_componentes_pae_v1');
      localStorage.removeItem('sirae_catalogo_platos_pae_estipulados_v1');
    } catch { }

    const baseMenus = this.getCatalogo20MenusBasePAE();
    const baseMap = new Map<string, any>();
    for (const b of baseMenus) {
      const k = this.obtenerClaveCanonicaPlato(b.nombre_plato);
      if (k) baseMap.set(k, b);
    }

    let personalizados: any[] = [];
    try {
      const raw = localStorage.getItem(this.STORAGE_PLATOS_CATALOGO_KEY);
      personalizados = raw ? JSON.parse(raw) : [];
    } catch {
      personalizados = [];
    }

    const mapa = new Map<string, any>();
    const componentesRegistrados = new Set<string>();

    const registrarPlatoUnico = (item: any) => {
      if (!item || !item.nombre_plato) return;
      item.nombre_plato = this.limpiarNombrePlato(item.nombre_plato);
      const claveCanon = this.obtenerClaveCanonicaPlato(item.nombre_plato);
      if (!claveCanon || mapa.has(claveCanon)) return;

      const firma = this.obtenerFirmaComponentesPlato(item.componentes);
      // Evitar registrar platos que tengan exactamente los mismos componentes
      if (firma && componentesRegistrados.has(firma)) {
        return;
      }
      if (firma) {
        componentesRegistrados.add(firma);
      }
      mapa.set(claveCanon, item);
    };

    let eliminados: string[] = [];
    try {
      const rawEl = localStorage.getItem('sirae_platos_eliminados_v1');
      eliminados = rawEl ? JSON.parse(rawEl) : [];
    } catch {
      eliminados = [];
    }

    // 1. Platos base oficiales del PAE (con sus secciones canónicas actualizadas)
    for (const b of baseMenus) {
      const k = this.obtenerClaveCanonicaPlato(b.nombre_plato);
      if (k && eliminados.includes(k)) continue;
      registrarPlatoUnico(b);
    }

    // 2. Platos personalizados o editados previamente por el usuario
    for (const pers of personalizados) {
      if (!pers || !pers.nombre_plato) continue;
      const k = this.obtenerClaveCanonicaPlato(pers.nombre_plato);
      if (!k) continue;

      if (baseMap.has(k)) {
        // Es un plato base que el usuario configuró o editó:
        // Preservamos sus componentes editados, ingredientes y pasos personalizados
        const base = baseMap.get(k);
        const platoActualizado = {
          ...base,
          ...pers,
          secciones: pers.secciones && pers.secciones.length > 0 && pers.secciones.length < 3
            ? pers.secciones
            : base.secciones,
          seccion: base.seccion,
          componentes: pers.componentes || base.componentes,
          componentes_estructurados: pers.componentes_estructurados || base.componentes_estructurados
        };
        mapa.set(k, platoActualizado);
      } else {
        // Plato totalmente nuevo creado por el usuario
        registrarPlatoUnico(pers);
      }
    }

    // 3. Platos traídos del backend
    for (const p of this.platos || []) {
      const secNom = this.getNombreSeccion(p.id_seccion);
      const secs = secNom && secNom !== 'Desconocida' ? [secNom] : ['Desayuno', 'Almuerzo'];
      const platoObj = {
        id_plato: p.id_plato,
        numeroMenu: p.id_plato,
        nombre_plato: this.limpiarNombrePlato(p.nombre_plato),
        secciones: secs,
        seccion: secs[0],
        componentes: this.extraerComponentesDesdePlato(p.nombre_plato, p.componente, p),
        ingredientes: (p.receta_componentes || []).map((rc: any) => rc.nombre_ingrediente).filter(Boolean),
        pasos: (p.pasos_preparacion || []).map((ps: any) => ps.descripcion_paso).filter(Boolean),
        origen: 'PAE_ESTIPULADO'
      };
      registrarPlatoUnico(platoObj);
    }

    this.platosEstipuladosPAE = Array.from(mapa.values());
    this.guardarEstadoCatalogoPlatos();
    this.cdr.detectChanges();
  }

  private guardarEstadoCatalogoPlatos(): void {
    try {
      localStorage.setItem(this.STORAGE_PLATOS_CATALOGO_KEY, JSON.stringify(this.platosEstipuladosPAE));
    } catch (e) {
      console.error('Error guardando catálogo de platos:', e);
    }
  }

  get catalogoPlatosVista(): any[] {
    const mapaUnicos = new Map<string, any>();
    const baseMenus = this.getCatalogo20MenusBasePAE();
    const baseMap = new Map<string, any>();
    for (const b of baseMenus) {
      const k = this.obtenerClaveCanonicaPlato(b.nombre_plato);
      if (k) baseMap.set(k, b);
    }

    const fuentesPlatos = [
      ...(this.platosEstipuladosPAE || []),
      ...(this.platos || []).map(p => ({
        ...p,
        nombre_plato: p.nombre_plato || p.nombre || '',
        secciones: p.secciones || (p.seccion ? [p.seccion] : (p.id_seccion === 1 ? ['Desayuno'] : (p.id_seccion === 3 ? ['Merienda'] : ['Desayuno', 'Almuerzo', 'Merienda'])))
      })),
      ...baseMenus
    ];

    for (const p of fuentesPlatos) {
      const nombreLimpio = this.limpiarNombrePlato(p.nombre_plato);
      if (!nombreLimpio) continue;

      const claveCanon = this.obtenerClaveCanonicaPlato(nombreLimpio);
      if (mapaUnicos.has(claveCanon)) continue;

      const baseMatch = baseMap.get(claveCanon);
      const secRaw = baseMatch
        ? [...baseMatch.secciones]
        : (p.secciones && p.secciones.length > 0
          ? p.secciones
          : (p.seccion ? [p.seccion] : ['Desayuno', 'Almuerzo', 'Merienda']));

      mapaUnicos.set(claveCanon, {
        ...p,
        nombre_plato: nombreLimpio,
        secciones: secRaw
      });
    }

    let lista = Array.from(mapaUnicos.values());

    if (this.filtroMomentoPlatos && this.filtroMomentoPlatos !== 'TODAS') {
      if (this.filtroMomentoPlatos === 'SEDE_ACTIVA') {
        const momentosSede = this.obtenerMomentosDeSede(this.sedeSeleccionadaId);
        lista = lista.filter(p =>
          (p.secciones || []).some((s: string) => momentosSede.includes(s))
        );
      } else {
        lista = lista.filter(p =>
          (p.secciones || []).some((s: string) => s.toLowerCase() === this.filtroMomentoPlatos.toLowerCase())
        );
      }
    }

    if (this.busquedaPlatos && this.busquedaPlatos.trim()) {
      const q = this.busquedaPlatos.trim().toLowerCase();
      lista = lista.filter(p => (p.nombre_plato || '').toLowerCase().includes(q));
    }

    return lista;
  }

  crearComponenteVacio(tipo: string = 'Alimento proteico', nombre: string = ''): ComponentePlatoReceta {
    return {
      id_temporal: 'comp_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      tipo_componente: tipo,
      nombre_componente: nombre,
      ingredientes: [],
      pasos: [{ numero_paso: 1, descripcion_paso: '' }],
      ingredienteTempId: null,
      observacionTemp: ''
    };
  }

  obtenerMenuBasePorNombre(nombrePlato: string): any {
    const k = this.obtenerClaveCanonicaPlato(nombrePlato);
    if (!k) return null;
    const baseMenus = this.getCatalogo20MenusBasePAE();
    return baseMenus.find(b => this.obtenerClaveCanonicaPlato(b.nombre_plato) === k) || null;
  }

  crearComponentesDesdeMenuPAE(menuBase: any): ComponentePlatoReceta[] {
    const comps: ComponentePlatoReceta[] = [];
    let contador = 1;

    // Si el objeto recibido no trae componentes completos, buscar en la minuta oficial PAE
    const canon = this.obtenerMenuBasePorNombre(menuBase?.nombre_plato);
    const fuente = canon || menuBase;

    const agregarComp = (tipo: string, nombre: string, defaultIngs: string[] = [], defaultPasos: string[] = []) => {
      if (!nombre || nombre === '—') return;
      const baseReceta = this.buscarComponenteEnCatalogo(nombre) || CATALOGO_PREPARACIONES_PAE[(nombre || '').trim().toLowerCase()];
      if (baseReceta && (baseReceta.ingredientes?.length > 0 || baseReceta.pasos?.length > 0)) {
        comps.push({
          id_temporal: 'comp_' + Date.now() + '_' + (contador++),
          tipo_componente: baseReceta.tipo_componente || tipo,
          nombre_componente: baseReceta.nombre_componente || nombre,
          ingredientes: (baseReceta.ingredientes || []).map(i => ({ ...i })),
          pasos: (baseReceta.pasos || []).map((p, idx) => ({ numero_paso: idx + 1, descripcion_paso: p.descripcion_paso })),
          ingredienteTempId: null,
          observacionTemp: ''
        });
        return;
      }
      comps.push({
        id_temporal: 'comp_' + Date.now() + '_' + (contador++),
        tipo_componente: tipo,
        nombre_componente: nombre,
        ingredientes: defaultIngs.map((ing, idx) => ({
          id_ingrediente: idx + 1,
          nombre_ingrediente: ing,
          unidad: 'g',
          observacion: ''
        })),
        pasos: defaultPasos.length > 0
          ? defaultPasos.map((p, idx) => ({ numero_paso: idx + 1, descripcion_paso: p }))
          : [{ numero_paso: 1, descripcion_paso: `Preparar ${nombre} según guía PAE.` }],
        ingredienteTempId: null,
        observacionTemp: ''
      });
    };

    if (fuente.componentes) {
      if (fuente.componentes.bebida_leche && fuente.componentes.bebida_leche !== '—') {
        agregarComp('Bebida con leche', fuente.componentes.bebida_leche);
      }

      if (fuente.componentes.proteico && fuente.componentes.proteico !== '—') {
        agregarComp('Alimento proteico', fuente.componentes.proteico);
      }

      if (fuente.componentes.cereal && fuente.componentes.cereal !== '—') {
        agregarComp('Cereal acompañante', fuente.componentes.cereal);
      }

      if (fuente.componentes.fruta && fuente.componentes.fruta !== '—') {
        agregarComp('Fruta', fuente.componentes.fruta, [fuente.componentes.fruta], ['Lavar, desinfectar y porcionar la fruta fresca.']);
      }

      if (fuente.componentes.agua && fuente.componentes.agua !== '—') {
        agregarComp('Agua', fuente.componentes.agua, ['Agua potable'], ['Servir agua potable fresca en vasos limpios.']);
      }
    }

    if (comps.length === 0) {
      comps.push(this.crearComponenteVacio('Alimento proteico', menuBase.nombre_plato || 'Componente principal'));
    }

    return comps;
  }

  abrirModalRecetaPlato(plato: any): void {
    this.modoEdicionReceta = true;
    this.platoRecetaSeleccionado = plato;

    const baseCanon = this.obtenerMenuBasePorNombre(plato.nombre_plato);
    let compsExistentes: ComponentePlatoReceta[] = [];

    const tieneCompsValidos = Array.isArray(plato.componentes_estructurados) &&
      plato.componentes_estructurados.length > 0 &&
      plato.componentes_estructurados.some((c: any) => c.ingredientes && c.ingredientes.length > 0);

    if (tieneCompsValidos) {
      compsExistentes = JSON.parse(JSON.stringify(plato.componentes_estructurados));
    } else {
      compsExistentes = this.crearComponentesDesdeMenuPAE(baseCanon || plato);
    }

    this.menuRecetaForm = {
      id_plato: plato.id_plato,
      numero_menu: plato.numeroMenu || baseCanon?.numeroMenu,
      nombre_plato: this.limpiarNombrePlato(plato.nombre_plato),
      secciones: (plato.secciones && plato.secciones.length > 0 && plato.secciones.length < 3)
        ? plato.secciones
        : (baseCanon?.secciones || ['Desayuno', 'Almuerzo']),
      componentes: compsExistentes
    };

    this.modalRecetaPlatoAbierto = true;
    this.cdr.detectChanges();
  }

  abrirModalCrearPlato(): void {
    this.modoEdicionReceta = false;
    this.platoRecetaSeleccionado = null;
    const sigNumero = (this.platosEstipuladosPAE?.length || 19) + 1;
    this.menuRecetaForm = {
      numero_menu: sigNumero,
      nombre_plato: '',
      secciones: this.obtenerMomentosDeSede(this.sedeSeleccionadaId),
      componentes: [
        this.crearComponenteVacio('Bebida con leche', ''),
        this.crearComponenteVacio('Alimento proteico', ''),
        this.crearComponenteVacio('Cereal acompañante', '')
      ]
    };
    this.modalRecetaPlatoAbierto = true;
    this.cdr.detectChanges();
  }

  platoAplicaMomento(momento: string): boolean {
    return (this.menuRecetaForm.secciones || []).includes(momento);
  }

  toggleMomentoEnPlatoForm(momento: string): void {
    if (!this.menuRecetaForm.secciones) {
      this.menuRecetaForm.secciones = [];
    }
    const idx = this.menuRecetaForm.secciones.indexOf(momento);
    if (idx >= 0) {
      if (this.menuRecetaForm.secciones.length <= 1) {
        this.sweetAlert.warning('Momento requerido', 'El plato debe pertenecer al menos a una sección o momento.');
        return;
      }
      this.menuRecetaForm.secciones.splice(idx, 1);
    } else {
      this.menuRecetaForm.secciones.push(momento);
    }
    this.menuRecetaForm.secciones = [...this.menuRecetaForm.secciones];
    this.cdr.detectChanges();
  }

  trackByCompId(index: number, comp: ComponentePlatoReceta): string {
    return comp.id_temporal || ('comp_' + index);
  }

  get opcionesComponentesReutilizables(): { id: string; label: string }[] {
    const catalogo = this.obtenerCatalogoComponentesLocal();
    return Object.values(catalogo).map(c => ({
      id: c.nombre_componente,
      label: `${c.nombre_componente} (${c.tipo_componente} • ${c.ingredientes.length} ingr.)`
    }));
  }

  private obtenerCatalogoComponentesLocal(): Record<string, ComponentePlatoReceta> {
    try {
      const raw = localStorage.getItem(this.STORAGE_COMP_CATALOGO_KEY);
      const guardado = raw ? JSON.parse(raw) : {};
      const res: Record<string, ComponentePlatoReceta> = { ...CATALOGO_PREPARACIONES_PAE };
      for (const [k, v] of Object.entries(guardado)) {
        if (v && typeof v === 'object' && Array.isArray((v as any).ingredientes) && (v as any).ingredientes.length > 0) {
          res[k] = v as any;
        }
      }
      return res;
    } catch {
      return { ...CATALOGO_PREPARACIONES_PAE };
    }
  }

  private buscarComponenteEnCatalogo(nombreComponente: string): ComponentePlatoReceta | null {
    const clave = (nombreComponente || '').trim().toLowerCase();
    if (!clave) return null;
    const cat = this.obtenerCatalogoComponentesLocal();
    if (cat[clave]) return cat[clave];
    for (const [k, v] of Object.entries(cat)) {
      if (k === clave || k.includes(clave) || clave.includes(k)) {
        return v;
      }
    }
    return null;
  }

  onNombreComponenteChange(comp: ComponentePlatoReceta): void {
    if (!comp.nombre_componente || comp.ingredientes.length > 0) return;
    const guardado = this.buscarComponenteEnCatalogo(comp.nombre_componente);
    if (guardado && (guardado.ingredientes.length > 0 || guardado.pasos.length > 0)) {
      comp.ingredientes = guardado.ingredientes.map(i => ({ ...i }));
      comp.pasos = guardado.pasos.map((p, idx) => ({
        numero_paso: idx + 1,
        descripcion_paso: p.descripcion_paso
      }));
      this.cdr.detectChanges();
    }
  }

  reutilizarComponenteGuardado(comp: ComponentePlatoReceta, nombreCatalogo: string): void {
    if (!nombreCatalogo) return;
    const guardado = this.buscarComponenteEnCatalogo(nombreCatalogo);
    if (!guardado) return;
    comp.nombre_componente = guardado.nombre_componente;
    comp.tipo_componente = guardado.tipo_componente || comp.tipo_componente;
    comp.ingredientes = guardado.ingredientes.map(i => ({ ...i }));
    comp.pasos = guardado.pasos.length > 0
      ? guardado.pasos.map((p, idx) => ({ numero_paso: idx + 1, descripcion_paso: p.descripcion_paso }))
      : [{ numero_paso: 1, descripcion_paso: '' }];
    this.cdr.detectChanges();
  }

  // ---------- Filas desplegables ----------
  private claveFilaPlato(plato: any): string | number {
    return plato?.id_plato ?? plato?.nombre_plato;
  }

  trackByPlato(index: number, plato: any): string | number {
    return plato?.id_plato ?? plato?.nombre_plato ?? index;
  }

  filaPlatoAbierta(plato: any): boolean {
    return this.filasPlatosAbiertas.has(this.claveFilaPlato(plato));
  }

  toggleFilaPlato(plato: any): void {
    const k = this.claveFilaPlato(plato);
    if (this.filasPlatosAbiertas.has(k)) {
      this.filasPlatosAbiertas.delete(k);
    } else {
      this.filasPlatosAbiertas.add(k);
    }
  }

  momentoMinutaAbierto(mom: string): boolean {
    return !this.momentosMinutaPlegados.has(mom);
  }

  toggleMomentoMinuta(mom: string): void {
    if (this.momentosMinutaPlegados.has(mom)) {
      this.momentosMinutaPlegados.delete(mom);
    } else {
      this.momentosMinutaPlegados.add(mom);
    }
  }

  @HostListener('document:click')
  onDocumentClick(): void {
    if (this.menuAccionAbiertoId !== null) {
      this.menuAccionAbiertoId = null;
    }
  }

  toggleMenuAccion(id: any, event: Event): void {
    event.stopPropagation();
    this.menuAccionAbiertoId = this.menuAccionAbiertoId === id ? null : id;
  }

  cerrarMenuAccion(): void {
    this.menuAccionAbiertoId = null;
  }

  abrirModalVerReceta(plato: any): void {
    this.platoVerReceta = {
      ...plato,
      nombre_plato: this.limpiarNombrePlato(plato.nombre_plato),
      componentes_estructurados: plato.componentes_estructurados && plato.componentes_estructurados.length > 0
        ? plato.componentes_estructurados
        : this.crearComponentesDesdeMenuPAE(plato)
    };
    this.modalVerRecetaAbierto = true;
    this.cdr.detectChanges();
  }

  cerrarModalVerReceta(): void {
    this.modalVerRecetaAbierto = false;
    this.platoVerReceta = null;
    this.cdr.detectChanges();
  }

  eliminarPlato(plato: any, event?: Event): void {
    if (event) event.stopPropagation();
    this.cerrarMenuAccion();

    this.sweetAlert.confirm(
      '¿Eliminar plato?',
      `¿Estás seguro de que deseas eliminar "${plato.nombre_plato}"? Esta acción no se puede deshacer.`
    ).then((result: any) => {
      if (result.isConfirmed) {
        const idx = this.platosEstipuladosPAE.findIndex(p =>
          (plato.id_plato && p.id_plato === plato.id_plato) ||
          p.nombre_plato === plato.nombre_plato
        );
        if (idx >= 0) {
          this.platosEstipuladosPAE.splice(idx, 1);
          this.guardarEstadoCatalogoPlatos();
        }

        const claveCanon = this.obtenerClaveCanonicaPlato(plato.nombre_plato);
        try {
          const rawEl = localStorage.getItem('sirae_platos_eliminados_v1');
          const eliminados: string[] = rawEl ? JSON.parse(rawEl) : [];
          if (claveCanon && !eliminados.includes(claveCanon)) {
            eliminados.push(claveCanon);
            localStorage.setItem('sirae_platos_eliminados_v1', JSON.stringify(eliminados));
          }
        } catch { }

        if (plato.id_plato) {
          this.http.delete(`${this.apiUrl}/platos/${plato.id_plato}/`).pipe(
            catchError(() => of(null))
          ).subscribe();
        }

        this.sweetAlert.success('Plato eliminado', `El plato "${plato.nombre_plato}" ha sido eliminado del sistema.`);
        this.cdr.detectChanges();
      }
    });
  }

  cerrarModalRecetaPlato(): void {
    this.modalRecetaPlatoAbierto = false;
    this.platoRecetaSeleccionado = null;
    this.cdr.detectChanges();
  }

  agregarComponenteAlPlato(): void {
    if (!this.menuRecetaForm) {
      this.menuRecetaForm = { nombre_plato: '', componentes: [] };
    }
    if (!this.menuRecetaForm.componentes) {
      this.menuRecetaForm.componentes = [];
    }
    const nuevoComp = this.crearComponenteVacio('Alimento proteico', '');
    this.menuRecetaForm.componentes = [...this.menuRecetaForm.componentes, nuevoComp];
    this.cdr.detectChanges();
  }

  eliminarComponenteDelPlato(index: number): void {
    if (this.menuRecetaForm.componentes.length <= 1) {
      this.sweetAlert.warning('Mínimo un componente', 'El plato debe tener al menos un componente registrado.');
      return;
    }
    const comps = [...this.menuRecetaForm.componentes];
    comps.splice(index, 1);
    this.menuRecetaForm.componentes = comps;
    this.cdr.detectChanges();
  }

  agregarIngredienteAComponente(comp: ComponentePlatoReceta): void {
    const idIng = Number(comp.ingredienteTempId);
    if (!idIng) {
      this.sweetAlert.warning('Selecciona un ingrediente', 'Elige un ingrediente del inventario para agregarlo a este componente.');
      return;
    }
    if (comp.ingredientes.some(i => Number(i.id_ingrediente) === idIng)) {
      this.sweetAlert.warning('Ingrediente duplicado', 'Este ingrediente ya está incluido en este componente.');
      return;
    }

    const ingOp = this.opcionesIngredientes.find(o => Number(o.id) === idIng);
    comp.ingredientes = [
      ...comp.ingredientes,
      {
        id_ingrediente: idIng,
        nombre_ingrediente: ingOp?.label || `Ingrediente #${idIng}`,
        unidad: '',
        observacion: (comp.observacionTemp || '').trim()
      }
    ];

    comp.ingredienteTempId = null;
    comp.observacionTemp = '';
    this.cdr.detectChanges();
  }

  quitarIngredienteDeComponente(comp: ComponentePlatoReceta, index: number): void {
    const ings = [...comp.ingredientes];
    ings.splice(index, 1);
    comp.ingredientes = ings;
    this.cdr.detectChanges();
  }

  agregarPasoAComponente(comp: ComponentePlatoReceta): void {
    comp.pasos = [
      ...comp.pasos,
      {
        numero_paso: comp.pasos.length + 1,
        descripcion_paso: ''
      }
    ];
    this.cdr.detectChanges();
  }

  quitarPasoDeComponente(comp: ComponentePlatoReceta, index: number): void {
    if (comp.pasos.length <= 1) {
      comp.pasos = [{ numero_paso: 1, descripcion_paso: '' }];
      this.cdr.detectChanges();
      return;
    }
    const pasos = [...comp.pasos];
    pasos.splice(index, 1);
    pasos.forEach((p, idx) => (p.numero_paso = idx + 1));
    comp.pasos = pasos;
    this.cdr.detectChanges();
  }

  moverPasoComponente(comp: ComponentePlatoReceta, index: number, direccion: -1 | 1): void {
    const destino = index + direccion;
    if (destino < 0 || destino >= comp.pasos.length) return;
    const pasos = [...comp.pasos];
    const temp = pasos[index];
    pasos[index] = pasos[destino];
    pasos[destino] = temp;
    pasos.forEach((p, idx) => (p.numero_paso = idx + 1));
    comp.pasos = pasos;
    this.cdr.detectChanges();
  }

  private obtenerIdSeccionDeLista(secciones: string[]): number {
    if (!secciones || secciones.length === 0) return 1;
    if (secciones.includes('Almuerzo')) return 2;
    if (secciones.includes('Merienda')) return 3;
    return 1;
  }

  guardarRecetaPlato(): void {
    const nombre = this.limpiarNombrePlato(this.menuRecetaForm.nombre_plato || '').trim();
    if (!nombre) {
      this.sweetAlert.warning('Nombre requerido', 'Ingresa el nombre del plato.');
      return;
    }
    if (!this.menuRecetaForm.componentes || this.menuRecetaForm.componentes.length === 0) {
      this.sweetAlert.warning('Componentes requeridos', 'Registra al menos un componente para el plato.');
      return;
    }

    this.guardandoReceta = true;

    const compResumenObj: any = {
      bebida_leche: '—',
      proteico: '—',
      cereal: '—',
      fruta: '—',
      agua: 'Agua potable tratada'
    };

    const listaIngredientesTotal: string[] = [];
    const listaPasosTotal: string[] = [];

    for (const c of this.menuRecetaForm.componentes) {
      const tipo = c.tipo_componente;
      const nom = c.nombre_componente || '';
      if (tipo === 'Bebida con leche') compResumenObj.bebida_leche = nom;
      else if (tipo === 'Alimento proteico') compResumenObj.proteico = nom;
      else if (tipo === 'Cereal acompañante') compResumenObj.cereal = nom;
      else if (tipo === 'Fruta') compResumenObj.fruta = nom;
      else if (tipo.includes('Agua') || tipo.includes('Sopa')) compResumenObj.agua = nom;

      for (const ing of c.ingredientes || []) {
        if (ing.nombre_ingrediente && !listaIngredientesTotal.includes(ing.nombre_ingrediente)) {
          listaIngredientesTotal.push(ing.nombre_ingrediente);
        }
      }
      for (const p of c.pasos || []) {
        if (p.descripcion_paso && p.descripcion_paso.trim()) {
          listaPasosTotal.push(`[${nom}] ${p.descripcion_paso.trim()}`);
        }
      }
    }

    const numMenu = this.menuRecetaForm.numero_menu;
    const claveCanon = this.obtenerClaveCanonicaPlato(nombre);
    const claveSel = this.platoRecetaSeleccionado
      ? this.obtenerClaveCanonicaPlato(this.platoRecetaSeleccionado.nombre_plato)
      : '';

    const idx = this.platosEstipuladosPAE.findIndex(p => {
      const c = this.obtenerClaveCanonicaPlato(p.nombre_plato);
      return (claveSel && c === claveSel) ||
        (claveCanon && c === claveCanon) ||
        (p.id_plato && this.menuRecetaForm.id_plato && Number(p.id_plato) === Number(this.menuRecetaForm.id_plato));
    });

    const platoActualizado = {
      ...(idx >= 0 ? this.platosEstipuladosPAE[idx] : {}),
      id_plato: this.menuRecetaForm.id_plato || (idx >= 0 && this.platosEstipuladosPAE[idx].id_plato ? this.platosEstipuladosPAE[idx].id_plato : Date.now()),
      numeroMenu: numMenu || (idx >= 0 ? this.platosEstipuladosPAE[idx].numeroMenu : this.platosEstipuladosPAE.length + 1),
      nombre_plato: nombre,
      secciones: [...(this.menuRecetaForm.secciones || ['Desayuno', 'Almuerzo'])],
      componentes: compResumenObj,
      componentes_estructurados: JSON.parse(JSON.stringify(this.menuRecetaForm.componentes)),
      ingredientes: listaIngredientesTotal.length > 0 ? listaIngredientesTotal : ['Ingredientes estandarizados PAE'],
      pasos: listaPasosTotal.length > 0 ? listaPasosTotal : ['Preparar según las directrices de inocuidad del PAE.'],
      origen: 'PAE_ESTIPULADO'
    };

    if (idx >= 0) {
      this.platosEstipuladosPAE[idx] = platoActualizado;
    } else {
      this.platosEstipuladosPAE.unshift(platoActualizado);
    }

    this.platosEstipuladosPAE = [...this.platosEstipuladosPAE];
    this.guardarEstadoCatalogoPlatos();
    this.cdr.detectChanges();

    try {
      const catComp = this.obtenerCatalogoComponentesLocal();
      for (const comp of this.menuRecetaForm.componentes || []) {
        const claveComp = (comp.nombre_componente || '').trim().toLowerCase();
        if (claveComp && (comp.ingredientes.length > 0 || comp.pasos.some(p => p.descripcion_paso.trim()))) {
          catComp[claveComp] = {
            id_temporal: comp.id_temporal,
            tipo_componente: comp.tipo_componente,
            nombre_componente: comp.nombre_componente.trim(),
            ingredientes: comp.ingredientes.map(i => ({ ...i })),
            pasos: comp.pasos.filter(p => p.descripcion_paso.trim()).map((p, idx) => ({
              numero_paso: idx + 1,
              descripcion_paso: p.descripcion_paso.trim()
            }))
          };
        }
      }
      localStorage.setItem(this.STORAGE_COMP_CATALOGO_KEY, JSON.stringify(catComp));
    } catch (e) {
      console.warn('No se pudo guardar catálogo de componentes:', e);
    }

    const compTexto = [compResumenObj.bebida_leche, compResumenObj.proteico, compResumenObj.cereal, compResumenObj.fruta]
      .filter(c => c && c !== '—')
      .join(', ');

    const idSeccionPrincipal = this.obtenerIdSeccionDeLista(platoActualizado.secciones);
    const req = (this.modoEdicionReceta && platoActualizado.id_plato)
      ? this.http.put<any>(`${this.apiUrl}/platos/${platoActualizado.id_plato}/`, {
        nombre_plato: nombre.slice(0, 100),
        componente: (compTexto || 'Componentes PAE').slice(0, 50),
        id_seccion: idSeccionPrincipal
      })
      : this.http.post<any>(`${this.apiUrl}/platos/`, {
        nombre_plato: nombre.slice(0, 100),
        componente: (compTexto || 'Componentes PAE').slice(0, 50),
        id_seccion: idSeccionPrincipal
      });

    req.pipe(catchError(() => of(null))).subscribe((respPlato: any) => {
      this.guardandoReceta = false;
      const platoIdFinal = Number(respPlato?.id_plato || platoActualizado.id_plato);
      if (platoIdFinal) {
        this.sincronizarRecetaYPasosEnBackend(platoIdFinal, platoActualizado);
      }
    });

    this.sweetAlert.success(
      this.modoEdicionReceta ? 'Plato actualizado' : 'Plato creado',
      `La receta y momentos del plato "${nombre}" han sido guardados.`
    );
    this.cerrarModalRecetaPlato();
  }

  /** Guarda los ingredientes y pasos del plato en las tablas receta_componente y pasos_preparacion de PostgreSQL. */
  private sincronizarRecetaYPasosEnBackend(idPlato: number, plato: any): void {
    if (!idPlato || !plato) return;

    // 1. Sincronizar ingredientes en /api/receta_componente/
    const idsIngredientes = new Set<number>();
    for (const comp of plato.componentes_estructurados || []) {
      for (const ing of comp.ingredientes || []) {
        if (ing.id_ingrediente) {
          idsIngredientes.add(Number(ing.id_ingrediente));
        }
      }
    }

    if (idsIngredientes.size > 0) {
      this.http.get<any[]>(`${this.apiUrl}/receta_componente/`, { headers: { 'X-Skip-Loader': 'true' } }).pipe(catchError(() => of([]))).subscribe((resRc: any) => {
        const listaRc = Array.isArray(resRc) ? resRc : (resRc?.results || []);
        const yaRegistrados = new Set<number>(
          listaRc
            .filter((rc: any) => {
              const pId = typeof rc.id_plato === 'object' ? (rc.id_plato?.id_plato || rc.id_plato?.id) : rc.id_plato;
              return Number(pId) === Number(idPlato);
            })
            .map((rc: any) => {
              const ingId = typeof rc.id_ingrediente === 'object' ? (rc.id_ingrediente?.id_ingrediente || rc.id_ingrediente?.id) : rc.id_ingrediente;
              return Number(ingId);
            })
        );

        idsIngredientes.forEach(idIng => {
          if (!yaRegistrados.has(idIng)) {
            this.http.post<any>(`${this.apiUrl}/receta_componente/`, {
              id_plato: idPlato,
              id_ingrediente: idIng,
              id_gramaje: null
            }).pipe(catchError(() => of(null))).subscribe();
          }
        });
      });
    }

    // 2. Sincronizar pasos de preparación en /api/pasos_preparacion/
    this.http.get<any[]>(`${this.apiUrl}/pasos_preparacion/`, { headers: { 'X-Skip-Loader': 'true' } }).pipe(catchError(() => of([]))).subscribe((resPasos: any) => {
      const listaPasos = Array.isArray(resPasos) ? resPasos : (resPasos?.results || []);
      const viejos = listaPasos.filter((p: any) => {
        const pId = typeof p.id_plato === 'object' ? (p.id_plato?.id_plato || p.id_plato?.id) : p.id_plato;
        return Number(pId) === Number(idPlato);
      });

      const registrarNuevos = () => {
        let contador = 1;
        for (const comp of plato.componentes_estructurados || []) {
          for (const paso of comp.pasos || []) {
            const texto = (paso.descripcion_paso || '').trim();
            if (!texto) continue;
            this.http.post<any>(`${this.apiUrl}/pasos_preparacion/`, {
              id_plato: idPlato,
              componente: comp.nombre_componente,
              numero_paso: contador++,
              descripcion_paso: `[${comp.nombre_componente}] ${texto}`
            }).pipe(catchError(() => of(null))).subscribe();
          }
        }
      };

      if (viejos.length > 0) {
        const borrarObs = viejos.map((v: any) => {
          const idP = v.id_paso_preparacion || v.id_paso || v.id;
          return this.http.delete<any>(`${this.apiUrl}/pasos_preparacion/${idP}/`).pipe(catchError(() => of(null)));
        });
        forkJoin(borrarObs).subscribe({
          next: () => registrarNuevos(),
          error: () => registrarNuevos()
        });
      } else {
        registrarNuevos();
      }
    });
  }

  // ============================================================
  // FLUJO DE APROBACIÓN DE MINUTA (JEFA DE COCINA Y SUPERVISOR)
  // ============================================================
  private obtenerAprobacionesLocales(): Record<string, any> {
    try {
      const raw = localStorage.getItem(this.STORAGE_APROBACIONES_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  obtenerAprobacionSemana(semana: number): { aprobado_jefa: boolean; aprobado_supervisor: boolean; jefa_nombre?: string; supervisor_nombre?: string; fecha_jefa?: string; fecha_supervisor?: string } {
    const sedeId = this.sedeSeleccionadaId || 0;
    const mapa = this.obtenerAprobacionesLocales();
    const clave = `sede_${sedeId}_sem_${semana}`;
    const local = mapa[clave] || { aprobado_jefa: false, aprobado_supervisor: false };

    const semObj = this.semanaActualMinuta?.numeroSemana === semana
      ? this.semanaActualMinuta
      : this.semanasMinutaSedeActual.find(s => s.numeroSemana === semana);
    if (semObj) {
      const registrados = semObj.dias.flatMap(d =>
        (['Desayuno', 'Almuerzo', 'Merienda'] as const)
          .map(m => d.momentos[m])
          .filter(item => item && item.tiene_menu_registrado && item.estado_aprobacion !== 'CANCELADO' && item.estado_aprobacion !== 'SIN_SERVICIO')
      );
      if (registrados.length > 0) {
        const todosAprobados = registrados.every(item => item.estado_aprobacion === 'APROBADO');
        return {
          ...local,
          aprobado_jefa: true,
          aprobado_supervisor: todosAprobados
        };
      }
    }
    return local;
  }

  aprobarSemanaComoSupervisor(semana: number): void {
    const sedeId = this.sedeSeleccionadaId;
    if (!sedeId) return;

    const mapa = this.obtenerAprobacionesLocales();
    const clave = `sede_${sedeId}_sem_${semana}`;
    const actual = mapa[clave] || { aprobado_jefa: true };
    const nombreSup = `${this.currentUser?.nombre || 'Supervisor'} ${this.currentUser?.apellido || ''}`.trim();
    const fechaSup = new Date().toLocaleDateString('es-CO');

    // Revisar los menús de la semana: respetar los RECHAZADO y aprobar los demás
    const semObj = (this.semanaActualMinuta?.numeroSemana === semana
      ? this.semanaActualMinuta
      : this.semanasMinutaSedeActual.find(s => s.numeroSemana === semana));
    const patchReqs: any[] = [];
    const rechazadosSemana: Array<{
      fecha: string;
      diaSemana: string;
      momento: string;
      nombre_plato: string;
      motivo: string;
    }> = [];

    if (semObj) {
      for (const dia of semObj.dias) {
        for (const mom of ['Desayuno', 'Almuerzo', 'Merienda'] as const) {
          const item = dia.momentos[mom];
          if (!item || !item.tiene_menu_registrado || item.estado_aprobacion === 'CANCELADO' || item.estado_aprobacion === 'SIN_SERVICIO') {
            continue;
          }
          if (item.estado_aprobacion === 'RECHAZADO') {
            rechazadosSemana.push({
              fecha: dia.fecha || '',
              diaSemana: dia.diaSemana,
              momento: mom,
              nombre_plato: item.nombre_plato,
              motivo: (item.motivo_rechazo_o_cancelacion || 'Sin motivo especificado').trim()
            });
            continue;
          }
          item.estado_aprobacion = 'APROBADO';
          item.usuario_evaluador = nombreSup;
          item.fecha_evaluacion = fechaSup;
          this.guardarMomentoEnMinutaLocalSede(Number(sedeId), dia.numeroMenu, mom, item);

          if (item.id_menu) {
            const mMem = this.menusDiarios.find(m => Number(m.id_menu) === Number(item.id_menu));
            if (mMem) mMem.estado = 'Aprobado';
            patchReqs.push(
              this.http.patch<any>(`${this.apiUrl}/menus/${item.id_menu}/`, { estado: 'Aprobado' })
                .pipe(catchError(() => of(null)))
            );
          }
        }
      }
    }

    const tieneRechazados = rechazadosSemana.length > 0;
    mapa[clave] = {
      ...actual,
      aprobado_supervisor: !tieneRechazados,
      supervisor_nombre: nombreSup,
      fecha_supervisor: fechaSup
    };
    localStorage.setItem(this.STORAGE_APROBACIONES_KEY, JSON.stringify(mapa));

    if (patchReqs.length > 0) {
      forkJoin(patchReqs).subscribe();
    }

    const jefaSede = this.obtenerJefaDeSede(Number(sedeId));
    const idJefaDestino = Number(jefaSede?.id_usuario ?? jefaSede?.id ?? 0) || null;
    const idInstitucion = Number(this.currentUser?.id_institucion ?? this.sedeActualObj?.id_institucion ?? 0) || null;
    const nombreJefa = jefaSede
      ? `${jefaSede.nombre || ''} ${jefaSede.apellido || ''}`.trim() || jefaSede.correo || 'Jefa de manipuladoras'
      : 'Jefa de manipuladoras';
    const nombreInst = this.authService.obtenerInstitucionActiva()?.nombre_institucion
      || this.sedeActualObj?.institucion_nombre
      || this.sedeActualObj?.nombre_institucion
      || 'la institución';
    const nombreSede = this.sedeActualObj?.nombre_sede || this.sedeActualObj?.nombre || 'la sede';

    // Mostrar notificación verde inmediatamente con el nombre de la jefe, institución y sede
    void this.sweetAlert.success(
      'Notificación enviada exitosamente',
      `La notificación se envió exitosamente a la jefe de manipuladoras ${nombreJefa} de la ${nombreInst}, ${nombreSede}.`
    );
    this.cdr.detectChanges();

    const tituloNotif = tieneRechazados
      ? `Menú rechazado: corrección requerida, Semana ${semana}`
      : `Minuta Semana ${semana} aprobada por Supervisor`;

    const mensajeNotif = tieneRechazados
      ? rechazadosSemana
          .map(r => `Debes cambiar el menú de ${r.momento}: ${r.nombre_plato}, del ${r.diaSemana} ${r.fecha}. Motivo: ${r.motivo}.`)
          .join(' | ')
      : `El Supervisor PAE, ${nombreSup}, aprobó la programación de la Semana ${semana} para la sede ${nombreSede}. La minuta oficial quedó fijada.`;

    this.notificacionService.enviarNotificacion(
      tituloNotif,
      mensajeNotif,
      null,
      idJefaDestino,
      {
        prioridad: 'alta',
        categoria: 'preparacion',
        rol_destino: 'Manipuladora Jefe',
        id_institucion: idInstitucion,
        id_sede: Number(sedeId)
      }
    ).pipe(
      catchError((err) => {
        console.warn('Error al enviar notificación de minuta:', err);
        return of(null);
      })
    ).subscribe();
  }

  aprobarSemanaComoJefa(semana: number): void {
    const sedeId = this.sedeSeleccionadaId;
    if (!sedeId) return;
    const mapa = this.obtenerAprobacionesLocales();
    const clave = `sede_${sedeId}_sem_${semana}`;
    const actual = mapa[clave] || {};
    mapa[clave] = {
      ...actual,
      aprobado_jefa: true,
      jefa_nombre: `${this.currentUser?.nombre || 'Jefa de Manipuladoras'} ${this.currentUser?.apellido || ''}`.trim(),
      fecha_jefa: new Date().toLocaleDateString('es-CO')
    };
    localStorage.setItem(this.STORAGE_APROBACIONES_KEY, JSON.stringify(mapa));
    this.sweetAlert.success('Visto Bueno Registrado', `Has aprobado la minuta de la Semana ${semana} para tu sede. Ahora se encuentra lista para el visto bueno del Supervisor.`);
    this.cdr.detectChanges();
  }

  // Acciones individuales del Supervisor
  aprobarMomentoPlato(dia: CeldaDiaMinutaSede, momento: 'Desayuno' | 'Almuerzo' | 'Merienda'): void {
    const idSede = Number(this.sedeSeleccionadaId);
    if (!idSede) return;
    const item = dia.momentos[momento];
    if (!item || !item.tiene_menu_registrado) return;

    item.estado_aprobacion = 'APROBADO';
    item.motivo_rechazo_o_cancelacion = '';
    item.usuario_evaluador = `${this.currentUser?.nombre || 'Supervisor'} ${this.currentUser?.apellido || ''}`.trim();
    item.fecha_evaluacion = new Date().toLocaleDateString('es-CO');

    this.guardarMomentoEnMinutaLocalSede(idSede, dia.numeroMenu, momento, item);

    if (item.id_menu) {
      const mMem = this.menusDiarios.find(m => Number(m.id_menu) === Number(item.id_menu));
      if (mMem) mMem.estado = 'Aprobado';
      this.http.patch<any>(`${this.apiUrl}/menus/${item.id_menu}/`, {
        estado: 'Aprobado'
      }).pipe(catchError(() => of(null))).subscribe();
    }

    // No se notifica individualmente aquí; el Supervisor notifica al final con el botón "Notificar minuta"
    this.sweetAlert.success(
      'Plato Aprobado',
      `El menú de ${momento} del ${dia.diaSemana} ha sido aprobado para la sede.`
    );
    this.cdr.detectChanges();
  }

  puedeRechazarMomento(dia: CeldaDiaMinutaSede, momento: 'Desayuno' | 'Almuerzo' | 'Merienda'): boolean {
    const item = dia.momentos[momento];
    if (!item || item.estado_aprobacion === 'RECHAZADO' || item.estado_aprobacion === 'APROBADO') return false;
    return true;
  }

  abrirModalRechazoSupervisor(dia: CeldaDiaMinutaSede, momento: 'Desayuno' | 'Almuerzo' | 'Merienda', permitirAprobado = false): void {
    if (!permitirAprobado && !this.puedeRechazarMomento(dia, momento)) {
      return;
    }
    Swal.fire({
      title: '¿Desea rechazar el menú?',
      icon: 'question',
      showCloseButton: true,
      showCancelButton: false,
      confirmButtonText: 'Aceptar',
      confirmButtonColor: '#F5B81F',
    }).then((res) => {
      if (res.isConfirmed) {
        this.rechazoForm = {
          dia,
          momento,
          motivo: dia.momentos[momento]?.motivo_rechazo_o_cancelacion || ''
        };
        this.mostrarModalRechazoSupervisor = true;
        this.cdr.detectChanges();
      }
    });
  }

  confirmarRechazoSupervisor(): void {
    const idSede = Number(this.sedeSeleccionadaId);
    const { dia, momento, motivo } = this.rechazoForm;
    if (!dia || !momento || !idSede) return;

    if (!motivo || !motivo.trim()) {
      this.sweetAlert.warning(
        'Motivo obligatorio',
        'Debes ingresar el motivo por el cual rechazas este plato para que la jefa de cocina sepa qué debe corregir.'
      );
      return;
    }

    const item = dia.momentos[momento as 'Desayuno' | 'Almuerzo' | 'Merienda'];
    if (item) {
      item.estado_aprobacion = 'RECHAZADO';
      item.motivo_rechazo_o_cancelacion = motivo.trim();
      item.usuario_evaluador = `${this.currentUser?.nombre || 'Supervisor'} ${this.currentUser?.apellido || ''}`.trim();
      item.fecha_evaluacion = new Date().toLocaleDateString('es-CO');

      this.guardarMomentoEnMinutaLocalSede(idSede, dia.numeroMenu, momento, item);

      if (item.id_menu) {
        const mMem = this.menusDiarios.find(m => Number(m.id_menu) === Number(item.id_menu));
        if (mMem) mMem.estado = 'Rechazado';
        this.http.patch<any>(`${this.apiUrl}/menus/${item.id_menu}/`, {
          estado: 'Rechazado'
        }).pipe(catchError(() => of(null))).subscribe(() => this.cargarMenus());
      }

      // Enviar notificación dirigida a la Jefa de la Sede con id_destinatario (requerido por el backend)
      const jefaSede = this.obtenerJefaDeSede(idSede);
      const idJefaDestino = Number(jefaSede?.id_usuario ?? jefaSede?.id ?? 0) || null;
      const idInstitucion = Number(this.currentUser?.id_institucion ?? this.sedeActualObj?.id_institucion ?? 0) || null;
      const nombreJefa = jefaSede
        ? `${jefaSede.nombre || ''} ${jefaSede.apellido || ''}`.trim() || jefaSede.correo || 'Jefa de manipuladoras'
        : 'Jefa de manipuladoras';
      const nombreInst = this.authService.obtenerInstitucionActiva()?.nombre_institucion
        || this.sedeActualObj?.institucion_nombre
        || this.sedeActualObj?.nombre_institucion
        || 'la institución';
      const nombreSede = this.sedeActualObj?.nombre_sede || this.sedeActualObj?.nombre || 'la sede';

      const tituloRechazo = `Plato devuelto por Supervisor: ${momento}`;
      const mensajeRechazo = `El plato "${item.nombre_plato}" de ${momento}, del ${dia.diaSemana}, fue devuelto por el supervisor para la sede ${nombreSede}. Motivo: ${motivo.trim()}. Ingresa a la app y cambia este plato.`;

      this.notificacionService.enviarNotificacion(
        tituloRechazo,
        mensajeRechazo,
        null,
        idJefaDestino,
        {
          prioridad: 'alta',
          categoria: 'preparacion',
          rol_destino: 'Manipuladora Jefe',
          id_institucion: idInstitucion,
          id_sede: idSede
        }
      ).pipe(catchError((err) => {
        console.warn('Error al enviar notificación de rechazo:', err);
        return of(null);
      })).subscribe();

      this.mostrarModalRechazoSupervisor = false;
      this.sweetAlert.success(
        'Notificación enviada exitosamente',
        `La notificación se envió exitosamente a la jefe de manipuladoras ${nombreJefa} de la ${nombreInst}, ${nombreSede}.`
      );
      this.cdr.detectChanges();
      return;
    }

    this.mostrarModalRechazoSupervisor = false;
    this.cdr.detectChanges();
  }

  abrirModalNovedadMomento(dia: CeldaDiaMinutaSede, momento: 'Desayuno' | 'Almuerzo' | 'Merienda', tipo: 'CANCELADO' | 'SIN_SERVICIO'): void {
    this.novedadForm = {
      dia,
      momento,
      tipo,
      motivo: dia.momentos[momento]?.motivo_rechazo_o_cancelacion || ''
    };
    this.mostrarModalNovedadMomento = true;
    this.cdr.detectChanges();
  }

  confirmarNovedadMomento(): void {
    const idSede = Number(this.sedeSeleccionadaId);
    const { dia, momento, tipo, motivo } = this.novedadForm;
    if (!dia || !momento || !idSede) return;

    if (!motivo || !motivo.trim()) {
      this.sweetAlert.warning(
        'Motivo obligatorio',
        tipo === 'CANCELADO'
          ? 'Ingresa la justificación de la cancelación (ej. "Aviso de rectoría: primaria no tuvo clase").'
          : 'Ingresa por qué no habrá servicio (ej. "Jornada pedagógica institucional" o "Paro docente").'
      );
      return;
    }

    const item = dia.momentos[momento as 'Desayuno' | 'Almuerzo' | 'Merienda'];
    if (item) {
      item.estado_aprobacion = tipo;
      item.motivo_rechazo_o_cancelacion = motivo.trim();
      item.tiene_menu_registrado = true;

      this.guardarMomentoEnMinutaLocalSede(idSede, dia.numeroMenu, momento, item);
    }

    this.mostrarModalNovedadMomento = false;
    this.sweetAlert.success(
      'Novedad Registrada',
      tipo === 'CANCELADO'
        ? `Se registró como Cancelado el ${momento} del ${dia.diaSemana}. Se mostrará al supervisor en la minuta.`
        : `Se registró como Sin Servicio el ${momento} del ${dia.diaSemana}.`
    );
    this.cdr.detectChanges();
  }

  reactivarMomento(dia: CeldaDiaMinutaSede, momento: 'Desayuno' | 'Almuerzo' | 'Merienda'): void {
    const idSede = Number(this.sedeSeleccionadaId);
    if (!idSede) return;
    const item = dia.momentos[momento];
    if (item) {
      item.estado_aprobacion = 'PENDIENTE';
      item.motivo_rechazo_o_cancelacion = '';
      this.guardarMomentoEnMinutaLocalSede(idSede, dia.numeroMenu, momento, item);
      this.cdr.detectChanges();
    }
  }

  abrirModalProgramarMenuDiaMomento(dia: CeldaDiaMinutaSede, momento: 'Desayuno' | 'Almuerzo' | 'Merienda'): void {
    const numSemana = Math.floor((dia.numeroMenu - 1) / 5) + 1;
    const aprobacion = this.obtenerAprobacionSemana(numSemana);
    if (this.esJefaManipuladoras && aprobacion.aprobado_supervisor) {
      this.sweetAlert.warning(
        'Minuta Aprobada y Fijada',
        `La Semana ${numSemana} ya fue formalmente aprobada por el Supervisor PAE (${aprobacion.supervisor_nombre || 'Supervisor'}). La minuta oficial ha quedado fijada y no puede ser modificada por la jefa de cocina.`
      );
      return;
    }

    const idSede = Number(this.sedeSeleccionadaId || this.currentUser?.id_sede || (this.sedesInstitucion[0]?.id_sede));

    if (!this.sedeManejaMomento(idSede, momento)) {
      this.sweetAlert.warning(
        'Momento no autorizado en esta sede',
        `Esta sede únicamente atiende: ${this.obtenerMomentosDeSede(idSede).join(', ')}. No es posible programar ${momento}.`
      );
      return;
    }

    const seccionId = (momento === 'Desayuno' ? 1 : momento === 'Merienda' ? 3 : 2);
    const mObj = dia.momentos[momento];

    this.programarDiaForm = {
      id_sede: idSede,
      numero_menu_ciclo: dia.numeroMenu,
      fecha: dia.fecha && /^\d{4}-\d{2}-\d{2}$/.test(dia.fecha) ? dia.fecha : this.obtenerFechaManana(),
      id_seccion: seccionId,
      id_jornada: this.jornadas[0]?.id_jornada || 1,
      ninos_presentes: mObj?.ninos_presentes || 120,
      origen_eleccion: mObj?.origen === 'SUGERENCIA_IA' ? 'SUGERENCIA_IA' : 'PAE_ESTIPULADO',
      opcionSeleccionadaIndex: 0,
      id_plato: mObj?.id_plato || null,
      nombre_plato: mObj?.nombre_plato || '',
      bebida_leche: mObj?.componentes?.bebida_leche || '',
      proteico: mObj?.componentes?.proteico || '',
      cereal: mObj?.componentes?.cereal || '',
      fruta: mObj?.componentes?.fruta || '',
      agua: mObj?.componentes?.agua || 'Agua potable tratada',
      ingredientes: [...(mObj?.ingredientes || [])],
      pasos: [...(mObj?.pasos || [])]
    };

    if (!this.programarDiaForm.nombre_plato) {
      const disponibles = this.obtenerPlatosParaProgramar(seccionId, dia.numeroMenu);
      const primeroValido = disponibles.find(p => !p.bloqueadoPorRotacion);
      if (primeroValido) {
        this.programarDiaForm.nombre_plato = primeroValido.nombre_plato;
        this.onPlatoSeleccionadoEnSelect();
      }
    }

    this.mostrarModalProgramarDia = true;
    this.consultarSugerenciasIAParaSede();
  }

  verFichaRecetaMomento(dia: CeldaDiaMinutaSede, momento: 'Desayuno' | 'Almuerzo' | 'Merienda'): void {
    const item = dia.momentos[momento];
    if (!item) return;
    this.celdaRecetaSeleccionada = {
      tiene_menu_registrado: item.tiene_menu_registrado,
      numeroMenu: dia.numeroMenu,
      semana: dia.semana,
      diaSemana: dia.diaSemana,
      fecha: dia.fecha,
      jornada: `Momento ${momento}`,
      seccion: momento,
      nombre_plato: item.nombre_plato,
      origen: item.origen,
      ninos_presentes: item.ninos_presentes,
      estado: item.estado_aprobacion,
      componentes: item.componentes,
      ingredientes: item.ingredientes,
      pasos: item.pasos,
      momentos: dia.momentos
    };
    this.mostrarModalFichaReceta = true;
    this.cdr.detectChanges();
  }

  /**
   * Filtra los menús diarios registrados en el backend que pertenecen a la Sede seleccionada.
   * Cada sede tiene su propia Jefa de Manipuladoras y por tanto su propia programación de 20 días.
   */
  private resolverContratosDeSede(idSede: number): any[] {
    if (!idSede || !this.contratos.length) return [];
    const directos = this.contratos.filter(c => {
      const cSede = typeof c.id_sede === 'object' ? (c.id_sede?.id_sede || c.id_sede?.id) : c.id_sede;
      if (Number(cSede) === idSede) return true;
      const listaSedesC = Array.isArray(c.sedes) ? c.sedes : (Array.isArray(c.sedes_contrato) ? c.sedes_contrato : []);
      return listaSedesC.some((sc: any) => Number(sc?.id_sede || sc?.id || sc) === idSede);
    });
    if (directos.length > 0) return directos;

    const sedeObj = this.sedesInstitucion.find(s => Number(s.id_sede || s.id) === idSede);
    const idInstSede = Number(
      (typeof sedeObj?.id_institucion === 'object'
        ? (sedeObj?.id_institucion?.id_institucion || sedeObj?.id_institucion?.id)
        : sedeObj?.id_institucion)
      || (typeof this.currentUser?.id_institucion === 'object'
        ? (this.currentUser?.id_institucion?.id_institucion || this.currentUser?.id_institucion?.id)
        : this.currentUser?.id_institucion)
      || this.authService.obtenerInstitucionActiva()?.id_institucion
      || 0
    );
    if (idInstSede > 0) {
      const porInst = this.contratos.filter(c => {
        const cInst = typeof c.id_institucion === 'object'
          ? (c.id_institucion?.id_institucion || c.id_institucion?.id)
          : c.id_institucion;
        return Number(cInst) === idInstSede;
      });
      if (porInst.length > 0) return porInst;
    }
    return [];
  }

  get menusDeSedeSeleccionada(): any[] {
    if (!this.sedeSeleccionadaId) return this.menusDiarios;
    const idSede = Number(this.sedeSeleccionadaId);

    // Contratos asociados a esta sede (directos o por institución de la sede)
    const contratosDeSede = this.resolverContratosDeSede(idSede).map(c => Number(c.id_contrato));

    return this.menusDiarios.filter(m => {
      const mSedeId = typeof m.id_sede === 'object' ? Number(m.id_sede?.id_sede || m.id_sede?.id || 0) : Number(m.id_sede || 0);
      if (mSedeId > 0) {
        return mSedeId === idSede;
      }
      const rawInfo = String(m.informacion_nutricional || '');
      const matchSede = rawInfo.match(/\[SEDE:(\d+)\]/);
      if (matchSede) {
        return Number(matchSede[1]) === idSede;
      }
      if (contratosDeSede.length > 0 && contratosDeSede.includes(Number(m.id_contrato))) {
        return true;
      }
      return false;
    });
  }

  /**
   * Construye las 4 semanas (Menú 1 a Menú 20) específicas para la Sede seleccionada.
   * Muestra Desayuno, Almuerzo y Merienda para cada día con datos 100% dinámicos.
   */
  get semanasMinutaSedeActual(): SemanaMinutaSede[] {
    const lunesCiclo = this.obtenerLunesInicioCicloActual();
    return [1, 2, 3, 4].map(numSem => {
      const lunes = new Date(
        lunesCiclo.getFullYear(),
        lunesCiclo.getMonth(),
        lunesCiclo.getDate() + (numSem - 1) * 7
      );
      return this.construirSemanaPorLunes(lunes, numSem);
    });
  }

  private obtenerLunesDeFecha(ref: Date): Date {
    const d = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
    const day = d.getDay(); // 0=Dom, 1=Lun..6=Sab
    const diff = day === 0 ? -6 : 1 - day;
    d.setDate(d.getDate() + diff);
    return d;
  }

  private formatearFechaISO(d: Date): string {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  private formatearRangoFechas(lunes: Date): string {
    const viernes = new Date(lunes.getFullYear(), lunes.getMonth(), lunes.getDate() + 4);
    const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    if (lunes.getMonth() === viernes.getMonth()) {
      return `${lunes.getDate()} al ${viernes.getDate()} de ${meses[lunes.getMonth()]}`;
    }
    return `${lunes.getDate()} ${meses[lunes.getMonth()]} al ${viernes.getDate()} ${meses[viernes.getMonth()]}`;
  }

  get rangoSemanaActualTexto(): string {
    return this.formatearRangoFechas(this.obtenerLunesDeFecha(new Date()));
  }

  get rangoSiguienteSemanaTexto(): string {
    const lunes = this.obtenerLunesDeFecha(new Date());
    lunes.setDate(lunes.getDate() + 7);
    return this.formatearRangoFechas(lunes);
  }

  cambiarCiclo20Dias(delta: number, event?: Event): void {
    if (event) event.stopPropagation();
    const siguiente = this.cicloOffset + delta;
    if (siguiente > 0) return;
    this.cicloOffset = siguiente;
    this.cdr.detectChanges();
  }

  get etiquetaCicloActual(): string {
    const lunesActual = this.obtenerLunesDeFecha(new Date());
    const lunesSemana1 = new Date(
      lunesActual.getFullYear(),
      lunesActual.getMonth(),
      lunesActual.getDate() - 21 + this.cicloOffset * 28
    );
    const viernesSemana4 = new Date(
      lunesSemana1.getFullYear(),
      lunesSemana1.getMonth(),
      lunesSemana1.getDate() + 25
    );
    const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    if (lunesSemana1.getMonth() === viernesSemana4.getMonth()) {
      return `${lunesSemana1.getDate()} al ${viernesSemana4.getDate()} de ${meses[lunesSemana1.getMonth()]} ${viernesSemana4.getFullYear()}`;
    }
    return `${lunesSemana1.getDate()} ${meses[lunesSemana1.getMonth()]} al ${viernesSemana4.getDate()} ${meses[viernesSemana4.getMonth()]} ${viernesSemana4.getFullYear()}`;
  }

  private obtenerFechaRealDiaCiclo(numeroMenu: number): string {
    // Ciclo de 20 días (4 semanas de lunes a viernes), desplazado según cicloOffset para consultar ciclos anteriores
    const lunesActual = this.obtenerLunesDeFecha(new Date());
    const lunesSemana1 = new Date(
      lunesActual.getFullYear(),
      lunesActual.getMonth(),
      lunesActual.getDate() - 21 + this.cicloOffset * 28
    );
    const semIdx = Math.floor((numeroMenu - 1) / 5);
    const diaIdx = (numeroMenu - 1) % 5;
    const d = new Date(lunesSemana1.getFullYear(), lunesSemana1.getMonth(), lunesSemana1.getDate() + semIdx * 7 + diaIdx);
    return this.formatearFechaISO(d);
  }

  private construirSemanaPorLunes(lunes: Date, numeroSemanaBase: number): SemanaMinutaSede {
    const menusSede = [...this.menusDeSedeSeleccionada].sort((a, b) =>
      String(a.fecha || '').localeCompare(String(b.fecha || ''))
    );
    const idSede = Number(this.sedeSeleccionadaId || 0);
    const minutasLocalesSede = this.leerMinutasLocalesPorSede()[String(idSede)] || {};
    const diasSemanaNombres = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
    const momentosNombres: ('Desayuno' | 'Almuerzo' | 'Merienda')[] = ['Desayuno', 'Almuerzo', 'Merienda'];
    const dias: CeldaDiaMinutaSede[] = [];

    for (let dIdx = 0; dIdx < 5; dIdx++) {
      const fechaObj = new Date(lunes.getFullYear(), lunes.getMonth(), lunes.getDate() + dIdx);
      const fechaIso = this.formatearFechaISO(fechaObj);
      const numMenu = (numeroSemanaBase - 1) * 5 + dIdx + 1;
      const momentosDia: Record<'Desayuno' | 'Almuerzo' | 'Merienda', MomentoDiaMinuta> = {
        Desayuno: this.crearMomentoVacio('Desayuno'),
        Almuerzo: this.crearMomentoVacio('Almuerzo'),
        Merienda: this.crearMomentoVacio('Merienda')
      };

      for (const m of momentosNombres) {
        const idSec = m === 'Desayuno' ? 1 : (m === 'Merienda' ? 3 : 2);
        const slotKey = `${numMenu}_${m.toLowerCase()}`;
        const localSlot = minutasLocalesSede[slotKey] || (minutasLocalesSede[numMenu]?.seccion === m ? minutasLocalesSede[numMenu] : null);
        const menuBackend = menusSede.find(mb => {
          const fBackend = String(mb.fecha || '').slice(0, 10);
          if (fBackend !== fechaIso) return false;
          if (this.esSupervisor && String(mb.estado || '').toLowerCase().includes('borrador')) {
            return false;
          }
          const secExplicita = Number(mb.id_seccion || 0);
          if (secExplicita > 0) return secExplicita === idSec;
          const rawInfo = String(mb.informacion_nutricional || '');
          const matchTagSec = rawInfo.match(/\[SEC:(\d+)\]/i);
          if (matchTagSec) return Number(matchTagSec[1]) === idSec;
          const jor = Number(mb.id_jornada || 0);
          if (jor === 3) return idSec === 1;
          if (jor === 5) return rawInfo.toLowerCase().includes('merienda') ? idSec === 3 : idSec === 2;
          return jor === idSec;
        });

        if (menuBackend) {
          const platoDet = (menuBackend.platos_detalle && menuBackend.platos_detalle[0]) || null;

          let nombreExtraido = '';
          const rawInfoMenu = String(menuBackend.informacion_nutricional || '');
          const matchJefa = rawInfoMenu.match(/\[Elegido Jefa\]\s*([^|]+)/i);
          if (matchJefa && matchJefa[1]) nombreExtraido = matchJefa[1].trim();
          else {
            const matchOrigen = rawInfoMenu.match(/\[(?:Estipulado PAE|Sugerencia IA)\]\s*([^|]+)/i);
            if (matchOrigen && matchOrigen[1]) nombreExtraido = matchOrigen[1].trim();
          }

          let platoCatalogo = platoDet?.id_plato
            ? this.platos.find(p => Number(p.id_plato) === Number(platoDet.id_plato))
            : (menuBackend.id_plato ? this.platos.find(p => Number(p.id_plato) === Number(menuBackend.id_plato)) : null);

          const nombrePlatoCrudo = nombreExtraido || platoDet?.nombre_plato || platoCatalogo?.nombre_plato || menuBackend.nombre_plato || `Menú ${numMenu}`;
          const nombrePlato = nombrePlatoCrudo.replace(/^Menú\s+\d+\s*:\s*/i, '').trim() || nombrePlatoCrudo;

          if (!platoCatalogo && nombrePlato) {
            const normBusq = nombrePlato.toLowerCase().trim();
            platoCatalogo = this.platos.find(p => {
              const pn = String(p.nombre_plato || '').replace(/^Menú\s+\d+\s*:\s*/i, '').toLowerCase().trim();
              return pn === normBusq || (pn.length > 4 && (pn.includes(normBusq) || normBusq.includes(pn)));
            }) || null;
          }

          const compTexto = platoDet?.componente || platoCatalogo?.componente || menuBackend.componente_plato || '';
          const infoLimpia = String(menuBackend.informacion_nutricional_limpia || menuBackend.informacion_nutricional || '');
          const esIA = infoLimpia.toUpperCase().includes('IA');

          let estadoBackend: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO' | 'CANCELADO' | 'SIN_SERVICIO' = 'PENDIENTE';
          if (menuBackend.estado?.toLowerCase().includes('aprob')) estadoBackend = 'APROBADO';
          else if (menuBackend.estado?.toLowerCase().includes('rechaz')) estadoBackend = 'RECHAZADO';
          else if (menuBackend.estado?.toLowerCase().includes('cancel')) estadoBackend = 'CANCELADO';

          momentosDia[m] = {
            momento: m,
            tiene_menu_registrado: true,
            id_menu: menuBackend.id_menu,
            id_plato: platoDet?.id_plato || platoCatalogo?.id_plato,
            nombre_plato: nombrePlato,
            origen: esIA ? 'SUGERENCIA_IA' : 'PAE_ESTIPULADO',
            ninos_presentes: Number(menuBackend.ninos_presentes || 120),
            estado_aprobacion: estadoBackend,
            motivo_rechazo_o_cancelacion: localSlot?.motivo_rechazo_o_cancelacion || '',
            componentes: this.extraerComponentesDesdePlato(nombrePlato, compTexto, platoCatalogo),
            ingredientes: (platoCatalogo?.receta_componentes || []).map((rc: any) => rc.nombre_ingrediente || rc.nombre_componente).filter(Boolean),
            pasos: (platoCatalogo?.pasos_preparacion || []).map((ps: any) => ps.descripcion_paso).filter(Boolean)
          };
        } else if (!this.esSupervisor && localSlot && (!localSlot.fecha || localSlot.fecha === fechaIso) && (localSlot.nombre_plato || localSlot.estado_aprobacion === 'CANCELADO' || localSlot.estado_aprobacion === 'SIN_SERVICIO')) {
          momentosDia[m] = {
            momento: m,
            tiene_menu_registrado: localSlot.tiene_menu_registrado !== undefined ? localSlot.tiene_menu_registrado : Boolean(localSlot.nombre_plato),
            id_menu: localSlot.id_menu,
            id_plato: localSlot.id_plato,
            nombre_plato: localSlot.nombre_plato || '',
            origen: localSlot.origen || 'PAE_ESTIPULADO',
            ninos_presentes: Number(localSlot.ninos_presentes || 120),
            estado_aprobacion: localSlot.estado_aprobacion || 'PENDIENTE',
            motivo_rechazo_o_cancelacion: localSlot.motivo_rechazo_o_cancelacion || '',
            usuario_jefa: localSlot.usuario_jefa || 'Jefa de Cocina',
            usuario_evaluador: localSlot.usuario_evaluador,
            fecha_evaluacion: localSlot.fecha_evaluacion,
            componentes: localSlot.componentes || {
              bebida_leche: '—',
              proteico: '—',
              cereal: '—',
              fruta: '—',
              agua: '—'
            },
            ingredientes: localSlot.ingredientes || [],
            pasos: localSlot.pasos || []
          };
        }
      }

      const momentosActivos = Object.values(momentosDia).filter(x => x.tiene_menu_registrado);
      const primero = momentosActivos[0];
      dias.push({
        numeroMenu: numMenu,
        semana: numeroSemanaBase,
        diaSemana: `${diasSemanaNombres[dIdx]} ${fechaObj.getDate()}`,
        fecha: fechaIso,
        momentos: momentosDia,
        tiene_menu_registrado: momentosActivos.length > 0,
        jornada: 'Mañana / Tarde',
        seccion: primero?.momento || 'Desayuno',
        id_menu: primero?.id_menu,
        id_plato: primero?.id_plato,
        nombre_plato: primero?.nombre_plato || '',
        origen: primero?.origen || 'PENDIENTE',
        ninos_presentes: primero?.ninos_presentes || 120,
        estado: primero?.estado_aprobacion || 'PENDIENTE',
        componentes: primero?.componentes || { bebida_leche: '—', proteico: '—', cereal: '—', fruta: '—', agua: '—' },
        ingredientes: primero?.ingredientes || [],
        pasos: primero?.pasos || []
      });
    }

    return {
      numeroSemana: numeroSemanaBase,
      titulo: `Semana (${this.formatearRangoFechas(lunes)})`,
      dias
    };
  }

  get tieneMenusSiguienteSemana(): boolean {
    const lunesSig = this.obtenerLunesDeFecha(new Date());
    lunesSig.setDate(lunesSig.getDate() + 7);
    const semSig = this.construirSemanaPorLunes(lunesSig, 1);
    return semSig.dias.some(d => d.tiene_menu_registrado);
  }

  private obtenerLunesInicioCicloActual(): Date {
    // Mantener el mismo ciclo de 20 días (4 semanas) que etiquetaCicloActual y obtenerFechaRealDiaCiclo,
    // de modo que la semana actual siempre coincida entre la minuta de 20 días y la tabla semanal de aprobación.
    const lunesActual = this.obtenerLunesDeFecha(new Date());
    return new Date(
      lunesActual.getFullYear(),
      lunesActual.getMonth(),
      lunesActual.getDate() - 21 + this.cicloOffset * 28
    );
  }

  private calcularSemanaActualDelCiclo(): number {
    const lunesCiclo = this.obtenerLunesInicioCicloActual();
    const lunesHoy = this.obtenerLunesDeFecha(new Date());
    const diffSemanas = Math.floor(Math.round((lunesHoy.getTime() - lunesCiclo.getTime()) / 86400000) / 7);
    return Math.min(4, Math.max(1, diffSemanas + 1));
  }

  get rangoSemanaSeleccionadaTexto(): string {
    const numSem = Number(this.semanaSeleccionada || 2);
    if (numSem === 5) {
      return this.rangoSiguienteSemanaTexto;
    }
    const lunesCiclo = this.obtenerLunesInicioCicloActual();
    const lunes = new Date(lunesCiclo.getFullYear(), lunesCiclo.getMonth(), lunesCiclo.getDate() + (numSem - 1) * 7);
    return this.formatearRangoFechas(lunes);
  }

  get rangoSemanaSupervisorTexto(): string {
    return this.rangoSemanaSeleccionadaTexto;
  }

  cambiarSemanaSupervisor(delta: number): void {
    const siguiente = this.semanaSupervisorOffset + delta;
    if (siguiente > 1) return;
    this.semanaSupervisorOffset = siguiente;
    this.vistaSemanaSupervisor = siguiente === 1 ? 'SIGUIENTE' : 'ACTUAL';
    this.cdr.detectChanges();
  }

  irASemanaSupervisor(offset: number): void {
    this.semanaSupervisorOffset = offset;
    this.vistaSemanaSupervisor = offset === 1 ? 'SIGUIENTE' : 'ACTUAL';
    this.cdr.detectChanges();
  }

  toggleMinutasAnteriores(): void {
    this.mostrarMinutasAnteriores = !this.mostrarMinutasAnteriores;
    this.cdr.detectChanges();
  }

  cambiarCicloAnteriorMinutas(delta: number): void {
    const siguiente = this.cicloAnteriorOffset + delta;
    if (siguiente > -1) return;
    this.cicloAnteriorOffset = siguiente;
    this.cdr.detectChanges();
  }

  get minutaCicloAnterior(): {
    rangoTexto: string;
    diasConMenu: number;
    dias: {
      numeroMenu: number;
      diaAbrev: string;
      fechaCorta: string;
      fechaIso: string;
      desayuno: string;
      almuerzo: string;
      merienda: string;
      tieneMenu: boolean;
    }[];
  } {
    const lunesActualCiclo = this.obtenerLunesInicioCicloActual();
    const lunesInicioAnt = new Date(
      lunesActualCiclo.getFullYear(),
      lunesActualCiclo.getMonth(),
      lunesActualCiclo.getDate() + this.cicloAnteriorOffset * 28
    );
    const viernesFinAnt = new Date(
      lunesInicioAnt.getFullYear(),
      lunesInicioAnt.getMonth(),
      lunesInicioAnt.getDate() + 25
    );

    const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    const rangoTexto = `${lunesInicioAnt.getDate()} de ${meses[lunesInicioAnt.getMonth()]} al ${viernesFinAnt.getDate()} de ${meses[viernesFinAnt.getMonth()]}`;

    const diasAbrev = ['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE'];
    const menusSede = this.menusDeSedeSeleccionada;
    const dias = [];
    let diasConMenu = 0;

    for (let i = 0; i < 20; i++) {
      const semIdx = Math.floor(i / 5);
      const diaIdx = i % 5;
      const d = new Date(
        lunesInicioAnt.getFullYear(),
        lunesInicioAnt.getMonth(),
        lunesInicioAnt.getDate() + semIdx * 7 + diaIdx
      );
      const fechaIso = this.formatearFechaISO(d);
      const fechaCorta = `${d.getDate()} ${meses[d.getMonth()]}`;

      const buscarMomento = (idSec: number): string => {
        const mb = menusSede.find((m: any) => {
          const f = String(m.fecha || '').slice(0, 10);
          if (f !== fechaIso) return false;
          if (this.esSupervisor && String(m.estado || '').toLowerCase().includes('borrador')) return false;
          const secExp = Number(m.id_seccion || 0);
          if (secExp > 0) return secExp === idSec;
          const info = String(m.informacion_nutricional || '');
          const tag = info.match(/\[SEC:(\d+)\]/i);
          if (tag) return Number(tag[1]) === idSec;
          const jor = Number(m.id_jornada || 0);
          if (jor === 3) return idSec === 1;
          if (jor === 5) return info.toLowerCase().includes('merienda') ? idSec === 3 : idSec === 2;
          return jor === idSec;
        });
        if (!mb) return '';
        const info = String(mb.informacion_nutricional || '');
        const matchJefa = info.match(/\[(?:Elegido Jefa|Estipulado PAE|Sugerencia IA)\]\s*([^|]+)/i);
        const crudo = (matchJefa && matchJefa[1] ? matchJefa[1].trim() : '') || mb.nombre_plato || '';
        return crudo.replace(/^Menú\s+\d+\s*:\s*/i, '').trim() || crudo;
      };

      const desayuno = buscarMomento(1);
      const almuerzo = buscarMomento(2);
      const merienda = buscarMomento(3);
      const tieneMenu = Boolean(desayuno || almuerzo || merienda);
      if (tieneMenu) diasConMenu++;

      dias.push({
        numeroMenu: i + 1,
        diaAbrev: diasAbrev[diaIdx],
        fechaCorta,
        fechaIso,
        desayuno,
        almuerzo,
        merienda,
        tieneMenu,
      });
    }

    return { rangoTexto, diasConMenu, dias };
  }

  get semanaActualMinuta(): SemanaMinutaSede | undefined {
    if (this.esSupervisor) {
      const sel = Number(this.semanaSeleccionada || 2);
      if (sel === 5) {
        const lunesSig = this.obtenerLunesDeFecha(new Date());
        lunesSig.setDate(lunesSig.getDate() + 7);
        const semSig = this.construirSemanaPorLunes(lunesSig, 1);
        semSig.numeroSemana = 5;
        return semSig;
      }
      const lunesCiclo = this.obtenerLunesInicioCicloActual();
      const numSem = Math.min(4, Math.max(1, sel));
      const lunes = new Date(
        lunesCiclo.getFullYear(),
        lunesCiclo.getMonth(),
        lunesCiclo.getDate() + (numSem - 1) * 7
      );
      return this.construirSemanaPorLunes(lunes, numSem);
    }
    return this.semanasMinutaSedeActual.find(s => s.numeroSemana === Number(this.semanaSeleccionada)) || this.semanasMinutaSedeActual[0];
  }

  contarDiasElegidosPorJefa(idSede: number | null): number {
    if (!idSede) return 0;
    const locales = Object.keys(this.leerMinutasLocalesPorSede()[String(idSede)] || {}).length;
    const enBackend = this.menusDiarios.filter(m => Number(m.id_sede) === Number(idSede)).length;
    return Math.min(20, Math.max(locales, enBackend));
  }

  // ============================================================
  // PROGRAMACIÓN DEL CICLO Y REGLAS DE ROTACIÓN DE MENÚS
  // ============================================================

  obtenerTodasCeldasMinutaSede(): CeldaDiaMinutaSede[] {
    const sem = this.semanasMinutaSedeActual;
    const celdas: CeldaDiaMinutaSede[] = [];
    for (const s of sem) {
      if (Array.isArray(s.dias)) {
        celdas.push(...s.dias);
      }
    }
    return celdas;
  }

  get resumenProgramacionCicloSede(): {
    totalDias: number;
    diasProgramados: number;
    porcentaje: number;
    listaDias: {
      numeroMenu: number;
      semana: number;
      diaSemana: string;
      fecha: string;
      programado: boolean;
      nombreAprobado: string;
      momentos: {
        momento: string;
        nombre_plato: string;
        estado: string;
      }[];
    }[];
  } {
    const idSede = Number(this.sedeSeleccionadaId);
    const momentosSede = this.obtenerMomentosDeSede(idSede);
    const celdas = this.obtenerTodasCeldasMinutaSede();

    const listaDias = celdas.map(c => {
      const fechaEsperada = this.obtenerFechaRealDiaCiclo(c.numeroMenu);
      const menusDia = this.menusDeSedeSeleccionada.filter(mb => String(mb.fecha || '').slice(0, 10) === fechaEsperada);

      const momentosValidos = momentosSede.map(m => {
        const idSec = m === 'Desayuno' ? 1 : (m === 'Merienda' ? 3 : 2);
        const mb = menusDia.find(x => Number(x.id_seccion) === idSec);
        if (mb) {
          const matchJefa = String(mb.informacion_nutricional || '').match(/\[Elegido Jefa\]\s*([^|]+)/i);
          const nom = (matchJefa && matchJefa[1] ? matchJefa[1].trim() : '') || mb.nombre_plato || '';
          const est = String(mb.estado || '').toLowerCase().includes('aprob') ? 'APROBADO' : 'PENDIENTE';
          return { momento: m, nombre_plato: nom, estado: est };
        }
        const item = c.momentos[m as 'Desayuno' | 'Almuerzo' | 'Merienda'];
        return {
          momento: m,
          nombre_plato: item?.tiene_menu_registrado && item.nombre_plato ? item.nombre_plato : '',
          estado: item?.tiene_menu_registrado ? item.estado_aprobacion : 'PENDIENTE'
        };
      });

      const aprobados = momentosValidos.filter(m => !!m.nombre_plato && m.estado === 'APROBADO');
      const programado = aprobados.length > 0;

      return {
        numeroMenu: c.numeroMenu,
        semana: c.semana,
        diaSemana: c.diaSemana,
        fecha: fechaEsperada,
        programado,
        nombreAprobado: aprobados[0]?.nombre_plato || '',
        momentos: momentosValidos
      };
    });

    const programados = listaDias.filter(d => d.programado).length;

    return {
      totalDias: 20,
      diasProgramados: programados,
      porcentaje: Math.round((programados / 20) * 100),
      listaDias
    };
  }

  irADiaYProgramar(semana: number, numeroMenu: number): void {
    if (this.esSupervisor) {
      return;
    }
    this.semanaSeleccionada = semana;
    const celdas = this.obtenerTodasCeldasMinutaSede();
    const celda = celdas.find(c => c.numeroMenu === numeroMenu);
    if (celda) {
      const momentosSede = this.obtenerMomentosDeSede(this.sedeSeleccionadaId);
      const primerMomento = (momentosSede[0] || 'Desayuno') as 'Desayuno' | 'Almuerzo' | 'Merienda';
      this.abrirModalProgramarMenuDiaMomento(celda, primerMomento);
    }
  }

  obtenerPlatoDiaAnterior(numeroMenu: number, momento: string): string | null {
    if (numeroMenu <= 1) return null;
    const numDiaAyer = numeroMenu - 1;
    const celdas = this.obtenerTodasCeldasMinutaSede();
    const celdaAyer = celdas.find(c => c.numeroMenu === numDiaAyer);
    if (!celdaAyer) return null;
    const momKey = (momento === 'Desayuno' || momento === 'Merienda') ? momento : 'Almuerzo';
    const momObj = celdaAyer.momentos[momKey];
    if (momObj && momObj.tiene_menu_registrado && momObj.nombre_plato && momObj.estado_aprobacion !== 'CANCELADO' && momObj.estado_aprobacion !== 'SIN_SERVICIO') {
      return momObj.nombre_plato.trim();
    }
    return null;
  }

  esPlatoBloqueadoPorRotacion(nombrePlato: string, numeroMenu: number, momento: string): boolean {
    const platoAyer = this.obtenerPlatoDiaAnterior(numeroMenu, momento);
    if (!platoAyer || !nombrePlato) return false;
    const k1 = this.obtenerClaveCanonicaPlato(nombrePlato);
    const k2 = this.obtenerClaveCanonicaPlato(platoAyer);
    return k1 === k2;
  }

  obtenerPlatosParaProgramar(idSeccion: number, numeroMenu: number): any[] {
    const momentoCanon: 'Desayuno' | 'Almuerzo' | 'Merienda' =
      idSeccion === 1 ? 'Desayuno' : (idSeccion === 3 ? 'Merienda' : 'Almuerzo');

    let platos = this.catalogoPlatosVista;

    // Filtrar platos compatibles con este momento (si el plato estipula secciones específicas)
    platos = platos.filter(p => {
      const secs = p.secciones || [];
      if (secs.length === 0) return true;
      return secs.some((s: string) => s.toLowerCase() === momentoCanon.toLowerCase());
    });

    const platoAyer = this.obtenerPlatoDiaAnterior(numeroMenu, momentoCanon);

    return platos.map(p => ({
      ...p,
      bloqueadoPorRotacion: platoAyer ? this.esPlatoBloqueadoPorRotacion(p.nombre_plato, numeroMenu, momentoCanon) : false,
      platoAyer
    }));
  }

  // ============================================================
  // PROGRAMACIÓN DEL MENÚ DEL DÍA (ESTIPULADO PAE O SUGERENCIA IA)
  // ============================================================

  abrirModalProgramarMenuDia(celda?: CeldaDiaMinutaSede): void {
    const idSede = Number(this.sedeSeleccionadaId || this.currentUser?.id_sede || (this.sedesInstitucion[0]?.id_sede));
    const numMenu = celda ? celda.numeroMenu : 1;
    const seccionId = celda
      ? (celda.seccion === 'Desayuno' ? 1 : celda.seccion === 'Merienda' ? 3 : 2)
      : 1;

    this.programarDiaForm = {
      id_sede: idSede,
      numero_menu_ciclo: numMenu,
      fecha: celda && /^\d{4}-\d{2}-\d{2}$/.test(celda.fecha) ? celda.fecha : this.obtenerFechaManana(),
      id_seccion: seccionId,
      id_jornada: this.jornadas[0]?.id_jornada || 1,
      ninos_presentes: celda?.ninos_presentes || 120,
      origen_eleccion: celda?.origen === 'SUGERENCIA_IA' ? 'SUGERENCIA_IA' : 'PAE_ESTIPULADO',
      opcionSeleccionadaIndex: 0,
      id_plato: celda?.id_plato || null,
      nombre_plato: celda?.nombre_plato || '',
      bebida_leche: celda?.componentes?.bebida_leche || '',
      proteico: celda?.componentes?.proteico || '',
      cereal: celda?.componentes?.cereal || '',
      fruta: celda?.componentes?.fruta || '',
      agua: celda?.componentes?.agua || 'Agua',
      ingredientes: [...(celda?.ingredientes || [])],
      pasos: [...(celda?.pasos || [])]
    };

    this.mostrarModalProgramarDia = true;
    this.consultarSugerenciasIAParaSede();
  }

  cerrarModalProgramarMenuDia(): void {
    this.mostrarModalProgramarDia = false;
  }

  /**
   * Llama a `/api/ia/sugerencias-recetas/` que devuelve por defecto los platos
   * estipulados del PAE (creados por el Super Admin + ciclo oficial) junto con
   * las nuevas sugerencias generadas por la IA según el inventario de la sede.
   */
  consultarSugerenciasIAParaSede(): void {
    const idSede = Number(this.programarDiaForm.id_sede || this.sedeSeleccionadaId || 1);
    const ninos = Number(this.programarDiaForm.ninos_presentes || 100);
    const idSeccion = Number(this.programarDiaForm.id_seccion || 1);

    this.cargandoSugerenciasIA = true;

    this.http.post<any>(`${this.apiUrl}/ia/sugerencias-recetas/`, {
      id_sede: idSede,
      ninos_presentes: ninos > 0 ? ninos : 100,
      id_seccion: idSeccion,
      preferencia: this.preferenciaIA || ''
    }).pipe(
      catchError(() => of(null))
    ).subscribe((resp) => {
      this.cargandoSugerenciasIA = false;

      if (resp && (Array.isArray(resp.todas_las_opciones) || Array.isArray(resp.platos_estipulados_pae))) {
        this.platosEstipuladosPAE = resp.platos_estipulados_pae || [];
        this.platosGeneradosIA = resp.sugerencias_ia_estructuradas || [];
        this.opcionesSugeridasIA = resp.todas_las_opciones || [
          ...this.platosEstipuladosPAE,
          ...this.platosGeneradosIA
        ];
        this.textoSugerenciaIA = resp.sugerencias || '';
      } else {
        // Fallback construyendo desde el catálogo global de platos del Super Admin + ciclo oficial PAE
        const platosCatalogo = this.platos.map(p => ({
          id_plato: p.id_plato,
          nombre_plato: p.nombre_plato,
          id_seccion: p.id_seccion || 2,
          componente: p.componente || 'Alimento proteico, Cereal acompañante',
          imagen_url: p.imagen_url,
          ingredientes: (p.receta_componentes || []).map((rc: any) => rc.nombre_ingrediente),
          pasos: (p.pasos_preparacion || []).map((ps: any) => ps.descripcion_paso),
          origen: 'PAE_ESTIPULADO',
          etiqueta: 'Catálogo Global Super Admin (PAE)'
        }));

        const base20 = this.getCatalogo20MenusBasePAE().map(b => ({
          id_plato: null,
          nombre_plato: b.nombre_plato,
          id_seccion: b.seccion === 'Desayuno' ? 1 : b.seccion === 'Merienda' ? 3 : 2,
          componente: `${b.componentes.bebida_leche}, ${b.componentes.proteico}, ${b.componentes.cereal}, ${b.componentes.fruta}`,
          componentes_detalle: b.componentes,
          ingredientes: b.ingredientes,
          pasos: b.pasos,
          origen: 'PAE_ESTIPULADO',
          etiqueta: `Menú Estipulado PAE #${b.numeroMenu} (Por defecto en IA)`
        }));

        const iaExtras = [
          {
            id_plato: null,
            nombre_plato: 'Sugerencia IA: Arroz nutritivo con pollo guisado, bebida láctea y fruta de temporada',
            id_seccion: idSeccion,
            componente: 'Bebida con leche, Alimento proteico, Cereal acompañante, Fruta, Agua',
            componentes_detalle: {
              'Bebida con leche': 'Avena tibia en leche',
              'Alimento proteico': 'Pollo guisado con vegetales',
              'Cereal acompañante': 'Arroz con zanahoria',
              'Fruta': 'Mango / Banano',
              'Agua': 'Agua'
            },
            ingredientes: ['Pollo', 'Arroz', 'Leche', 'Avena', 'Zanahoria', 'Fruta fresca'],
            pasos: [
              'Verificar existencias en inventario de la sede y desinfectar ingredientes.',
              'Cocinar el pollo en guiso natural y preparar el arroz con zanahoria.',
              'Servir con avena en leche, fruta fresca y agua tratada.'
            ],
            origen: 'IA_INVENTARIO',
            etiqueta: 'Generado por IA según Inventario de la Sede'
          },
          {
            id_plato: null,
            nombre_plato: 'Sugerencia IA: Cazuela escolar de lentejas con huevo cocido, arepa y fruta',
            id_seccion: idSeccion,
            componente: 'Bebida con leche, Alimento proteico, Cereal acompañante, Fruta, Agua',
            componentes_detalle: {
              'Bebida con leche': 'Colada de maizena en leche',
              'Alimento proteico': 'Lentejas con huevo cocido',
              'Cereal acompañante': 'Arepa redonda de maíz',
              'Fruta': 'Mandarina',
              'Agua': 'Agua'
            },
            ingredientes: ['Lentejas', 'Huevos', 'Harina de maíz', 'Leche', 'Maizena', 'Mandarina'],
            pasos: [
              'Remojar y cocinar las lentejas con guiso suave.',
              'Cocinar los huevos duros y asar las arepas de maíz.',
              'Acompañar con colada en leche, mandarina y agua potable.'
            ],
            origen: 'IA_INVENTARIO',
            etiqueta: 'Generado por IA según Inventario de la Sede'
          }
        ];

        this.platosEstipuladosPAE = [...platosCatalogo, ...base20];
        this.platosGeneradosIA = iaExtras;
        this.opcionesSugeridasIA = [...iaExtras, ...this.platosEstipuladosPAE];
      }

      if (this.opcionesFiltradasModalProgramar.length > 0 && !this.programarDiaForm.nombre_plato) {
        this.seleccionarOpcionParaDia(this.opcionesFiltradasModalProgramar[0], 0);
      }
      this.cargarCatalogoBasePlatos();
      this.cdr.detectChanges();
    });
  }

  get opcionesFiltradasModalProgramar(): any[] {
    if (this.modoFuenteEleccion === 'PAE_ESTIPULADO') {
      return this.opcionesSugeridasIA.filter(o => o.origen === 'PAE_ESTIPULADO');
    }
    if (this.modoFuenteEleccion === 'IA_INVENTARIO') {
      return this.opcionesSugeridasIA.filter(o => o.origen === 'IA_INVENTARIO');
    }
    return this.opcionesSugeridasIA;
  }

  onPlatoSeleccionadoEnSelect(): void {
    const plato = this.platosEstipuladosPAE.find(p => p.nombre_plato === this.programarDiaForm.nombre_plato)
      || this.catalogoPlatosVista.find(p => p.nombre_plato === this.programarDiaForm.nombre_plato);
    if (plato) {
      this.seleccionarOpcionParaDia(plato, 0);
    }
  }

  seleccionarOpcionParaDia(opcion: any, idx: number): void {
    this.programarDiaForm.opcionSeleccionadaIndex = idx;
    this.programarDiaForm.id_plato = opcion.id_plato || null;
    this.programarDiaForm.nombre_plato = opcion.nombre_plato;
    this.programarDiaForm.origen_eleccion = opcion.origen === 'IA_INVENTARIO' ? 'SUGERENCIA_IA' : 'PAE_ESTIPULADO';

    const det = opcion.componentes_detalle;
    if (det) {
      this.programarDiaForm.bebida_leche = det['Bebida con leche'] || det.bebida_leche || 'Bebida láctea';
      this.programarDiaForm.proteico = det['Alimento proteico'] || det.proteico || 'Proteína';
      this.programarDiaForm.cereal = det['Cereal acompañante'] || det.cereal || 'Cereal';
      this.programarDiaForm.fruta = det['Fruta'] || det.fruta || 'Fruta fresca';
      this.programarDiaForm.agua = det['Agua'] || det.agua || 'Agua';
    } else {
      const extraidos = this.extraerComponentesDesdePlato(opcion.nombre_plato, opcion.componente);
      this.programarDiaForm.bebida_leche = extraidos.bebida_leche;
      this.programarDiaForm.proteico = extraidos.proteico;
      this.programarDiaForm.cereal = extraidos.cereal;
      this.programarDiaForm.fruta = extraidos.fruta;
      this.programarDiaForm.agua = extraidos.agua;
    }

    this.programarDiaForm.ingredientes = Array.isArray(opcion.ingredientes) ? [...opcion.ingredientes] : [];
    this.programarDiaForm.pasos = Array.isArray(opcion.pasos) ? [...opcion.pasos] : [];
  }

  guardarProgramacionDiaSede(): void {
    const idSede = Number(this.programarDiaForm.id_sede || this.sedeSeleccionadaId);
    if (!idSede) {
      this.sweetAlert.warning('Sede requerida', 'Selecciona la sede para la cual vas a programar el menú del día.');
      return;
    }
    if (!this.programarDiaForm.nombre_plato.trim()) {
      this.sweetAlert.warning('Plato requerido', 'Elige un plato estipulado del PAE o una sugerencia de la IA.');
      return;
    }

    const numMenu = Number(this.programarDiaForm.numero_menu_ciclo || 1);
    const seccionNombre = this.getNombreSeccion(this.programarDiaForm.id_seccion);
    const momentoCanon: 'Desayuno' | 'Almuerzo' | 'Merienda' =
      (seccionNombre === 'Desayuno' || seccionNombre === 'Merienda') ? seccionNombre : 'Almuerzo';
    const jornadaNombre = this.jornadas.length > 0
      ? this.getNombreJornada(Number(this.programarDiaForm.id_jornada || this.jornadas[0].id_jornada))
      : 'Jornada Mañana';

    // 1. Validar que la sede maneje el momento seleccionado
    if (!this.sedeManejaMomento(idSede, momentoCanon)) {
      this.sweetAlert.warning(
        'Momento no autorizado en esta sede',
        `Esta sede únicamente atiende: ${this.obtenerMomentosDeSede(idSede).join(', ')}. No es posible programar ${momentoCanon}.`
      );
      return;
    }

    // 2. Validar regla de rotación (no repetir el plato del día anterior)
    const platoAyer = this.obtenerPlatoDiaAnterior(numMenu, momentoCanon);
    if (platoAyer && this.esPlatoBloqueadoPorRotacion(this.programarDiaForm.nombre_plato, numMenu, momentoCanon)) {
      this.sweetAlert.warning(
        'Regla de Rotación PAE',
        `El plato "${this.programarDiaForm.nombre_plato}" fue servido el día anterior (Menú #${numMenu - 1}: ${platoAyer}). La normativa PAE exige rotación de menú para no repetir platos consecutivos. Por favor selecciona otro plato.`
      );
      return;
    }

    // 1. Guardar inmediatamente en la minuta de la sede por momento (Desayuno, Almuerzo o Merienda)
    this.guardarMomentoEnMinutaLocalSede(idSede, numMenu, momentoCanon, {
      momento: momentoCanon,
      numeroMenu: numMenu,
      tiene_menu_registrado: true,
      nombre_plato: this.programarDiaForm.nombre_plato.trim(),
      id_plato: this.programarDiaForm.id_plato || undefined,
      origen: this.programarDiaForm.origen_eleccion as any,
      ninos_presentes: Number(this.programarDiaForm.ninos_presentes || 120),
      estado_aprobacion: 'PENDIENTE',
      motivo_rechazo_o_cancelacion: '',
      usuario_jefa: `${this.currentUser?.nombre || 'Jefa de Cocina'} ${this.currentUser?.apellido || ''}`.trim(),
      componentes: {
        bebida_leche: this.programarDiaForm.bebida_leche || 'Bebida con leche',
        proteico: this.programarDiaForm.proteico || 'Alimento proteico',
        cereal: this.programarDiaForm.cereal || 'Cereal acompañante',
        fruta: this.programarDiaForm.fruta || 'Fruta',
        agua: this.programarDiaForm.agua || 'Agua potable tratada'
      },
      ingredientes: this.programarDiaForm.ingredientes,
      pasos: this.programarDiaForm.pasos
    });

    // 2. Persistir también en el backend (`/api/menus/`) asociado a la sede (incluye contratos multi-sede de la institución)
    const contratosSede = this.resolverContratosDeSede(idSede);
    const contratoSede = contratosSede.find(c => String(c.estado || '').toLowerCase() === 'activo') || contratosSede[0];

    if (contratoSede && this.jornadas.length > 0) {
      this.guardandoMenuDia = true;
      const idSecGuardar = Number(this.programarDiaForm.id_seccion || 1);
      const etiquetaOrigen = this.programarDiaForm.origen_eleccion === 'SUGERENCIA_IA' ? 'Sugerencia IA' : 'Estipulado PAE';
      const infoNutricional = `[SEDE:${idSede}] [SEC:${idSecGuardar}] [MENU_CICLO:${numMenu}] [${etiquetaOrigen}] ${this.programarDiaForm.nombre_plato} | Bebida: ${this.programarDiaForm.bebida_leche} | Proteico: ${this.programarDiaForm.proteico} | Cereal: ${this.programarDiaForm.cereal} | Fruta: ${this.programarDiaForm.fruta}`;

      this.http.post<any>(`${this.apiUrl}/menus/`, {
        id_jornada: Number(this.programarDiaForm.id_jornada || this.jornadas[0].id_jornada),
        fecha: this.programarDiaForm.fecha,
        ninos_presentes: Number(this.programarDiaForm.ninos_presentes || 120),
        id_contrato: Number(contratoSede.id_contrato),
        id_seccion: Number(this.programarDiaForm.id_seccion || 1),
        id_sede: idSede,
        id_plato: this.programarDiaForm.id_plato || null,
        estado: 'Programado',
        informacion_nutricional: infoNutricional
      }).pipe(catchError(() => of(null))).subscribe((resp) => {
        this.guardandoMenuDia = false;
        this.mostrarModalProgramarDia = false;
        this.cargarMenus();
        if (resp) {
          this.sweetAlert.success(
            'Menú del Día Programado',
            `El Menú #${numMenu} (${seccionNombre}) quedó enviado al servidor y ya es visible para aprobación del Supervisor.`
          );
        } else {
          this.sweetAlert.warning(
            'Guardado solo localmente',
            'El servidor rechazó el registro del menú. Verifica el contrato de la sede e intenta nuevamente.'
          );
        }
      });
    } else {
      this.mostrarModalProgramarDia = false;
      this.sweetAlert.warning(
        'Sin contrato activo para enviar al Supervisor',
        'El menú se guardó localmente, pero no se encontró un contrato o jornada para enviarlo al Supervisor PAE.'
      );
      this.cdr.detectChanges();
    }
  }

  verFichaRecetaDia(celda: CeldaDiaMinutaSede): void {
    this.celdaRecetaSeleccionada = celda;
    this.mostrarModalFichaReceta = true;
  }

  cerrarModalFichaReceta(): void {
    this.mostrarModalFichaReceta = false;
    this.celdaRecetaSeleccionada = null;
  }

  // ============================================================
  // MÉTODOS AUXILIARES Y CRUD DE TABLAS SECUNDARIAS
  // ============================================================

  get contratosOpciones(): any[] {
    return this.contratos.map(c => ({
      ...c,
      label: `Contrato #${c.id_contrato} - ${c.institucion || c.operador || 'PAE'}`
    }));
  }

  get menusOpciones(): any[] {
    return this.menusDiarios.map(m => ({
      ...m,
      label: `Menú #${m.id_menu} (${m.fecha})`
    }));
  }

  get detalleMenusOpciones(): any[] {
    return this.menusDiarios.map(m => ({
      ...m,
      label: `#${m.id_menu} (${m.fecha})`
    }));
  }

  getNombreJornada(id: number): string {
    const j = this.jornadas.find(x => x.id_jornada == id);
    return j ? j.nombre_jornada : `Jornada #${id}`;
  }

  getNombreSeccion(id: any): string {
    if (!id) return 'Desconocida';
    const s = this.seccionesMenu.find(x => x.id_seccion == id);
    if (s) return s.nombre_seccion;
    if (Number(id) === 1) return 'Desayuno';
    if (Number(id) === 2) return 'Almuerzo';
    if (Number(id) === 3) return 'Merienda';
    return 'Desconocida';
  }

  getNombrePlato(id: number): string {
    const p = this.platos.find(x => x.id_plato == id);
    return p ? p.nombre_plato : `Plato #${id}`;
  }

  getNombreManipuladora(id: number): string {
    const u = this.usuariosManipuladoras.find(x => x.id_usuario_manipuladora == id);
    return u ? u.nombre : `Usuario #${id}`;
  }

  private autoSeleccionarSemanaConMenus(): void {
    if (!this.esSupervisor) return;
    const actualTiene = this.semanaActualMinuta?.dias.some(d => d.tiene_menu_registrado);
    if (actualTiene) return;
    if (this.tieneMenusSiguienteSemana) {
      this.semanaSeleccionada = 5;
      return;
    }
    const lunesCiclo = this.obtenerLunesInicioCicloActual();
    for (const s of [4, 3, 2, 1]) {
      const l = new Date(lunesCiclo.getFullYear(), lunesCiclo.getMonth(), lunesCiclo.getDate() + (s - 1) * 7);
      if (this.construirSemanaPorLunes(l, s).dias.some(d => d.tiene_menu_registrado)) {
        this.semanaSeleccionada = s;
        return;
      }
    }
  }

  cargarMenus(silencioso: boolean = false): void {
    const opts = silencioso ? { headers: { 'X-Skip-Loader': 'true' } } : {};
    this.http.get<any[]>(`${this.apiUrl}/menus/?page_size=500`, opts).subscribe({
      next: (data) => {
        this.menusDiarios = Array.isArray(data) ? data : (data as any).results || [];
        this.autoSeleccionarSemanaConMenus();
        this.cdr.detectChanges();
      },
      error: (err) => console.error('Error al cargar menús:', err)
    });
  }

  cargarPlatos(): void {
    this.http.get<any[]>(`${this.apiUrl}/platos/`).subscribe({
      next: (data) => {
        this.platos = Array.isArray(data) ? data : (data as any).results || [];
        this.cdr.detectChanges();
      },
      error: (err) => console.error('Error al cargar platos:', err)
    });
  }

  cargarPreparaciones(): void {
    this.http.get<any[]>(`${this.apiUrl}/preparacion-asignada/`).subscribe({
      next: (data) => {
        const raw = Array.isArray(data) ? data : (data as any).results || [];
        this.preparacionesAsignadas = raw.map((p: any) => ({
          ...p,
          nombre_menu: `Menú #${p.id_menu}`,
          nombre_plato: this.getNombrePlato(p.id_plato),
          manipuladora: this.getNombreManipuladora(p.id_usuario_manipuladora)
        }));
        this.cdr.detectChanges();
      },
      error: (err) => console.error('Error al cargar preparaciones:', err)
    });
  }

  cambiarPestana(pestana: 'minuta' | 'menus' | 'platos' | 'preparaciones'): void {
    this.pestanaActiva = pestana;
    this.cerrarFormulario();
  }

  abrirFormulario(): void {
    if (this.pestanaActiva === 'minuta' || this.pestanaActiva === 'menus') {
      this.abrirModalProgramarMenuDia();
      return;
    }
    this.esEdicion = false;
    this.idEditando = null;
    this.limpiarFormularios();
    this.mostrarFormulario = true;
  }

  abrirEdicion(item: any): void {
    this.esEdicion = true;
    this.mostrarFormulario = true;

    if (this.pestanaActiva === 'menus') {
      this.idEditando = item.id_menu;
      this.menuForm = { ...item };
    } else if (this.pestanaActiva === 'platos') {
      this.idEditando = item.id_plato;
      this.platoForm = { ...item };
    } else if (this.pestanaActiva === 'preparaciones') {
      this.idEditando = item.id_preparacion_asignada;
      this.preparacionForm = {
        id_menu: item.id_menu,
        id_plato: item.id_plato,
        id_usuario_manipuladora: item.id_usuario_manipuladora,
        fecha: item.fecha,
        hora_programada: item.hora_programada,
        estado_preparacion: item.estado_preparacion,
        observaciones: item.observaciones
      };
    }
  }

  cerrarFormulario(): void {
    this.mostrarFormulario = false;
    this.esEdicion = false;
    this.idEditando = null;
    this.limpiarFormularios();
  }

  limpiarFormularios(): void {
    this.menuForm = {
      id_jornada: null,
      fecha: '',
      ninos_presentes: null,
      id_contrato: null,
      id_seccion: 1,
      id_sede: this.sedeSeleccionadaId,
      id_plato: null,
      estado: 'Programado',
      informacion_nutricional: ''
    };
    this.platoForm = { id_seccion: null, nombre_plato: '', componente: '' };
    this.preparacionForm = {
      id_menu: null,
      id_plato: null,
      id_usuario_manipuladora: null,
      fecha: '',
      hora_programada: '',
      estado_preparacion: 'Pendiente',
      observaciones: ''
    };
  }

  guardarTodo(): void {
    if (this.pestanaActiva === 'menus') {
      if (!this.menuForm.id_jornada || !this.menuForm.fecha || !this.menuForm.ninos_presentes || !this.menuForm.id_contrato) {
        this.sweetAlert.warning('Campos obligatorios', 'Por favor completa todos los campos obligatorios.');
        return;
      }

      const body = {
        id_jornada: Number(this.menuForm.id_jornada),
        fecha: this.menuForm.fecha,
        ninos_presentes: Number(this.menuForm.ninos_presentes),
        id_contrato: Number(this.menuForm.id_contrato),
        id_seccion: Number(this.menuForm.id_seccion || 1),
        id_sede: Number(this.menuForm.id_sede || this.sedeSeleccionadaId),
        id_plato: this.menuForm.id_plato ? Number(this.menuForm.id_plato) : null,
        estado: this.menuForm.estado || 'Programado',
        informacion_nutricional: this.menuForm.informacion_nutricional || 'Estandarizado PAE'
      };

      const req = (this.esEdicion && this.idEditando)
        ? this.http.put(`${this.apiUrl}/menus/${this.idEditando}/`, body)
        : this.http.post(`${this.apiUrl}/menus/`, body);

      req.subscribe({
        next: () => { this.cargarMenus(); this.cerrarFormulario(); },
        error: () => this.sweetAlert.error('Error', 'Error al guardar el menú.')
      });
    } else if (this.pestanaActiva === 'preparaciones') {
      if (!this.preparacionForm.id_menu || !this.preparacionForm.id_plato || !this.preparacionForm.id_usuario_manipuladora || !this.preparacionForm.fecha || !this.preparacionForm.hora_programada) {
        this.sweetAlert.warning('Campos obligatorios', 'Completa todos los campos obligatorios.');
        return;
      }

      const body = {
        id_menu: Number(this.preparacionForm.id_menu),
        id_plato: Number(this.preparacionForm.id_plato),
        id_usuario_manipuladora: Number(this.preparacionForm.id_usuario_manipuladora),
        fecha: this.preparacionForm.fecha,
        hora_programada: this.preparacionForm.hora_programada,
        estado_preparacion: this.preparacionForm.estado_preparacion || 'Pendiente',
        observaciones: this.preparacionForm.observaciones || 'Sin observaciones'
      };

      const req = (this.esEdicion && this.idEditando)
        ? this.http.put(`${this.apiUrl}/preparacion-asignada/${this.idEditando}/`, body)
        : this.http.post(`${this.apiUrl}/preparacion-asignada/`, body);

      req.subscribe({
        next: () => { this.cargarPreparaciones(); this.cerrarFormulario(); },
        error: () => this.sweetAlert.error('Error', 'Error al guardar la preparación.')
      });
    }
  }

  eliminarItem(lista: any[], item: any): void {
    let endpoint = '';
    let id = null;

    if (this.pestanaActiva === 'menus') { endpoint = 'menus'; id = item.id_menu; }
    else if (this.pestanaActiva === 'platos') { endpoint = 'platos'; id = item.id_plato; }
    else if (this.pestanaActiva === 'preparaciones') { endpoint = 'preparacion-asignada'; id = item.id_preparacion_asignada; }

    if (!id) return;

    this.http.delete(`${this.apiUrl}/${endpoint}/${id}/`).subscribe({
      next: () => {
        if (this.pestanaActiva === 'menus') this.cargarMenus();
        else if (this.pestanaActiva === 'platos') this.cargarPlatos();
        else if (this.pestanaActiva === 'preparaciones') this.cargarPreparaciones();
      },
      error: (err) => console.error('Error al eliminar:', err)
    });
  }

  abrirDetalle(plato: any): void {
    this.platoSeleccionado = plato;
    this.mostrarDetallePlato = true;
    this.cargarDetallesPlato(plato.id_plato);
  }

  cerrarDetalle(): void {
    this.mostrarDetallePlato = false;
    this.platoSeleccionado = null;
    this.detallesPlato = [];
  }

  cargarDetallesPlato(idPlato: number): void {
    this.http.get<any[]>(`${this.apiUrl}/detalle-platos/`).subscribe({
      next: (data) => {
        const todos = Array.isArray(data) ? data : (data as any).results || [];
        this.detallesPlato = todos.filter((d: any) => d.id_plato == idPlato);
        this.cdr.detectChanges();
      },
      error: (err) => console.error('Error al cargar detalles del plato:', err)
    });
  }

  guardarDetalle(): void {
    if (!this.detalleForm.id_menu || !this.platoSeleccionado) return;

    const body = {
      id_menu: Number(this.detalleForm.id_menu),
      id_plato: Number(this.platoSeleccionado.id_plato),
      porcion_por_nino: Number(this.detalleForm.porcion_por_nino) || 1,
      total_a_preparar: Number(this.detalleForm.total_a_preparar) || 100,
      unidad_total: this.detalleForm.unidad_total || 'raciones',
      estado_preparacion: 'Pendiente'
    };

    this.http.post(`${this.apiUrl}/detalle-platos/`, body).subscribe({
      next: () => {
        this.cargarDetallesPlato(this.platoSeleccionado.id_plato);
        this.detalleForm = { id_menu: null, porcion_por_nino: null, total_a_preparar: null, unidad_total: 'raciones', estado_preparacion: 'Pendiente' };
      }
    });
  }

  eliminarDetalle(idDetalle: number): void {
    this.http.delete(`${this.apiUrl}/detalle-platos/${idDetalle}/`).subscribe({
      next: () => this.cargarDetallesPlato(this.platoSeleccionado.id_plato)
    });
  }
}