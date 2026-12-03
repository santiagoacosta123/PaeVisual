import { ChangeDetectorRef, Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { Subscription, forkJoin, merge, of } from 'rxjs';
import { catchError, map, skip, toArray } from 'rxjs/operators';
import { environment } from '../../environments/environment';
import { SweetAlertService } from '../sweet-alert.service';
import { EntregasService } from '../services/entregas.service';
import { AuthService, InstitucionAsignada } from '../core/auth/auth.service';
import { FacturasCompraService, InventarioCentralItem } from '../services/facturas-compra.service';
import { SiraeLoaderComponent } from '../shared';
import type {
  TipoMercadoOpcion,
  CalculoAbastecimientoResponse,
  CalculoEntregaSoporte,
  ProductoCalculado,
  DespachoLotePayload,
} from '../features/entregas/services/entregas.service';

// ===================== TIPOS =====================
interface Opcion { id: number; nombre: string; }

interface FilaEntrega {
  id?: number; idIngrediente: number | null; idTipoMercado: number | null;
  ingrediente: string; tipoMercado: string; categoria: 'Granos' | 'Perecederos';
  frecuencia: string; cantidad: number; unidad: string;
  fechaRecepcion: string; fechaVencimiento: string;          // YYYY-MM-DD
  codigo?: string; lote?: string; destino?: string; hora?: string; responsable?: string; estadoEntrega?: string;
  fechaRegistro?: string;     // día en que se hizo el registro
  loteRegistro?: string;      // igual para los productos guardados juntos
  cantidadRecibida?: number | null;
  cantidadRechazada?: number | null;
  motivoRechazo?: string;
  usuarioReceptorNombre?: string;
  documentoEntrega?: string;
  idCalculoEntrega?: number;
}

interface ProductoCatalogo {
  id: number; nombre: string; categoria: string; unidad: string;
  idTipoMercado: number | null; tipoMercado?: string;
  imagen?: string | null;
}
interface GrupoPagina { nombre: string; emoji: string; total: number; productos: ProductoCatalogo[]; }
interface CategoriaOpcion { nombre: string; emoji: string; total: number; }
interface DiaCalendario {
  iso: string; numero: number; enMes: boolean; esHoy: boolean; seleccionado: boolean;
  entregas: number; estado: 'Vigente' | 'Próximo a vencer' | 'Vencido' | null; vencen: number;
}
interface RegistroDia {
  codigo: string; descripcion: string; estado: string; destino: string; hora: string;
  responsable: string; fechaRegistro: string; items: FilaEntrega[];
}
interface EntradaFila { idIngrediente: number | null; cantidad: number | null; unidad: string; perecedero: boolean; }
interface EnvioRegistro {
  id: number; idInstitucion: number | null; ingrediente: string; cantidad: number; unidad: string;
  destino: string; fechaSalida: string; fechaEntrega: string; enviadoEl: string; responsable?: string;
}
interface ItemInventario {
  producto: ProductoCatalogo; cantidad: number; unidad: string;
  estado: string | null; motivo: '' | 'Agotado' | 'Sin entradas';
}
interface ExtraEntrada {
  destino: string;
  responsable: string;
  hora: string;
  fechaRegistro?: string;
  loteRegistro?: string;
  estadoAprobacion?: string;
  motivoRechazo?: string;
}
interface ResumenEntradaProducto { clave: string; ingrediente: string; unidad: string; cantidad: number; veces: number; }
interface GrupoEntrada {
  clave: string; destino: string; fechaRegistro: string; fechaRecepcion: string; hora: string;
  responsable: string; items: FilaEntrega[]; productos: ResumenEntradaProducto[];
  estadoAprobacion?: 'ACEPTADA' | 'RECHAZADA' | 'CON_NOVEDAD' | 'EN_PROCESO';
  motivoRechazo?: string;
  documentoEntrega?: string;
  idCalculoEntrega?: number;
  primerIdEntrega?: number;
}
interface EnvioConfirmado {
  id?: number;
  id_temporal: number;
  id_institucion: number;
  id_sede?: number;
  id_ingrediente: number;
  id_tipo_mercado: number;
  ingrediente_nombre: string;
  cantidad: number;
  unidad: string;
  fecha_entrega: string;
  fecha_salida: string;
  fecha_vencimiento: string;
  frecuencia: string;
  destino: string;
  responsable: string;
  created_at: string;
  lote_registro: string;
  documento_entrega?: string;
  id_calculo_entrega?: number;
}
interface GrupoEnvio { clave: string; destino: string; fechaSalida: string; fechaEntrega: string; responsable: string; items: EnvioRegistro[]; }

interface DetalleProducto {
  clave: string; ingrediente: string; categoria: string; tipoMercado: string; unidad: string;
  cantidad: number; veces: number; vencimiento: string; estado: string; frecuencia: string; lotes: string[];
  disponible: number | null; unidadDisponible: string;
  estadoAprobacion?: 'ACEPTADA' | 'RECHAZADA' | 'CON_NOVEDAD' | 'EN_PROCESO';
  cantidadRecibida?: number | null;
  cantidadRechazada?: number | null;
  motivoRechazo?: string;
}

type FiltroMercado = 'Todos' | 'Granos' | 'Perecederos';

@Component({
  selector: 'app-registrar-entrega-alimentos',
  standalone: true,
  imports: [CommonModule, FormsModule, SiraeLoaderComponent],
  templateUrl: './registrar-entrega-alimentos.html',
  styleUrls: ['./registrar-entrega-alimentos.css'],
})
export class RegistrarEntregaAlimentosComponent implements OnInit, OnDestroy {
  // Vista integrada con fondo dinámico del layout SIRAE

  // ===================== CATÁLOGOS =====================
  ingredientes: Opcion[] = [];
  tiposMercado: Opcion[] = [];
  cargandoCatalogos = true;
  private saldosInventario = new Map<number, number>();
  private unidadesInventario = new Map<number, string>();
  private categoriasInventario = new Map<number, string>();
  private tiposInventario = new Map<number, string>();
  private imagenesInventario = new Map<number, string>();
  private imagenesPorNombre = new Map<string, string>();

  private readonly tiposBase: Opcion[] = [{ id: 1, nombre: 'Perecedero' }, { id: 2, nombre: 'No perecedero' }];
  private readonly unidadPorDefecto: Record<string, string> = { Aceite: 'Litros', Leche: 'Litros', Huevos: 'Unidades' };
  private readonly claveCacheTipos = 'sirae_cache_tipos_mercado';

  // ===================== HISTORIAL =====================
  private readonly urlEntregas = `${environment.apiUrl}/entregas/`;
  cargandoHistorial = false;
  errorHistorial = false;
  private entregasRaw: any[] = [];
  private readonly claveEnviosPendientes = 'sirae_envios_confirmados_pendientes';
  private enviosPendientes: EnvioConfirmado[] = this.leerCache<EnvioConfirmado[]>(this.claveEnviosPendientes) ?? [];
  private ultimaConsultaHistorial = 0;
  private idEnvioTemporal = 0;
  historial: FilaEntrega[] = [];
  historialEnvios: EnvioRegistro[] = [];

  // ===================== INSTITUCIÓN ACTIVA =====================
  institucionActiva: InstitucionAsignada | null = null;
  idInstitucion: number | null = null;
  idSede: number | null = null;             // viene de ?sede=ID
  sedesInstitucion: { id_sede: number; nombre_sede: string }[] = [];
  ahoraTexto = '';
  private subInstitucion?: Subscription;
  private subSede?: Subscription;
  private subRuta?: Subscription;
  private reloj?: ReturnType<typeof setInterval>;

  // ===== NUEVO: actualización automática del estado (En proceso -> Aceptada) =====
  private pollingHistorial?: ReturnType<typeof setInterval>;
  private readonly alVolver = () => { if (!document.hidden) this.cargarHistorial(); };
  private readonly alCambiarStorage = (ev: StorageEvent) => {
    if (ev.key === null || ev.key === 'sirae_recepciones_admin') this.cargarHistorial();
  };
  // ===== FIN NUEVO =====

  // ===================== FILTROS Y PAGINACIÓN =====================
  textoFiltro = '';
  filtroMercado: FiltroMercado = 'Todos';
  categoriaMenu = 'Todos';
  paginaActual = 1;
  readonly porPagina = 4;

  constructor(
    private entregasService: EntregasService,
    private alertas: SweetAlertService,
    private http: HttpClient,
    private facturasCompraService: FacturasCompraService,
    private authService: AuthService,
    private cdr: ChangeDetectorRef,
    private route: ActivatedRoute,
  ) { }

  ngOnInit(): void {
    this.tiposMercado = this.leerCache<Opcion[]>(this.claveCacheTipos) ?? this.tiposBase;

    this.institucionActiva = this.authService.obtenerInstitucionActiva();
    this.idInstitucion = this.institucionActiva?.id_institucion ?? this.authService.obtenerUsuario()?.id_institucion ?? null;
    const sedeActual = this.authService.obtenerSedeActiva();
    this.idSede = sedeActual?.id_sede ?? null;
    this.cargarSedesInstitucion();

    this.subInstitucion = this.authService.institucionActiva$.pipe(skip(1)).subscribe(institucion => {
      this.institucionActiva = institucion;
      this.idInstitucion = institucion?.id_institucion ?? this.authService.obtenerUsuario()?.id_institucion ?? null;
      this.cargarSedesInstitucion();
      this.cargarHistorial();
      this.actualizarCalculoAbastecimiento();
      this.cdr.markForCheck();
    });

    this.subSede = this.authService.sedeActiva$.pipe(skip(1)).subscribe(sede => {
      this.idSede = sede?.id_sede ?? null;
      this.cargarHistorial();
      this.actualizarCalculoAbastecimiento();
      this.cdr.markForCheck();
    });

    this.subRuta = this.route.queryParamMap.subscribe(params => {
      const sede = Number(params.get('sede'));
      const idSede = Number.isInteger(sede) && sede > 0 ? sede : null;
      if (params.has('sede') && idSede !== this.idSede) {
        this.idSede = idSede;
        this.cargarHistorial();
        this.actualizarCalculoAbastecimiento();
      }
      const reponer = params.get('reponer');
      if (reponer) { this.textoFiltro = reponer; }
      this.cargarSedesInstitucion();
      this.cdr.markForCheck();
    });

    this.actualizarReloj();
    this.reloj = setInterval(() => { this.actualizarReloj(); this.cdr.markForCheck(); }, 60_000);

    // ===== NUEVO: revisa el servidor cada 8 s en segundo plano (sin activar skeleton global) =====
    this.pollingHistorial = setInterval(() => {
      if (document.hidden || this.guardandoEntrada || this.guardandoEnvio) return;
      this.cargarHistorial(true);
    }, 8_000);
    document.addEventListener('visibilitychange', this.alVolver);
    window.addEventListener('focus', this.alVolver);
    window.addEventListener('storage', this.alCambiarStorage);
    // ===== FIN NUEVO =====

    this.cargarHistorial();
    this.cargarCatalogos();
    this.actualizarCalculoAbastecimiento();
  }

  ngOnDestroy(): void {
    this.subInstitucion?.unsubscribe();
    this.subSede?.unsubscribe();
    this.subRuta?.unsubscribe();
    this.subCalculoAbastecimiento?.unsubscribe();
    this.subSoporteCalculo?.unsubscribe();
    if (this.reloj !== undefined) clearInterval(this.reloj);

    // ===== NUEVO =====
    if (this.pollingHistorial !== undefined) clearInterval(this.pollingHistorial);
    document.removeEventListener('visibilitychange', this.alVolver);
    window.removeEventListener('focus', this.alVolver);
    window.removeEventListener('storage', this.alCambiarStorage);
    // ===== FIN NUEVO =====
  }

  @HostListener('document:keydown.escape')
  alPresionarEsc(): void {
    if (this.mostrarModalSoporte) this.mostrarModalSoporte = false;
    else if (this.detalleEntrada) this.cerrarDetalleEntrada();
    else if (this.mostrarModalInventario) this.mostrarModalInventario = false;
    else if (this.mostrarModalEntrada && !this.guardandoEntrada) this.mostrarModalEntrada = false;
    else this.modalDiaAbierto = false;
  }

  cargarSedesInstitucion(): void {
    const idInst = this.idInstitucion;
    if (!idInst) {
      this.sedesInstitucion = [];
      return;
    }
    this.http.get<any>(`${environment.apiUrl}/sedes/?id_institucion=${idInst}`).pipe(
      catchError(() => of([]))
    ).subscribe(resp => {
      const lista = Array.isArray(resp) ? resp : (resp?.results ?? []);
      this.sedesInstitucion = lista.map((s: any) => ({
        id_sede: Number(s.id_sede ?? s.id),
        nombre_sede: s.nombre_sede ?? s.nombre ?? `Sede ${s.id_sede ?? s.id}`,
      }));
      if (!this.idSede && this.sedesInstitucion.length > 0) {
        const principal = this.sedesInstitucion.find(s =>
          (s.nombre_sede || '').toLowerCase().includes('principal')
        ) || this.sedesInstitucion[0];
        if (principal) {
          this.idSede = principal.id_sede;
          this.authService.establecerSedeActiva({
            id_sede: principal.id_sede,
            nombre_sede: principal.nombre_sede,
            id_institucion: this.idInstitucion ?? undefined,
            nombre_institucion: this.nombreInstitucion,
          });
          this.cargarHistorial();
          this.actualizarCalculoAbastecimiento();
        }
      }
      this.cdr.markForCheck();
    });
  }

  cambiarSedeDespacho(nuevaSede: number | null): void {
    const sedeDestino = nuevaSede != null
      ? this.sedesInstitucion.find(s => s.id_sede === nuevaSede)
      : (this.sedesInstitucion.find(s => (s.nombre_sede || '').toLowerCase().includes('principal')) || this.sedesInstitucion[0]);

    if (sedeDestino) {
      this.idSede = sedeDestino.id_sede;
      this.authService.establecerSedeActiva({
        id_sede: sedeDestino.id_sede,
        nombre_sede: sedeDestino.nombre_sede ?? 'Sede Principal',
        id_institucion: this.idInstitucion ?? undefined,
        nombre_institucion: this.nombreInstitucion,
      });
    }
    this.cargarHistorial();
    this.actualizarCalculoAbastecimiento();
    this.cdr.markForCheck();
  }

  // Una sola función de seguimiento para todas las listas de la plantilla
  trackPor(_: number, x: any): any {
    return x.idIngrediente ?? x.producto?.id ?? x.clave ?? x.iso ?? x.codigo ?? x.id ?? x.nombre
      ?? `${x.ingrediente}-${x.fechaRecepcion}-${x.cantidad}`;
  }

  // ===================== DATOS DE LA INSTITUCIÓN =====================
  get nombreInstitucion(): string {
    const u = this.authService.obtenerUsuario();
    return this.institucionActiva?.nombre_institucion ?? u?.institucion_nombre ?? u?.institucion ?? 'Institución';
  }

  get nombreSede(): string {
    const sedeEncontrada = this.institucionActiva?.sedes?.find(s => Number(s.id_sede ?? s.id) === this.idSede)
      ?? this.sedesInstitucion.find(s => Number(s.id_sede) === this.idSede);
    return sedeEncontrada?.nombre_sede ?? this.authService.obtenerSedeActiva()?.nombre_sede ?? 'Sede Principal';
  }

  get destinosDisponibles(): string[] {
    if (this.idInstitucion === null) return [];
    const inst = this.nombreInstitucion;
    const sedes = this.institucionActiva?.sedes ?? [];
    if (this.idSede !== null) {
      const sede = sedes.find(s => Number(s.id_sede ?? s.id) === this.idSede);
      return [sede?.nombre_sede ? `${inst} - ${sede.nombre_sede}` : inst];
    }
    return [inst, ...sedes.filter(s => s.nombre_sede).map(s => `${inst} - ${s.nombre_sede}`)];
  }

  private actualizarReloj(): void {
    this.ahoraTexto = new Date().toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });
  }

  // ===================== CACHÉ LOCAL =====================
  private guardarCache(clave: string, datos: unknown): void {
    try { localStorage.setItem(clave, JSON.stringify(datos)); } catch { /* sin espacio o bloqueado */ }
  }

  private leerCache<T>(clave: string): T | null {
    try {
      const v = JSON.parse(localStorage.getItem(clave) || 'null');
      return Array.isArray(v) && v.length > 0 ? (v as T) : null;
    } catch { return null; }
  }

  // ===================== UTILIDADES =====================
  private datosInstitucion(destino?: string): { id_institucion?: number; id_sede?: number } {
    const inst = this.institucionActiva?.id_institucion ?? this.idInstitucion ?? undefined;
    const elegido = destino ?? this.entradaDestino;
    const sede = this.institucionActiva?.sedes?.find(s => elegido.endsWith(` - ${s.nombre_sede}`));
    const idSede = sede ? Number(sede.id_sede ?? sede.id) : (this.idSede ?? this.sedeEfectivaId ?? undefined);
    return { ...(inst !== undefined ? { id_institucion: inst } : {}), ...(idSede !== undefined ? { id_sede: idSede } : {}) };
  }

  private soloDeInstitucion(lista: any[]): any[] {
    return lista.filter(item => {
      const refInst = item.id_institucion ?? (typeof item.institucion === 'object' && item.institucion
        ? item.institucion.id_institucion ?? item.institucion.id : item.institucion);
      if (this.idInstitucion !== null && refInst != null && Number(refInst) !== this.idInstitucion) return false;
      if (this.idSede === null) return true;

      const refSede = item.id_sede ?? (typeof item.sede === 'object' && item.sede ? item.sede.id_sede ?? item.sede.id : item.sede);
      if (refSede != null) return Number(refSede) === this.idSede;
      const destino = typeof item.destino === 'string' ? item.destino : '';
      return destino.includes(' - ') && this.norm(destino).endsWith(this.norm(` - ${this.nombreSede}`));
    });
  }

  private norm(v: string): string {
    return (v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  }

  private claveTipoMercado(valor: string | null | undefined): 'perecedero' | 'no perecedero' | null {
    const normalizado = this.norm(valor ?? '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
    if (normalizado.startsWith('no perecedero') || normalizado.startsWith('grano')) return 'no perecedero';
    if (normalizado.startsWith('perecedero')) return 'perecedero';
    return null;
  }

  private tipoConservacionVisible(valor: string | null | undefined): string {
    const clave = this.claveTipoMercado(valor);
    if (clave === 'no perecedero') return 'No perecedero';
    if (clave === 'perecedero') return 'Perecedero';
    return valor?.trim() ?? '';
  }

  // Acepta texto o un objeto { nombre }. Un número (id) no es un nombre.
  private texto(v: any): string {
    if (v == null || typeof v === 'number') return '';
    return typeof v === 'object' ? String(v.nombre ?? v.name ?? '') : String(v);
  }

  private soloFecha(v: any): string { return String(v ?? '').substring(0, 10); }

  // Fecha local de un valor del servidor (si trae hora UTC la pasa a hora local)
  private fechaLocalDe(v: any): string {
    const s = String(v ?? '');
    if (!s.includes('T')) return s.substring(0, 10);
    const d = new Date(s);
    return isNaN(d.getTime()) ? s.substring(0, 10) : this.aISO(d);
  }

  // "7:50 a. m." a partir de "07:50:00" o de una fecha ISO
  private horaDe(v: any): string {
    const s = String(v ?? '');
    if (!s) return '';
    const d = s.includes('T') ? new Date(s) : new Date(`1970-01-01T${s}`);
    return isNaN(d.getTime()) ? '' : d.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', hour12: true });
  }

  // Libras, Kg, Litros y Unidades se mantienen separadas (no se mezclan)
  private normalizarUnidad(v: string): string {
    const u = (v || '').toLowerCase().trim();
    if (u.includes('libra') || u === 'lb' || u === 'lbs') return 'Libras';
    if (u.includes('kg') || u.includes('kilo')) return 'Kg';
    if (u.includes('lit') || u === 'l') return 'Litros';
    if (u.includes('unid') || u === 'ud') return 'Unidades';
    return v || '';
  }

  private aISO(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  private sumarDiasISO(iso: string, dias: number): string {
    const d = new Date(iso + 'T00:00:00');
    d.setDate(d.getDate() + dias);
    return this.aISO(d);
  }

  private fechaVencimientoParaEnvio(producto: ProductoCatalogo, fechaVencimiento?: string): string {
    const hoy = this.fechaHoy();
    const fechaNormalizada = this.soloFecha(fechaVencimiento);
    if (fechaNormalizada && fechaNormalizada >= hoy) return fechaNormalizada;
    return this.sumarDiasISO(hoy, this.esPerecedero(producto) ? 7 : 90);
  }

  private diasEntre(desde: string, hasta: string): number {
    return Math.round((new Date(hasta + 'T00:00:00').getTime() - new Date(desde + 'T00:00:00').getTime()) / 86400000);
  }

  // "Cada 8 días" -> 8 | "Semanal" -> 7 | "Quincenal" -> 15 | "Mensual" -> 30
  private diasDeFrecuencia(texto: string): number | null {
    const t = (texto || '').toLowerCase();
    const num = t.match(/\d+/);
    if (num) return Number(num[0]);
    if (t.includes('seman')) return 7;
    if (t.includes('quinc')) return 15;
    if (t.includes('mens')) return 30;
    return t.includes('dia') ? 1 : null;
  }

  private describirError(error: any): string {
    const cuerpo = typeof error?.error === 'string' ? error.error : JSON.stringify(error?.error ?? '');
    const limpiar = (v: string) => v.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    switch (error?.status) {
      case 0: return 'no hay conexión con el servidor (¿está encendido el backend?)';
      case 401: return 'la sesión expiró; inicia sesión de nuevo';
      case 403: return 'no tienes permiso para esta acción (403)';
      case 404: return 'la ruta no existe en el servidor (404); revisa la URL de la API';
      case 400: return `el servidor rechazó los datos (400): ${cuerpo.slice(0, 160)}`;
      case 500: {
        const titulo = limpiar(cuerpo.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '');
        const excepcion = limpiar(cuerpo.match(/<pre class="exception_value">([\s\S]*?)<\/pre>/i)?.[1] ?? '');
        const d = [titulo, excepcion].filter(Boolean).join(': ') || (cuerpo.startsWith('<') ? '' : limpiar(cuerpo));
        return d ? `error 500 del servidor: ${d.slice(0, 220)}` : 'error 500 del servidor';
      }
      default: return error?.status ? `error ${error.status} del servidor` : 'error desconocido';
    }
  }

  fechaHoy(): string { return this.aISO(new Date()); }

  fechaCorta(iso: string): string {
    if (!iso) return '';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }

  fechaDiaModal(iso: string): string {
    if (!iso) return '';
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  // ===================== CARGA DE CATÁLOGOS =====================
  cargarCatalogos(): void {
    this.cargandoCatalogos = true;
    this.ingredientes = [];
    this.saldosInventario.clear();
    this.unidadesInventario.clear();
    this.categoriasInventario.clear();
    this.tiposInventario.clear();
    this.imagenesInventario.clear();
    this.imagenesPorNombre.clear();
    forkJoin([
      this.facturasCompraService.getInventarioCentral(),
      this.entregasService.cargarTiposMercado(),
    ]).subscribe({
      next: ([inventarioCentral, tiposMercado]: readonly [InventarioCentralItem[], TipoMercadoOpcion[]]) => {
        // 1. Mapear inventario central (cantidades, unidades, tipos y posibles fotos)
        for (const item of inventarioCentral) {
          const id = item.id_ingrediente;
          this.saldosInventario.set(id, Number(item.cantidad_disponible) || 0);
          this.unidadesInventario.set(id, item.unidad_medida_abreviatura || item.unidad_medida_nombre || 'Kg');
          this.categoriasInventario.set(id, item.categoria_nombre || 'General');
          this.tiposInventario.set(id, this.tipoConservacionVisible(item.tipo_conservacion));
          if (item.imagen_ingrediente && item.imagen_ingrediente.trim()) {
            this.imagenesInventario.set(id, item.imagen_ingrediente.trim());
            if (item.ingrediente_nombre) {
              this.imagenesPorNombre.set(this.norm(item.ingrediente_nombre), item.imagen_ingrediente.trim());
              this.imagenesPorNombre.set(this.norm(item.ingrediente_nombre.replace(/[()]/g, '')), item.imagen_ingrediente.trim());
            }
          }
        }

        this.ingredientes = inventarioCentral.map(item => ({
          id: item.id_ingrediente,
          nombre: item.ingrediente_nombre || `Ingrediente ${item.id_ingrediente}`,
        }));
        this.tiposMercado = tiposMercado.length ? tiposMercado : this.tiposBase;
        if (tiposMercado.length) this.guardarCache(this.claveCacheTipos, tiposMercado);
        this.terminarCatalogos();

        // 2. Completar imágenes faltantes en segundo plano sin bloquear la vista ni el skeleton global
        this.http.get<any>(`${environment.apiUrl}/ingredientes/`, {
          headers: { 'X-Skip-Loader': 'true' }
        }).pipe(catchError(() => of([]))).subscribe((ingredientesRaw: any) => {
          const listaIngredientes: any[] = Array.isArray(ingredientesRaw)
            ? ingredientesRaw
            : (ingredientesRaw?.results ?? ingredientesRaw?.data ?? []);
          let huboNuevasFotos = false;
          for (const ing of listaIngredientes) {
            const id = Number(ing.id_ingrediente ?? ing.id);
            const foto = typeof ing.imagen_ingrediente === 'string' && ing.imagen_ingrediente.trim()
              ? ing.imagen_ingrediente.trim()
              : (typeof ing.imagen === 'string' ? ing.imagen.trim() : '');
            const nom = (ing.nombre_ingrediente || ing.nombre || '').trim();
            if (id && foto && !this.imagenesInventario.has(id)) {
              this.imagenesInventario.set(id, foto);
              huboNuevasFotos = true;
            }
            if (nom && foto && !this.imagenesPorNombre.has(this.norm(nom))) {
              this.imagenesPorNombre.set(this.norm(nom), foto);
              this.imagenesPorNombre.set(this.norm(nom.replace(/[()]/g, '')), foto);
              huboNuevasFotos = true;
            }
          }
          if (huboNuevasFotos) this.cdr.markForCheck();
        });
      },
      error: error => {
        console.error('Error al cargar el inventario central para registrar entregas:', error);
        void this.alertas.error('No se pudo cargar el catálogo',
          `No se pudo cargar el inventario central: ${this.describirError(error)}. No se mostrarán productos desactualizados.`);
        this.terminarCatalogos();
      },
    });
  }

  private terminarCatalogos(): void {
    this.cargandoCatalogos = false;
    this.reconstruirHistorial();
    this.cdr.markForCheck();
  }

  // ===================== CARGA DEL HISTORIAL (entradas y envíos) =====================
  cargarHistorial(esSegundoPlano = false): void {
    this.cargandoHistorial = !esSegundoPlano && this.entregasRaw.length === 0 && this.historialEnvios.length === 0;
    this.errorHistorial = false;

    const idPedido = this.idInstitucion, sedePedida = this.idSede;
    const consulta = ++this.ultimaConsultaHistorial;
    const esConsultaActual = () => consulta === this.ultimaConsultaHistorial
      && idPedido === this.idInstitucion && sedePedida === this.idSede;
    let params = new HttpParams();
    if (idPedido != null) params = params.set('id_institucion', idPedido);
    if (sedePedida != null) params = params.set('id_sede', sedePedida);

    const opciones = esSegundoPlano
      ? { params, headers: { 'X-Skip-Loader': 'true' } }
      : { params };

    this.http.get<any>(this.urlEntregas, opciones).subscribe({
      next: respuesta => {
        if (!esConsultaActual()) return;
        const datos = Array.isArray(respuesta) ? respuesta
          : respuesta?.results ?? respuesta?.data ?? respuesta?.entregas ?? [];
        const lista = this.soloDeInstitucion(Array.isArray(datos) ? datos : []);
        this.aplicarHistorial(this.conciliarEnvios(lista));
        this.cargandoHistorial = false;
        this.cdr.markForCheck();
      },
      error: error => {
        if (!esConsultaActual()) return;
        console.error('Error al consultar entregas:', error);
        this.cargandoHistorial = false;
        this.errorHistorial = this.entregasRaw.length === 0;
        this.cdr.markForCheck();
      },
    });
  }

  private aplicarHistorial(lista: any[]): void {
    this.entregasRaw = lista;
    this.historialEnvios = this.registrosEnvioDe(lista.filter(item => this.esEnvio(item)));
    this.reconstruirHistorial();
  }

  private conciliarEnvios(lista: any[]): any[] {
    const pendientes = this.enviosPendientes.filter(envio =>
      envio.id_institucion === this.idInstitucion && (this.idSede == null || envio.id_sede === this.idSede));
    const porId = new Map(pendientes.filter(envio => envio.id != null).map(envio => [envio.id, envio]));
    const confirmados = new Set<EnvioConfirmado>();
    const servidor = lista.map(item => {
      const envio = porId.get(Number(item.id_entrega ?? item.id));
      if (!envio) return item;
      confirmados.add(envio);
      return {
        ...envio,
        ...item,
        fecha_salida: item.fecha_salida || envio.fecha_salida,
        destino: item.destino || envio.destino,
        responsable: item.responsable || item.responsable_nombre || envio.responsable,
        documento_entrega: item.documento_entrega || envio.documento_entrega,
        id_calculo_entrega: item.id_calculo_entrega ?? envio.id_calculo_entrega,
      };
    });
    if (confirmados.size) {
      this.enviosPendientes = this.enviosPendientes.filter(envio => !confirmados.has(envio));
      this.guardarCache(this.claveEnviosPendientes, this.enviosPendientes.filter(envio => envio.id != null));
    }
    return [
      ...pendientes.filter(envio => envio.id != null && !confirmados.has(envio)),
      ...servidor,
    ];
  }

  // ===== NUEVO: también refresca el modal de detalle si está abierto =====
  private reconstruirHistorial(): void {
    this.historial = this.entregasRaw.map(i => this.aFila(i));
    this.seleccionados = this.seleccionados.map(s => {
      if (s.idIngrediente == null) return s;
      const p = this.catalogoMenu.find(item => item.id === s.idIngrediente);
      const ultima = this.ultimaEntradaDe(s.idIngrediente);
      return {
        ...s,
        ...(p ? {
          ingrediente: p.nombre,
          tipoMercado: p.tipoMercado ?? ultima?.tipoMercado ?? s.tipoMercado,
          categoria: this.esPerecedero(p) ? 'Perecederos' : 'Granos',
          unidad: p.unidad || s.unidad,
          cantidad: this.totalDisponible(p),
        } : {}),
        fechaVencimiento: p ? this.fechaVencimientoParaEnvio(p, ultima?.fechaVencimiento ?? s.fechaVencimiento) : s.fechaVencimiento,
      };
    });

    if (this.detalleEntrada) {
      const actual = this.gruposEntradas.find(g => g.clave === this.detalleEntrada!.clave);
      if (actual) {
        this.detalleEntrada = actual;
        this.detalleLista = this.armarDetalle(actual);
      }
    }
  }
  // ===== FIN NUEVO =====

  private ultimaEntradaDe(idIngrediente: number | null): FilaEntrega | undefined {
    return this.historial
      .filter(e => e.idIngrediente === idIngrediente)
      .sort((a, b) => b.fechaRecepcion.localeCompare(a.fechaRecepcion) || ((b.id ?? 0) - (a.id ?? 0)))[0];
  }

  private claveProducto(id: number | null | undefined, nombre: string): string {
    const n = this.norm(nombre);
    const idFinal = id ?? this.ingredientes.find(i => this.norm(i.nombre) === n)?.id ?? null;
    return idFinal != null ? `id:${idFinal}` : `n:${n}`;
  }

  private recepcionAdminDe(item: any): any {
    try {
      const recepciones = JSON.parse(localStorage.getItem('sirae_recepciones_admin') || '{}');
      const id = item.id ?? item.id_entrega;
      if (id != null && recepciones[`id:${id}`]) {
        return recepciones[`id:${id}`];
      }
      const ing = this.texto(item.ingrediente_nombre) || this.texto(item.ingrediente) || '';
      const fecha = this.soloFecha(item.fecha_entrega ?? item.fecha_recepcion ?? item.fechaRecepcion);
      const cant = Number(item.cantidad) || 0;
      if (ing && fecha) {
        const k = `${ing.toLowerCase().trim()}|${fecha}|${cant}`;
        if (recepciones[k]) return recepciones[k];
      }
      return undefined;
    } catch {
      return undefined;
    }
  }

  private aFila(item: any): FilaEntrega {
    const idIngrediente = item.id_ingrediente ?? (typeof item.ingrediente === 'number' ? item.ingrediente : item.ingrediente?.id);
    const idTipo = item.id_tipo_mercado ?? (typeof item.tipo_mercado === 'number' ? item.tipo_mercado : item.tipo_mercado?.id);

    const ingrediente = this.texto(item.ingrediente_nombre) || this.texto(item.nombre_ingrediente) || this.texto(item.ingrediente)
      || this.ingredientes.find(i => i.id === idIngrediente)?.nombre || '';
    const tipoMercado = this.texto(item.tipo_mercado_nombre) || this.texto(item.nombre_tipo_mercado) || this.texto(item.tipo_mercado)
      || this.tiposMercado.find(t => t.id === idTipo)?.nombre || '';

    const nm = tipoMercado.toLowerCase();
    const perecedero = nm.includes('perecedero') && !nm.includes('no perecedero');
    const idIng = idIngrediente != null ? Number(idIngrediente) : (this.ingredientes.find(i => i.nombre === ingrediente)?.id ?? null);
    const idTip = idTipo != null ? Number(idTipo) : (this.tiposMercado.find(t => t.nombre === tipoMercado)?.id ?? null);

    const fechaRecepcion = this.soloFecha(item.fecha_entrega ?? item.fecha_recepcion ?? item.fechaRecepcion);
    const destinoItem = this.texto(item.destino) || this.texto(item.destino_nombre) || this.texto(item.institucion);
    const extra = this.extraDe(item.id ?? item.id_entrega, idIng, fechaRecepcion, Number(item.cantidad) || 0, destinoItem);
    const responsableObs = String(item.observaciones ?? '').match(/Responsable:\s*(.+)/i)?.[1]?.trim() ?? '';

    const recepcionAdmin = this.recepcionAdminDe(item);
    const estadoReal = (item.estado && item.estado !== 'EN_TRANSITO' && item.estado !== '')
      ? item.estado
      : (recepcionAdmin?.estado || item.estado || extra?.estadoAprobacion || 'EN_TRANSITO');

    const cantRec = item.cantidad_recibida != null
      ? Number(item.cantidad_recibida)
      : (recepcionAdmin?.cantidad_recibida != null ? Number(recepcionAdmin.cantidad_recibida) : null);

    const cantRech = item.cantidad_rechazada != null
      ? Number(item.cantidad_rechazada)
      : (recepcionAdmin?.cantidad_rechazada != null ? Number(recepcionAdmin.cantidad_rechazada) : null);

    const motRech = item.motivo_rechazo || recepcionAdmin?.motivo_rechazo || extra?.motivoRechazo || '';
    const receptorNombre = item.usuario_receptor_nombre || recepcionAdmin?.usuario_receptor_nombre || '';

    return {
      id: item.id_entrega ?? item.id, idIngrediente: idIng, idTipoMercado: idTip, ingrediente, tipoMercado,
      categoria: perecedero ? 'Perecederos' : 'Granos',
      frecuencia: item.frecuencia || '',
      cantidad: Number(item.cantidad) || 0,
      unidad: item.unidad || '',
      fechaRecepcion,
      fechaVencimiento: this.soloFecha(item.fecha_vencimiento ?? item.fechaVencimiento),
      codigo: item.codigo ?? item.codigo_entrega ?? '',
      lote: item.lote ?? item.numero_lote ?? '',
      destino: this.texto(item.destino) || this.texto(item.destino_nombre) || this.texto(item.institucion) || extra?.destino || '',
      hora: this.horaDe(item.hora_salida ?? item.hora ?? item.hora_registro ?? item.created_at ?? item.fecha_creacion) || extra?.hora || '',
      // Primero lo que escribió quien hizo la entrada o envío
      responsable: this.texto(item.responsable) || this.texto(item.responsable_nombre) || responsableObs || this.responsableEnvioGuardado(item) || extra?.responsable || this.texto(item.usuario) || '',
      estadoEntrega: estadoReal,
      fechaRegistro: this.fechaLocalDe(item.created_at ?? item.fecha_creacion) || extra?.fechaRegistro || '',
      loteRegistro: item.lote_registro ?? extra?.loteRegistro ?? '',
      cantidadRecibida: cantRec,
      cantidadRechazada: cantRech,
      motivoRechazo: motRech,
      usuarioReceptorNombre: receptorNombre,
      documentoEntrega: this.texto(item.documento_entrega ?? item.documentoEntrega),
      idCalculoEntrega: Number(item.id_calculo_entrega ?? item.idCalculoEntrega) || undefined,
    };
  }

  private registrosEnvioDe(lista: any[]): EnvioRegistro[] {
    const nombreRef = (v: any): string =>
      typeof v === 'string' ? v : (v && typeof v === 'object' ? v.nombre_institucion ?? v.nombre ?? v.nombre_ingrediente ?? '' : '');

    return lista.flatMap((item, index) => {
      const ref = item.id_institucion ?? item.institucion;
      const idInst = typeof ref === 'object' && ref ? ref.id_institucion ?? ref.id : ref;
      const sede = item.sede_nombre || nombreRef(item.id_sede ?? item.sede);
      const nombre = item.institucion_nombre || nombreRef(ref) || item.destino_nombre || item.destino || '';
      if ((idInst == null || idInst === '') && !nombre) return [];

      return [{
        id: Number(item.id_entrega ?? item.id ?? item.id_temporal ?? index),
        idInstitucion: idInst == null ? null : Number(idInst),
        ingrediente: item.ingrediente_nombre || item.nombre_ingrediente || nombreRef(item.ingrediente)
          || this.ingredientes.find(i => i.id === Number(item.id_ingrediente ?? item.ingrediente))?.nombre || '',
        cantidad: item.cantidad == null || item.cantidad === '' ? 0 : Number(item.cantidad),
        unidad: item.unidad ?? '',
        // Primero lo que escribió quien envió; "usuario" (quien inició sesión) solo como último recurso
        responsable: this.texto(item.responsable) || this.texto(item.responsable_nombre)
          || (String(item.observaciones ?? '').match(/Responsable:\s*(.+)/i)?.[1]?.trim() ?? '')
          || this.responsableEnvioGuardado(item) || this.texto(item.usuario),
        destino: item.destino || (sede ? `${nombre} - ${sede}` : nombre),
        fechaSalida: this.soloFecha(item.fecha_salida ?? item.fecha_entrega),
        fechaEntrega: this.soloFecha(item.fecha_entrega),
        enviadoEl: this.soloFecha(item.created_at ?? item.fecha_creacion ?? item.fecha_entrega),
      }];
    });
  }

  // ===================== HISTORIAL AGRUPADO =====================
  // Entradas ordenadas por la fecha de entrada elegida (la más reciente primero)
  get entradasHistorial(): FilaEntrega[] {
    return [...this.historial].sort((a, b) =>
      b.fechaRecepcion.localeCompare(a.fechaRecepcion)
      || (b.fechaRegistro || '').localeCompare(a.fechaRegistro || '')
      || ((b.id ?? 0) - (a.id ?? 0)));
  }

  // Cantidad de productos distintos que se han registrado (el mismo producto cuenta una sola vez)
  get totalProductosRegistrados(): number {
    return new Set(this.historial.map(e => this.claveProducto(e.idIngrediente, e.ingrediente))).size;
  }

  // Un solo registro por fecha de entrada y destino; el mismo producto (y unidad) se suma en una sola línea
  get gruposEntradas(): GrupoEntrada[] {
    const mapa = new Map<string, GrupoEntrada>();
    for (const e of this.entradasHistorial) {
      const destino = e.destino || this.nombreInstitucion;
      const clave = `${e.fechaRecepcion}|${this.norm(destino)}`;
      let g = mapa.get(clave);
      if (!g) {
        g = {
          clave, destino, fechaRegistro: e.fechaRegistro || e.fechaRecepcion, fechaRecepcion: e.fechaRecepcion,
          hora: '', responsable: '', items: [], productos: []
        };
        mapa.set(clave, g);
      }
      g.responsable ||= e.responsable || '';
      g.hora ||= e.hora || '';
      if (!g.primerIdEntrega && e.id && (e.documentoEntrega || e.idCalculoEntrega)) {
        g.primerIdEntrega = e.id;
        g.documentoEntrega = e.documentoEntrega;
        g.idCalculoEntrega = e.idCalculoEntrega;
      }
      g.items.push(e);
    }

    const grupos = Array.from(mapa.values());
    for (const g of grupos) {
      g.items.sort((a, b) => a.ingrediente.localeCompare(b.ingrediente, 'es'));
      const totales = new Map<string, ResumenEntradaProducto>();
      for (const e of g.items) {
        const unidad = this.normalizarUnidad(e.unidad) || e.unidad;
        const k = `${this.claveProducto(e.idIngrediente, e.ingrediente)}|${unidad}`;
        const r = totales.get(k) ?? { clave: k, ingrediente: e.ingrediente, unidad, cantidad: 0, veces: 0 };
        r.cantidad = Math.round((r.cantidad + e.cantidad) * 100) / 100;
        r.veces++;
        totales.set(k, r);
      }
      g.productos = Array.from(totales.values());
      g.estadoAprobacion = this.estadoAprobacionGrupo(g);
    }
    return grupos;
  }

  // Envíos agrupados por fecha y destino
  get gruposEnvios(): GrupoEnvio[] {
    const mapa = new Map<string, GrupoEnvio>();
    for (const v of this.historialEnvios) {
      const fecha = v.fechaSalida || v.fechaEntrega;
      const resp = v.responsable || '';
      const clave = `${fecha}|${this.norm(v.destino)}|${this.norm(resp)}`;
      let g = mapa.get(clave);
      if (!g) {
        g = { clave, destino: v.destino, fechaSalida: v.fechaSalida, fechaEntrega: v.fechaEntrega, responsable: resp, items: [] };
        mapa.set(clave, g);
      }
      g.responsable ||= resp;
      g.items.push(v);
    }
    const grupos = Array.from(mapa.values());
    grupos.forEach(g => g.items.sort((a, b) => a.ingrediente.localeCompare(b.ingrediente, 'es')));
    // El envío más reciente primero
    return grupos.sort((a, b) => (b.fechaEntrega || b.fechaSalida).localeCompare(a.fechaEntrega || a.fechaSalida));
  }

  // ----- Entradas compactas: se ven las más recientes; el detalle se abre al tocarlas -----
  readonly limiteEntradas = 4;
  verTodasEntradas = false;

  // ----- Buscar por fecha (calendario junto al Historial) -----
  filtroFecha = '';

  alElegirFecha(iso: string): void {
    this.filtroFecha = iso || '';
    if (!iso) return;
    const [anio, mes] = iso.split('-').map(Number);
    this.mesCalendario = new Date(anio, mes - 1, 1);   // el calendario salta a ese mes
    this.diaSeleccionado = iso;
  }

  get entradasFiltradas(): GrupoEntrada[] {
    const todos = this.gruposEntradas;
    return this.filtroFecha ? todos.filter(g => g.fechaRecepcion === this.filtroFecha) : todos;
  }

  get gruposEntradasVisibles(): GrupoEntrada[] {
    const todos = this.entradasFiltradas;
    return this.verTodasEntradas ? todos : todos.slice(0, this.limiteEntradas);
  }

  // "Arroz 2 Kg · galletas 6 Kg · +1 más"
  resumenEntrada(g: GrupoEntrada): string {
    const partes = g.productos.slice(0, 3).map(p => `${this.nombreMostrado(p.ingrediente)} ${p.cantidad} ${p.unidad}`);
    return partes.join(' · ') + (g.productos.length > 3 ? ` · +${g.productos.length - 3} más` : '');
  }

  diaDe(iso: string): string { return (iso || '').split('-')[2] ?? ''; }

  mesCortoDe(iso: string): string {
    return ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'][Number((iso || '').split('-')[1]) - 1] ?? '';
  }

  // ----- Textos de cantidad: "Tienes 8 kg de arroz" -----
  unidadTexto(unidad: string, cantidad = 2): string {
    const u = this.normalizarUnidad(unidad);
    const uno = Math.abs(cantidad) === 1;
    if (u === 'Kg') return 'kg';
    if (u === 'Libras') return uno ? 'libra' : 'libras';
    if (u === 'Litros') return uno ? 'litro' : 'litros';
    if (u === 'Unidades') return uno ? 'unidad' : 'unidades';
    return unidad || '';
  }

  nombreMinuscula(nombre: string): string { return this.nombreMostrado(nombre).toLowerCase(); }

  // ===================== ESTADO DE APROBACIÓN (SUPERVISIÓN) =====================
  // ===== NUEVO: reconoce más variantes de estado que puede devolver el servidor =====
  estadoAprobacionEntrega(estado?: string): 'ACEPTADA' | 'RECHAZADA' | 'CON_NOVEDAD' | 'EN_PROCESO' {
    const e = this.norm(estado || '').toUpperCase().replace(/[\s-]+/g, '_');
    if (!e) return 'EN_PROCESO';
    if (/^(EN_|PENDIENTE|TRANSITO)/.test(e)) return 'EN_PROCESO';
    if (/^(NO_APROB|NO_ACEPT|RECHAZ)/.test(e)) return 'RECHAZADA';
    if (/NOVEDAD|PARCIAL|OBSERV/.test(e)) return 'CON_NOVEDAD';
    if (/^(RECIB|APROB|ACEPT|ENTREGAD|CONFIRM|COMPLET)/.test(e)) return 'ACEPTADA';
    return 'EN_PROCESO';
  }
  // ===== FIN NUEVO =====

  estadoAprobacionGrupo(g: GrupoEntrada): 'ACEPTADA' | 'RECHAZADA' | 'CON_NOVEDAD' | 'EN_PROCESO' {
    if (!g?.items || g.items.length === 0) return 'EN_PROCESO';
    const estados = g.items.map(item => this.estadoAprobacionEntrega(item.estadoEntrega));
    if (estados.every(est => est === 'ACEPTADA')) return 'ACEPTADA';
    if (estados.every(est => est === 'RECHAZADA')) return 'RECHAZADA';
    if (estados.includes('CON_NOVEDAD') || (estados.includes('ACEPTADA') && estados.includes('RECHAZADA'))) {
      return 'CON_NOVEDAD';
    }
    return 'EN_PROCESO';
  }

  textoBadgeAprobacion(estado: string | undefined): string {
    switch (estado) {
      case 'ACEPTADA': return 'Aceptada';
      case 'RECHAZADA': return 'Rechazada';
      case 'CON_NOVEDAD': return 'Con novedad';
      case 'EN_PROCESO':
      default:
        return 'En proceso';
    }
  }

  claseBadgeAprobacion(estado: string | undefined): string {
    switch (estado) {
      case 'ACEPTADA':
        return 'border-[#2B5424]/30 bg-[#eaf2e8] text-[#2B5424]';
      case 'RECHAZADA':
        return 'border-red-200 bg-red-50 text-red-700';
      case 'CON_NOVEDAD':
        return 'border-orange-200 bg-orange-50 text-orange-700';
      case 'EN_PROCESO':
      default:
        return 'border-[#F5B81F]/30 bg-[#fdf3d7] text-[#7a5a0b]';
    }
  }

  iconoBadgeAprobacion(estado: string | undefined): string {
    switch (estado) {
      case 'ACEPTADA': return 'check_circle';
      case 'RECHAZADA': return 'cancel';
      case 'CON_NOVEDAD': return 'warning';
      case 'EN_PROCESO':
      default:
        return 'schedule';
    }
  }

  claseBordeTarjetaEntrada(g: GrupoEntrada): string {
    const sel = g.fechaRecepcion === this.diaSeleccionado;
    const est = g.estadoAprobacion || this.estadoAprobacionGrupo(g);
    if (sel) {
      switch (est) {
        case 'ACEPTADA': return 'border-[#2B5424] ring-2 ring-[#2B5424]/30';
        case 'RECHAZADA': return 'border-red-400 ring-2 ring-red-200';
        case 'CON_NOVEDAD': return 'border-orange-400 ring-2 ring-orange-200';
        case 'EN_PROCESO':
        default:
          return 'border-[#F5B81F] ring-2 ring-[#F5B81F]/30';
      }
    }
    switch (est) {
      case 'ACEPTADA': return 'border-[#2B5424]/30 hover:border-[#2B5424]';
      case 'RECHAZADA': return 'border-red-200 hover:border-red-400';
      case 'CON_NOVEDAD': return 'border-orange-200 hover:border-orange-400';
      case 'EN_PROCESO':
      default:
        return 'border-[#F5B81F]/30 hover:border-[#F5B81F]';
    }
  }


  // ----- Detalle de una entrada (al tocar su tarjeta en el Historial) -----
  detalleEntrada: GrupoEntrada | null = null;
  detalleLista: DetalleProducto[] = [];

  responsableManual = '';

  abrirDetalleEntrada(g: GrupoEntrada): void {
    this.responsableManual = '';
    this.detalleEntrada = g;
    this.detalleLista = this.armarDetalle(g);
  }

  cerrarDetalleEntrada(): void { this.detalleEntrada = null; this.detalleLista = []; }

  // Para entradas antiguas que se guardaron sin responsable: se escribe aquí y queda guardado en este navegador
  asignarResponsableEntrada(): void {
    const g = this.detalleEntrada;
    const nombre = this.responsableManual.trim();
    if (!g || !nombre) return;
    for (const e of g.items) {
      const extra: ExtraEntrada = { destino: g.destino, responsable: nombre, hora: e.hora || g.hora, fechaRegistro: e.fechaRegistro || g.fechaRegistro };
      if (e.id != null) this.extras[`id:${e.id}`] = extra;
      this.extras[this.claveCompuesta(e.idIngrediente, e.fechaRecepcion, e.cantidad)] = extra;
      this.extras[`${e.idIngrediente}|${e.fechaRecepcion}`] = extra;
    }
    this.extras[`dia:${g.fechaRecepcion}|${this.norm(g.destino)}`] = { destino: g.destino, responsable: nombre, hora: g.hora, fechaRegistro: g.fechaRegistro };
    this.guardarCache(this.claveExtras, this.extras);
    this.reconstruirHistorial();
    const actualizado = this.gruposEntradas.find(x => x.clave === g.clave);
    if (actualizado) this.abrirDetalleEntrada(actualizado);
    this.cdr.markForCheck();
  }

  private armarDetalle(g: GrupoEntrada): DetalleProducto[] {
    const mapa = new Map<string, DetalleProducto>();
    for (const e of g.items) {
      const unidad = this.normalizarUnidad(e.unidad) || e.unidad;
      const k = `${this.claveProducto(e.idIngrediente, e.ingrediente)}|${unidad}`;
      const d = mapa.get(k) ?? {
        clave: k, ingrediente: e.ingrediente,
        categoria: this.categoriaDe(e.ingrediente, this.categoriasInventario.get(e.idIngrediente ?? -1)),
        tipoMercado: this.tipoConservacionVisible(e.tipoMercado), unidad, cantidad: 0, veces: 0,
        vencimiento: '', estado: '', frecuencia: e.frecuencia, lotes: [],
        disponible: e.idIngrediente != null && this.saldosInventario.has(e.idIngrediente) ? this.saldosInventario.get(e.idIngrediente)! : null,
        unidadDisponible: this.unidadesInventario.get(e.idIngrediente ?? -1) ?? unidad,
        estadoAprobacion: this.estadoAprobacionEntrega(e.estadoEntrega),
        cantidadRecibida: e.cantidadRecibida,
        cantidadRechazada: e.cantidadRechazada,
        motivoRechazo: e.motivoRechazo,
      };
      d.cantidad = Math.round((d.cantidad + e.cantidad) * 100) / 100;
      d.veces++;
      if (e.fechaVencimiento && (!d.vencimiento || e.fechaVencimiento < d.vencimiento)) { d.vencimiento = e.fechaVencimiento; d.estado = this.estadoDe(e); }
      if (e.lote && !d.lotes.includes(e.lote)) d.lotes.push(e.lote);
      mapa.set(k, d);
    }

    // ===== NUEVO: el estado de cada producto considera TODAS sus filas, no solo la primera =====
    for (const d of mapa.values()) {
      const filas = g.items.filter(e =>
        `${this.claveProducto(e.idIngrediente, e.ingrediente)}|${this.normalizarUnidad(e.unidad) || e.unidad}` === d.clave);
      d.estadoAprobacion = this.estadoAprobacionGrupo({ ...g, items: filas });
    }
    // ===== FIN NUEVO =====

    return Array.from(mapa.values());
  }

  // Desde el "Registro del día": abre el formulario con esa fecha
  registrarEnDia(): void {
    this.modalDiaAbierto = false;
    this.abrirModalEntrada(this.diaSeleccionado);
  }

  fueEnviado(nombre: string): boolean {
    return this.historialEnvios.some(e => e.ingrediente === nombre);
  }

  tieneEntradas(p: ProductoCatalogo): boolean {
    return this.saldosInventario.has(p.id);
  }

  totalDisponible(p: ProductoCatalogo): number {
    return this.saldosInventario.get(p.id) ?? 0;
  }

  // ===================== BARRA VERDE DE EXISTENCIAS Y FACTURA (tarjetas) =====================
  /** Producto con más existencias: la barra verde se calcula contra él. */
  private get stockMaximo(): number {
    return Math.max(1, ...Array.from(this.saldosInventario.values()));
  }

  /** Porcentaje (0–100) de la barra verde de existencias. */
  porcentajeStock(cantidad: number): number {
    return Math.min(100, Math.round(((Number(cantidad) || 0) / this.stockMaximo) * 100));
  }

  /** Color de la barra: poco = rojo (bajo), intermedio = amarillo (medio), bien = verde (alto). */
  nivelStock(cantidad: number): 'bajo' | 'medio' | 'alto' {
    const pct = this.porcentajeStock(cantidad);
    return pct <= 25 ? 'bajo' : pct <= 60 ? 'medio' : 'alto';
  }

  /** Fila de la factura que corresponde a este producto (undefined si no está). */
  seleccionDe(p: ProductoCatalogo): FilaEntrega | undefined {
    return this.seleccionados.find(s => s.idIngrediente === p.id);
  }

  // ===================== INVENTARIO (ventana emergente) =====================
  mostrarModalInventario = false;

  private get itemsInventario(): ItemInventario[] {
    return this.catalogoMenu.map(p => {
      const cantidad = this.totalDisponible(p);
      const ultima = this.ultimaEntradaDe(p.id);
      const motivo: ItemInventario['motivo'] = !this.tieneEntradas(p) ? 'Sin entradas' : cantidad <= 0 ? 'Agotado' : '';
      return { producto: p, cantidad, unidad: p.unidad, estado: ultima ? this.estadoDe(ultima) : null, motivo };
    }).sort((a, b) => a.producto.categoria.localeCompare(b.producto.categoria, 'es')
      || this.nombreMostrado(a.producto.nombre).localeCompare(this.nombreMostrado(b.producto.nombre), 'es'));
  }

  get inventarioDisponible(): ItemInventario[] { return this.itemsInventario.filter(i => i.motivo === ''); }
  get inventarioNoDisponible(): ItemInventario[] { return this.itemsInventario.filter(i => i.motivo !== ''); }

  // ===================== MENÚ: emojis, imágenes y categorías =====================
  emojiDe(nombre: string): string {
    const n = (nombre || '').toLowerCase();
    const mapa: [string[], string][] = [
      [['arroz', 'avena'], '🌾'], [['frijol', 'lenteja', 'garbanzo', 'arveja'], '🫘'], [['pasta', 'espagueti', 'fideo'], '🍝'],
      [['harina', 'maíz', 'maiz'], '🌽'], [['azúcar', 'azucar'], '🍬'], [['sal'], '🧂'], [['aceite'], '🫒'], [['panela'], '🍯'],
      [['leche'], '🥛'], [['queso'], '🧀'], [['huevo'], '🥚'], [['pollo', 'pechuga'], '🍗'], [['carne', 'res', 'cerdo'], '🥩'],
      [['pescado', 'atún', 'atun'], '🐟'], [['papa', 'yuca'], '🥔'], [['plátano', 'platano', 'banano'], '🍌'],
      [['zanahoria'], '🥕'], [['tomate'], '🍅'], [['cebolla'], '🧅'], [['manzana'], '🍎'], [['naranja'], '🍊'], [['lechuga', 'verdura'], '🥬'],
    ];
    return mapa.find(([claves]) => claves.some(k => n.includes(k)))?.[1] ?? '🍽️';
  }

  // Lo más específico primero ("molida" antes que "carne", "deslactosad" antes que "leche")
  private readonly imagenesProducto: [string, string][] = [
    ['molida', 'molida.png'], ['carne', 'carne.png'], ['tocino', 'tocino.png'], ['huevo', 'huevos.png'], ['aceite', 'aceite.png'],
    ['platano', 'platano.png'], ['arroz', 'arroz.png'], ['frijol', 'frijoles.png'], ['harina', 'harina.png'],
    ['deslactosad', 'deslatosada.png'], ['leche', 'leche.png'], ['queso', 'queso.png'],
  ];

  // Imagen desde Cloudinary o desde public/ (null = se usa el emoji).
  imagenDe(nombre: string, producto?: ProductoCatalogo | null): string | null {
    if (producto?.imagen && producto.imagen.trim()) {
      return producto.imagen.trim();
    }
    const n = this.norm(nombre);
    const nLimpio = this.norm((nombre || '').replace(/[()]/g, ''));
    const imgCloudinary = this.imagenesPorNombre.get(n)
      ?? this.imagenesPorNombre.get(nLimpio)
      ?? (producto?.id != null ? this.imagenesInventario.get(producto.id) : null);
    if (imgCloudinary && imgCloudinary.trim()) {
      return imgCloudinary.trim();
    }
    const hallada = this.imagenesProducto.find(([clave]) => n.includes(clave) || nLimpio.includes(clave));
    return hallada ? '/' + hallada[1] : null;
  }

  // Imágenes de categorías (archivos dentro de /public).
  // Las claves van en minúscula y sin tildes: la función las normaliza.
  private readonly imagenesCategoria: Record<string, string> = {
    'todos': 'plato.png',
    'granos': 'granoss.png',
    'granos y cereales': 'granoss.png',
    'despensa': 'sal.png',
    'lacteos': 'lacteo.png',
    'mecato': 'mecato.png',
    'carnes': 'carne.png',
    'huevos': 'huevos.png',
    'verduras': 'verduras.png',
    'frutas': 'frutas.png',
    'otros': 'otros.png',
  };

  imagenCategoria(nombre: string): string | null {
    const archivo = this.imagenesCategoria[this.norm(nombre)];
    return archivo ? '/' + archivo : null;
  }

  categoriaDe(nombre: string, categoriaOriginal?: string): string {
    const n = this.norm(nombre || '');

    // 1. Verduras, hortalizas, tubérculos y hierbas culinarias (guascas, acelga, apio, espinaca, cilantro, ajo, etc.)
    if (
      [
        'guascas', 'guasca', 'papa', 'yuca', 'zanahoria', 'tomate', 'cebolla', 'lechuga',
        'ahuyama', 'auyama', 'repollo', 'pepino', 'habichuela', 'acelga', 'espinaca',
        'apio', 'cilantro', 'ajo', 'pimenton', 'pimentón', 'aguacate', 'remolacha',
        'coliflor', 'brocoli', 'brócoli', 'calabaza', 'verdura', 'hortaliza', 'tuberculo',
        'platano', 'plátano'
      ].some(k => n.includes(k))
    ) {
      return 'Verduras';
    }

    // 2. Frutas (frescas y pulpas: banano, guayaba, mango, lulo, etc.)
    if (
      [
        'fruta', 'banano', 'guayaba', 'mango', 'lulo', 'manzana', 'naranja', 'mandarina',
        'papaya', 'pina', 'piña', 'maracuya', 'maracuyá', 'fresa', 'mora', 'pera',
        'melon', 'melón', 'sandia', 'sandía', 'uva', 'limon', 'limón', 'durazno'
      ].some(k => n.includes(k))
    ) {
      return 'Frutas';
    }

    // 3. Carnes, pescados y aves (proteínas cárnicas)
    if (
      [
        'carne', 'res', 'cerdo', 'pollo', 'pechuga', 'pescado', 'atun', 'atún',
        'tocino', 'jamon', 'jamón', 'chorizo', 'molida', 'albondiga', 'albóndiga',
        'salchicha', 'filete', 'lomo', 'costilla', 'visceras', 'hígado', 'higado'
      ].some(k => n.includes(k))
    ) {
      return 'Carnes';
    }

    // 4. Huevos
    if (n.includes('huevo')) {
      return 'Huevos';
    }

    // 5. Granos, pastas y cereales
    if (
      [
        'arroz', 'frijol', 'fríjol', 'lenteja', 'garbanzo', 'arveja', 'pasta', 'fideo',
        'espagueti', 'cabello de angel', 'cabello de ángel', 'harina', 'avena', 'maiz',
        'maíz', 'cebada', 'trigo', 'cereal', 'quinoa', 'galleta', 'galletas'
      ].some(k => n.includes(k))
    ) {
      return 'Granos y cereales';
    }

    // 6. Despensa, abarrotes y condimentos (chocolate, arequipe, bocadillo, aceite, panela, sal, azúcar, vinagre, mayonesa, etc.)
    if (
      [
        'chocolate', 'arequipe', 'bocadillo', 'quesillo', 'azucar', 'azúcar', 'sal',
        'aceite', 'panela', 'cafe', 'café', 'vinagre', 'oregano', 'orégano',
        'condimento', 'color', 'especias', 'mayonesa', 'salsa', 'polvo de hornear',
        'dulce', 'postre'
      ].some(k => n.includes(k))
    ) {
      return 'Despensa';
    }

    // 7. Lácteos genuinos (leche, queso, yogur, mantequilla, cuajada)
    if (
      ['leche', 'queso', 'yogur', 'yogurt', 'mantequilla', 'cuajada', 'suero'].some(k => n.includes(k))
    ) {
      return 'Lácteos';
    }

    // 8. Respaldo por categoría original si no coincide con los anteriores
    const cOrg = this.norm(categoriaOriginal || '');
    if (categoriaOriginal && !['general', 'otros', '', 'null', 'undefined'].includes(cOrg)) {
      if (cOrg.includes('verdura') || cOrg.includes('hortaliza')) return 'Verduras';
      if (cOrg.includes('fruta')) return 'Frutas';
      if (cOrg.includes('carn') || cOrg.includes('pollo') || cOrg.includes('pescad')) return 'Carnes';
      if (cOrg.includes('huevo')) return 'Huevos';
      if (cOrg.includes('grano') || cOrg.includes('cereal') || cOrg.includes('pasta')) return 'Granos y cereales';
      if (cOrg.includes('lacte') && !['avena', 'harina', 'aceite', 'arroz'].some(k => n.includes(k))) return 'Lácteos';
      if (cOrg.includes('despensa') || cOrg.includes('abarrote')) return 'Despensa';
      return categoriaOriginal.trim();
    }

    return 'Despensa';
  }

  private emojiDeCategoria(c: string): string {
    const e: Record<string, string> = {
      Todos: '🍽️', 'Granos y cereales': '🌾', Despensa: '🧂', Lácteos: '🥛', Carnes: '🥩', Huevos: '🥚', Verduras: '🥕', Frutas: '🍎',
    };
    return e[c] ?? '📦';
  }

  private idTipoMercadoDeProducto(producto: ProductoCatalogo): number | null {
    const esPerecedero = this.esPerecedero(producto);
    const claveEsperada = esPerecedero ? 'perecedero' : 'no perecedero';
    const tipoPorNombre = this.tiposMercado.find(opcion => this.claveTipoMercado(opcion.nombre) === claveEsperada);
    if (tipoPorNombre) return tipoPorNombre.id;

    // Respaldo para los IDs estándar del catálogo cuando el servidor varía las etiquetas.
    const idEstandar = esPerecedero ? 1 : 2;
    return this.tiposMercado.find(opcion => opcion.id === idEstandar)?.id ?? null;
  }

  get categoriasMenu(): CategoriaOpcion[] {
    const conteo = new Map<string, number>();
    this.catalogoMenu.forEach(producto => {
      conteo.set(producto.categoria, (conteo.get(producto.categoria) ?? 0) + 1);
    });
    const lista = Array.from(conteo.entries()).sort((a, b) => a[0].localeCompare(b[0], 'es'))
      .map(([nombre, total]) => ({ nombre, emoji: this.emojiDeCategoria(nombre), total }));
    return [{ nombre: 'Todos', emoji: this.emojiDeCategoria('Todos'), total: this.catalogoMenu.length }, ...lista];
  }

  // Todos los productos del catálogo, con su unidad y tipo (de su última entrada si existe)
  private get catalogoMenu(): ProductoCatalogo[] {
    return this.ingredientes.map(ing => {
      const ultima = this.ultimaEntradaDe(ing.id);
      const catInv = this.categoriasInventario.get(ing.id);
      const categoria = this.categoriaDe(ing.nombre, catInv);
      const tipoMercado = this.tiposInventario.get(ing.id) || undefined;
      const n = this.norm(ing.nombre);
      const nLimpio = this.norm((ing.nombre || '').replace(/[()]/g, ''));
      const imagen = this.imagenesInventario.get(ing.id)
        ?? this.imagenesPorNombre.get(n)
        ?? this.imagenesPorNombre.get(nLimpio)
        ?? null;
      const producto: ProductoCatalogo = {
        id: ing.id,
        nombre: ing.nombre,
        categoria,
        unidad: this.unidadesInventario.get(ing.id)
          ?? (ultima ? this.normalizarUnidad(ultima.unidad) : (this.unidadPorDefecto[ing.nombre] ?? 'Kg')),
        idTipoMercado: null,
        tipoMercado,
        imagen,
      };

      return {
        ...producto,
        idTipoMercado: this.idTipoMercadoDeProducto(producto),
        tipoMercado,
        imagen,
      };
    }).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  // Productos que se ven en las tarjetas (buscador, tipo y categoría)
  get productosMenu(): ProductoCatalogo[] {
    const q = this.textoFiltro.trim().toLowerCase();
    return this.catalogoMenu.filter(p =>
      (this.filtroMercado === 'Todos' || (this.filtroMercado === 'Perecederos') === this.esPerecedero(p))
      && (this.categoriaMenu === 'Todos' || this.norm(p.categoria) === this.norm(this.categoriaMenu))
      && (!q || [p.nombre, this.nombreMostrado(p.nombre), p.categoria, this.nombreTipo(p)].some(t => t.toLowerCase().includes(q))));
  }

  // Si el producto ya tuvo entradas se usa su tipo de mercado; si no, se deduce por el nombre
  private readonly perecederosPorNombre = [
    'pollo', 'carne', 'res', 'cerdo', 'pescado', 'huevo', 'leche', 'queso', 'yogur', 'papa', 'yuca', 'plátano', 'platano',
    'zanahoria', 'tomate', 'cebolla', 'lechuga', 'banano', 'manzana', 'naranja',
  ];

  esPerecedero(p: ProductoCatalogo): boolean {
    const n = this.norm(p.nombre || '');
    const cat = this.norm(p.categoria || '');

    // No perecederos claros: abarrotes, despensa, pastas, granos, chocolate, arequipe, enlatados, etc.
    if (['pasta', 'fideo', 'espagueti', 'cabello de angel', 'arroz', 'frijol', 'lenteja', 'garbanzo', 'harina', 'avena', 'aceite', 'azucar', 'sal', 'panela', 'chocolate', 'arequipe', 'bocadillo', 'cafe', 'enlatado', 'atun en lata'].some(k => n.includes(k))) {
      return false;
    }

    // Perecederos claros: frutas frescas, verduras frescas, carnes frescas, huevos, lácteos
    if (['banano', 'guayaba', 'manzana', 'naranja', 'mango', 'fruta', 'papa', 'tomate', 'cebolla', 'zanahoria', 'lechuga', 'verdura', 'carne', 'pollo', 'res', 'cerdo', 'pescado', 'leche', 'queso', 'yogur', 'huevo'].some(k => n.includes(k))) {
      return true;
    }

    // Por categoría
    if (['carn', 'huevo', 'lact', 'verd', 'frut'].some(prefijo => cat.startsWith(prefijo))) return true;
    if (['grano', 'mecato', 'despensa'].some(prefijo => cat.startsWith(prefijo))) return false;

    const tipo = this.claveTipoMercado(
      p.tipoMercado ?? this.tiposMercado.find(t => t.id === p.idTipoMercado)?.nombre,
    );
    if (tipo === 'no perecedero') return false;
    if (tipo === 'perecedero') return true;

    return false;
  }

  nombreTipo(p: ProductoCatalogo): string {
    return this.esPerecedero(p) ? 'Perecedero' : 'No perecedero';
  }

  // Solo cambia lo que se ve en las tarjetas; imágenes, categorías y envíos usan el nombre original
  private readonly nombresTarjeta: Record<string, string> = { 'Carne molida de res': 'Res molida', 'Tocino de cerdo': 'Tocino' };

  nombreMostrado(nombre: string): string { return this.nombresTarjeta[nombre] ?? nombre; }

  // ===================== PAGINACIÓN (por producto, agrupado por categoría) =====================
  private get productosPagina(): ProductoCatalogo[] {
    const ordenados = [...this.productosMenu].sort((a, b) =>
      a.categoria.localeCompare(b.categoria, 'es') || this.nombreMostrado(a.nombre).localeCompare(this.nombreMostrado(b.nombre), 'es'));
    const inicio = (this.paginaEfectiva - 1) * this.porPagina;
    return ordenados.slice(inicio, inicio + this.porPagina);
  }

  get totalProductosMenu(): number { return this.productosMenu.length; }
  get totalPaginas(): number { return Math.max(1, Math.ceil(this.totalProductosMenu / this.porPagina)); }
  get paginaEfectiva(): number { return Math.min(Math.max(1, this.paginaActual), this.totalPaginas); }
  get desdeMostrado(): number { return this.totalProductosMenu === 0 ? 0 : (this.paginaEfectiva - 1) * this.porPagina + 1; }
  get hastaMostrado(): number { return Math.min(this.paginaEfectiva * this.porPagina, this.totalProductosMenu); }

  get gruposPagina(): GrupoPagina[] {
    const totales = new Map<string, number>();
    this.productosMenu.forEach(p => totales.set(p.categoria, (totales.get(p.categoria) ?? 0) + 1));
    const grupos = new Map<string, GrupoPagina>();
    for (const p of this.productosPagina) {
      const g = grupos.get(p.categoria)
        ?? { nombre: p.categoria, emoji: this.emojiDeCategoria(p.categoria), total: totales.get(p.categoria) ?? 0, productos: [] };
      g.productos.push(p);
      grupos.set(p.categoria, g);
    }
    return Array.from(grupos.values());
  }

  // 1 … 4 5 6 … 12
  get numerosPagina(): (number | '…')[] {
    const total = this.totalPaginas, actual = this.paginaEfectiva;
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const orden = Array.from(new Set([1, total, actual - 1, actual, actual + 1])).filter(n => n >= 1 && n <= total).sort((a, b) => a - b);
    const salida: (number | '…')[] = [];
    orden.forEach((n, i) => { if (i > 0 && n - orden[i - 1] > 1) salida.push('…'); salida.push(n); });
    return salida;
  }

  irAPagina(p: number | string): void {
    const n = Number(p);
    if (!Number.isInteger(n) || n < 1 || n > this.totalPaginas) return;
    this.paginaActual = n;
    document.getElementById('catalogo-top')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  setMercado(m: FiltroMercado): void { this.filtroMercado = m; this.paginaActual = 1; }

  // Lo que se exporta a Excel: respeta el buscador y el tipo, del más reciente al más antiguo
  get historialFiltrado(): FilaEntrega[] {
    const q = this.textoFiltro.trim().toLowerCase();
    return this.historial
      .filter(e => (this.filtroMercado === 'Todos' || e.categoria === this.filtroMercado)
        && (!q || [e.ingrediente, e.tipoMercado, e.frecuencia, this.estadoDe(e)].some(t => t.toLowerCase().includes(q))))
      .sort((a, b) => b.fechaRecepcion.localeCompare(a.fechaRecepcion) || ((b.id ?? 0) - (a.id ?? 0)));
  }

  // ===================== PRODUCTOS SELECCIONADOS (panel) Y DESLIZAR =====================
  seleccionados: FilaEntrega[] = [];
  mostrarHistorialEnvios = false;
  readonly umbralSwipe = 70;
  swipeId: number | null = null;
  swipeDx = 0;
  private swipeInicio: { id: number; x: number; y: number; activo: boolean } | null = null;

  esPerecederoFila(fila: FilaEntrega): boolean {
    if (fila.categoria === 'Perecederos') return true;
    if (fila.categoria === 'Granos') return false;
    const p = this.catalogoMenu.find(c => c.id === fila.idIngrediente);
    return p ? this.esPerecedero(p) : false;
  }

  private agregarSeleccionado(p: ProductoCatalogo): void {
    if (this.tarjetaActiva(p)) return;
    if (this.totalDisponible(p) <= 0) {
      void this.alertas.warning('Sin inventario', `${p.nombre} no tiene cantidad disponible en el inventario central.`);
      return;
    }

    const esNuevoPerecedero = this.esPerecedero(p);
    const tienePerecederos = this.seleccionados.some(s => this.esPerecederoFila(s));
    const tieneNoPerecederos = this.seleccionados.some(s => !this.esPerecederoFila(s));

    if (esNuevoPerecedero && tieneNoPerecederos) {
      void this.alertas.warning(
        'Tipo de mercado diferente',
        'No mezcles perecederos y no perecederos en un mismo despacho.',
      );
      return;
    }

    if (!esNuevoPerecedero && tienePerecederos) {
      void this.alertas.warning(
        'Tipo de mercado diferente',
        'No mezcles perecederos y no perecederos en un mismo despacho.',
      );
      return;
    }

    const ultima = this.ultimaEntradaDe(p.id);
    const fechaHoy = this.fechaHoy();
    const item: FilaEntrega = {
      ...ultima,
      id: undefined,
      idIngrediente: p.id,
      idTipoMercado: this.idTipoMercadoDeProducto(p),
      ingrediente: p.nombre,
      tipoMercado: p.tipoMercado ?? ultima?.tipoMercado ?? this.nombreTipo(p),
      categoria: esNuevoPerecedero ? 'Perecederos' : 'Granos',
      frecuencia: ultima?.frecuencia || 'Cada 8 días',
      cantidad: this.totalDisponible(p),
      unidad: p.unidad || ultima?.unidad || 'Kg',
      fechaRecepcion: ultima?.fechaRecepcion || fechaHoy,
      fechaVencimiento: this.fechaVencimientoParaEnvio(p, ultima?.fechaVencimiento),
    };
    this.seleccionados.push(item);

    // Sugerir automáticamente la cantidad requerida neta según el cálculo nutricional (nunca superar el tope)
    const maximo = this.maximoPermitidoParaEnvio(item);
    const cantInicial = this.sedeTieneParametrizacionCalculo ? maximo : Math.min(this.disponibleDe(item), 1);
    this.fijarCantidadEnviar(item, Math.round(cantInicial * 100) / 100);
    if (this.sedeTieneParametrizacionCalculo && maximo <= 0) {
      void this.alertas.warning(
        'Stock cubierto en sede',
        `${item.ingrediente} ya tiene stock suficiente.`,
      );
    }
    this.cdr.markForCheck();
  }

  private quitarPorProducto(p: ProductoCatalogo): void {
    this.seleccionados = this.seleccionados.filter(s => s.idIngrediente !== p.id);
  }

  quitarSeleccionado(item: FilaEntrega): void {
    this.seleccionados = this.seleccionados.filter(s => s.idIngrediente !== item.idIngrediente);
  }

  tarjetaActiva(p: ProductoCatalogo): boolean { return this.seleccionados.some(s => s.idIngrediente === p.id); }

  // Deslizar a la derecha agrega el producto al panel; a la izquierda lo quita
  alIniciarDeslizar(ev: PointerEvent, p: ProductoCatalogo): void {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    this.swipeInicio = { id: p.id, x: ev.clientX, y: ev.clientY, activo: false };
  }

  alMoverDeslizar(ev: PointerEvent): void {
    const s = this.swipeInicio;
    if (!s) return;
    const dx = ev.clientX - s.x, dy = ev.clientY - s.y;
    if (!s.activo) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy)) return;   // gesto vertical = scroll normal
      s.activo = true;
      this.swipeId = s.id;
      (ev.currentTarget as HTMLElement).setPointerCapture?.(ev.pointerId);
    }
    this.swipeDx = Math.max(-120, Math.min(120, dx));
  }

  alTerminarDeslizar(ev: PointerEvent, p: ProductoCatalogo): void {
    const s = this.swipeInicio;
    const dx = this.swipeDx;
    try {
      if ((ev?.currentTarget as HTMLElement)?.hasPointerCapture?.(ev.pointerId)) {
        (ev.currentTarget as HTMLElement).releasePointerCapture(ev.pointerId);
      }
    } catch { }
    this.cancelarDeslizar(ev);
    if (!s) return;
    if (s.activo) {
      if (dx >= this.umbralSwipe) {
        this.mostrarHistorialEnvios = false;
        this.agregarSeleccionado(p);
      } else if (dx <= -this.umbralSwipe) {
        this.quitarPorProducto(p);
      }
    } else {
      // Click o toque sin arrastre agrega o quita directamente
      if (this.tarjetaActiva(p)) {
        this.quitarPorProducto(p);
      } else {
        this.mostrarHistorialEnvios = false;
        this.agregarSeleccionado(p);
      }
    }
  }

  cancelarDeslizar(ev?: PointerEvent): void {
    if (ev) {
      try {
        if ((ev.currentTarget as HTMLElement)?.hasPointerCapture?.(ev.pointerId)) {
          (ev.currentTarget as HTMLElement).releasePointerCapture(ev.pointerId);
        }
      } catch { }
    }
    this.swipeInicio = null;
    this.swipeId = null;
    this.swipeDx = 0;
  }

  private calculoAbastecimiento: CalculoAbastecimientoResponse | null = null;
  private subCalculoAbastecimiento?: Subscription;
  private subSoporteCalculo?: Subscription;
  autorizacionExceso = false;
  autorizadoPor = '';
  justificacionExceso = '';
  mostrarModalSoporte = false;
  cargandoSoporte = false;
  soporteSeleccionado: CalculoEntregaSoporte | null = null;

  get sedeEfectivaId(): number | null {
    if (this.idSede != null && this.idSede > 0) return this.idSede;
    const sActiva = this.authService.obtenerSedeActiva();
    if (sActiva?.id_sede && Number(sActiva.id_sede) > 0) return Number(sActiva.id_sede);
    const primera = this.institucionActiva?.sedes?.[0];
    if (primera) {
      const id = Number(primera.id_sede ?? (primera as any).id);
      return Number.isFinite(id) && id > 0 ? id : null;
    }
    return null;
  }

  private actualizarCalculoAbastecimiento(): void {
    this.subCalculoAbastecimiento?.unsubscribe();
    this.limpiarAutorizacionExceso();
    const targetSede = this.sedeEfectivaId;
    if (targetSede == null && this.idInstitucion == null) return;

    this.subCalculoAbastecimiento = this.entregasService.calcularMercado({
      id_sede: targetSede,
      id_institucion: this.idInstitucion,
      id_jornada: null,
      dias_perecederos: null,
      dias_no_perecederos: null,
      incluir_todos_gramajes: true,
    }).subscribe({
      next: (calculo: any) => {
        const respuesta: CalculoAbastecimientoResponse | null = Array.isArray(calculo) ? (calculo[0] ?? null) : calculo;
        this.calculoAbastecimiento = respuesta;
        // Asignar cantidad sugerida automáticamente a productos ya en el panel si están en cero o por defecto
        for (const sel of this.seleccionados) {
          const req = this.cantidadRequeridaDe(sel);
          if (req > 0) {
            const actual = this.cantidadEnviarDe(sel);
            if (actual <= 1 || actual > req) {
              const maximo = this.maximoPermitidoParaEnvio(sel);
              this.fijarCantidadEnviar(sel, maximo);
            }
          }
        }
        this.cdr.markForCheck();
      },
      error: error => {
        console.error('No se pudo consultar el cálculo de abastecimiento:', error);
      },
    });
  }

  private limpiarAutorizacionExceso(): void {
    this.autorizacionExceso = false;
    this.autorizadoPor = '';
    this.justificacionExceso = '';
  }

  calculadoDe(sel: FilaEntrega): ProductoCalculado | null {
    if (!this.calculoAbastecimiento?.productos_sugeridos?.length) return null;
    if (sel.idIngrediente != null) {
      const porId = this.calculoAbastecimiento.productos_sugeridos.find(
        p => Number(p.id_ingrediente) === Number(sel.idIngrediente)
      );
      if (porId) return porId;
    }
    if (sel.ingrediente) {
      const nombreNorm = this.norm(sel.ingrediente);
      return this.calculoAbastecimiento.productos_sugeridos.find(
        p => this.norm(p.nombre_ingrediente) === nombreNorm
      ) ?? null;
    }
    return null;
  }

  get sedeTieneParametrizacionCalculo(): boolean {
    const c = this.calculoAbastecimiento;
    if (!c) return false;
    return (c.total_cupos ?? 0) > 0 || c.contrato != null || (c.productos_sugeridos?.length ?? 0) > 0;
  }

  cantidadRequeridaDe(sel: FilaEntrega): number {
    const calc = this.calculadoDe(sel);
    if (!calc) return 0;
    const sug = Number(calc.cantidad_sugerida_despacho);
    if (Number.isFinite(sug) && sug >= 0) return sug;
    const req = Number(calc.cantidad_total_requerida);
    if (Number.isFinite(req) && req > 0) return req;
    return 0;
  }

  maximoPermitidoParaEnvio(sel: FilaEntrega): number {
    const disp = this.disponibleDe(sel);
    if (this.sedeTieneParametrizacionCalculo) {
      const req = this.cantidadRequeridaDe(sel);
      return Math.max(0, Math.min(disp, req));
    }
    return disp;
  }

  get itemsConExcesoCalculo(): Array<{ sel: FilaEntrega; enviado: number; requerido: number }> {
    if (!this.sedeTieneParametrizacionCalculo) return [];
    const salida: Array<{ sel: FilaEntrega; enviado: number; requerido: number }> = [];
    for (const sel of this.productosParaEnviar) {
      const enviado = this.cantidadEnviarDe(sel);
      const req = this.cantidadRequeridaDe(sel);
      if (enviado > req + 0.0001) {
        salida.push({ sel, enviado, requerido: req });
      }
    }
    return salida;
  }

  verSoporteCalculoPorEntrega(idEntrega?: number): void {
    if (!idEntrega) return;
    this.subSoporteCalculo?.unsubscribe();
    this.cargandoSoporte = true;
    this.mostrarModalSoporte = true;
    this.soporteSeleccionado = null;
    this.subSoporteCalculo = this.entregasService.obtenerSoporteCalculoPorEntrega(idEntrega).subscribe({
      next: soporte => {
        this.soporteSeleccionado = soporte;
        this.cargandoSoporte = false;
        this.cdr.markForCheck();
      },
      error: err => {
        this.cargandoSoporte = false;
        this.mostrarModalSoporte = false;
        void this.alertas.error('Soporte no disponible', this.describirError(err));
        this.cdr.markForCheck();
      },
    });
  }

  // ===================== ENVÍO DESDE EL PANEL (un botón para uno o varios productos) =====================
  private cantidadesEnviar: Record<number, number | null> = {};
  errorEnvioPanel = '';
  guardandoEnvio = false;

  // Valores automáticos del envío, con opción de asignarlos desde el componente.
  private fechaEnvioAsignada: string | null = null;
  private responsableEnvioAsignado: string | null = null;

  get envioFecha(): string {
    return this.fechaEnvioAsignada ?? this.fechaHoy();
  }

  set envioFecha(valor: string) {
    this.fechaEnvioAsignada = valor;
  }

  get envioResponsable(): string {
    const usuario: any = this.authService.obtenerUsuario();
    return this.responsableEnvioAsignado
      ?? usuario?.nombre ?? usuario?.username ?? usuario?.first_name ?? 'Sistema';
  }

  set envioResponsable(valor: string) {
    this.responsableEnvioAsignado = valor;
  }

  disponibleDe(sel: FilaEntrega): number {
    return sel.idIngrediente == null ? 0 : this.saldosInventario.get(sel.idIngrediente) ?? 0;
  }

  cantidadEnviarDe(sel: FilaEntrega): number {
    return sel.idIngrediente == null ? 0 : (this.cantidadesEnviar[sel.idIngrediente] ?? 0);
  }

  fijarCantidadEnviar(sel: FilaEntrega, valor: any): void {
    if (sel.idIngrediente == null) return;
    const maximo = this.maximoPermitidoParaEnvio(sel);
    let n = Number(valor);
    if (Number.isFinite(n) && n > 0) {
      if (n > maximo) {
        n = maximo;
      }
      this.cantidadesEnviar[sel.idIngrediente] = Math.round(n * 100) / 100;
    } else {
      this.cantidadesEnviar[sel.idIngrediente] = null;
    }
    this.errorEnvioPanel = '';
  }

  ajustarCantidadEnviar(sel: FilaEntrega, paso: number): void {
    const maximo = this.maximoPermitidoParaEnvio(sel);
    const actual = this.cantidadEnviarDe(sel);
    let nueva = Math.round((actual + paso) * 100) / 100;
    if (nueva > maximo) nueva = maximo;
    if (nueva < 0) nueva = 0;
    this.fijarCantidadEnviar(sel, nueva);
  }

  get productosParaEnviar(): FilaEntrega[] { return this.seleccionados.filter(s => this.cantidadEnviarDe(s) > 0); }

  enviarSeleccionados(): void {
    if (this.guardandoEnvio) return;
    const items = this.productosParaEnviar.map(sel => {
      const producto = this.catalogoMenu.find(p => p.id === sel.idIngrediente);
      if (!producto) return sel;
      return {
        ...sel,
        idTipoMercado: this.idTipoMercadoDeProducto(producto),
        fechaVencimiento: this.fechaVencimientoParaEnvio(producto, sel.fechaVencimiento),
      };
    });
    const fallo = (m: string) => {
      this.errorEnvioPanel = m;
      void this.alertas.warning('No se pudo confirmar la entrega', m);
      this.cdr.markForCheck();
    };
    this.errorEnvioPanel = '';

    if (!items.length) return fallo('Escribe la cantidad a enviar de al menos un producto.');
    const tienePerDespacho = items.some(s => this.esPerecederoFila(s));
    const tieneNoPerDespacho = items.some(s => !this.esPerecederoFila(s));
    if (tienePerDespacho && tieneNoPerDespacho) {
      return fallo('No se pueden combinar productos perecederos con no perecederos en un mismo despacho. Debes despacharlos por separado.');
    }
    const excedidos = items.filter(s => this.cantidadEnviarDe(s) > this.disponibleDe(s));
    if (excedidos.length) return fallo(`No puedes enviar más de lo disponible: ${excedidos.map(s => s.ingrediente).join(', ')}.`);
    const excesosCalculo = this.itemsConExcesoCalculo;
    if (excesosCalculo.length > 0) {
      if (!this.autorizacionExceso) {
        return fallo(
          `Las cantidades de ${excesosCalculo.map(x => x.sel.ingrediente).join(', ')} superan el cálculo nutricional. Marca la autorización e ingresa responsable y justificación.`,
        );
      }
      if (!this.autorizadoPor.trim() || this.justificacionExceso.trim().length < 5) {
        return fallo('Ingresa quién autoriza el excedente y una justificación técnica de al menos 5 caracteres.');
      }
    }

    const incompletos = items.flatMap(s => {
      const producto = this.catalogoMenu.find(p => p.id === s.idIngrediente);
      const mercadoEsperado = producto
        ? (this.esPerecedero(producto) ? 'Perecedero' : 'No perecedero')
        : 'sin producto de catálogo';
      const faltantes = [
        !s.idIngrediente ? 'ingrediente' : '',
        !s.idTipoMercado
          ? `tipo de mercado (categoría: ${producto?.categoria || 'sin dato'}; conservación: ${this.tiposInventario.get(s.idIngrediente ?? -1) || 'sin dato'}; esperado: ${mercadoEsperado}; opciones: ${this.tiposMercado.map(tipo => `${tipo.id}=${tipo.nombre}`).join(', ') || 'ninguna'})`
          : '',
        !s.fechaVencimiento ? 'fecha de vencimiento' : '',
      ].filter(Boolean);
      return faltantes.length ? [`${s.ingrediente} (${faltantes.join(', ')})`] : [];
    });
    if (incompletos.length) return fallo(`Faltan datos requeridos para registrar el envío: ${incompletos.join('; ')}.`);

    const destino = this.destinosDisponibles[0] || this.nombreInstitucion;
    const datos = this.datosInstitucion(destino);
    if (datos.id_institucion === undefined) return fallo('No se encontró el identificador de la institución.');

    const idInstitucionVista = this.idInstitucion;
    const idSede = datos.id_sede ?? this.idSede ?? this.sedeEfectivaId ?? null;
    if (idSede == null) return fallo('No se encontró una sede vinculada a esta institución para realizar el despacho.');

    const hoy = this.envioFecha.trim();
    const responsable = this.envioResponsable.trim();
    if (!hoy) return fallo('Indica la fecha de envío.');
    if (!responsable) return fallo('Indica el responsable del envío.');
    this.guardandoEnvio = true;
    this.cdr.markForCheck();

    const sigueEnLaVista = () => idInstitucionVista === this.idInstitucion && idSede === this.idSede;
    const fechaRegistro = new Date().toISOString();
    const lote = fechaRegistro;
    // Generar código formal de Factura / Remisión para que los productos viajen agrupados
    const codigoFactura = `FAC-${hoy.replace(/-/g, '')}-${String(Date.now()).slice(-4)}`;

    const datosEnvio = (sel: FilaEntrega, cantidad: number, unidad: string, docFactura: string = codigoFactura): EnvioConfirmado => ({
      id_temporal: --this.idEnvioTemporal,
      id_institucion: datos.id_institucion!,
      id_sede: idSede ?? undefined,
      id_ingrediente: sel.idIngrediente!,
      id_tipo_mercado: sel.idTipoMercado!,
      ingrediente_nombre: sel.ingrediente,
      cantidad,
      unidad,
      fecha_entrega: hoy,
      fecha_salida: hoy,
      fecha_vencimiento: sel.fechaVencimiento,
      frecuencia: sel.frecuencia,
      destino,
      responsable,
      created_at: fechaRegistro,
      lote_registro: lote,
      documento_entrega: docFactura,
    });
    const calculo = this.calculoAbastecimiento;
    if (idSede != null && calculo) {
      const envios = items.map(sel => datosEnvio(
        sel, this.cantidadEnviarDe(sel), this.normalizarUnidad(sel.unidad) || 'Kg', codigoFactura,
      ));
      const payload: DespachoLotePayload = {
        id_sede: idSede,
        sede: idSede,
        id_institucion: datos.id_institucion,
        institucion: datos.id_institucion,
        institucion_nombre: this.nombreInstitucion,
        codigo_documento: codigoFactura,
        numero_factura: codigoFactura,
        documento_entrega: codigoFactura,
        fecha_entrega: hoy,
        id_contrato: calculo.contrato?.id_contrato ?? undefined,
        dias_perecederos: calculo.periodicidad?.dias_perecederos ?? undefined,
        dias_no_perecederos: calculo.periodicidad?.dias_no_perecederos ?? undefined,
        incluir_todos_gramajes: true,
        validar_contra_calculo: true,
        autorizacion_exceso: this.autorizacionExceso,
        autorizado_por: this.autorizacionExceso ? this.autorizadoPor.trim() : '',
        justificacion_exceso: this.autorizacionExceso ? this.justificacionExceso.trim() : '',
        observaciones: `Factura: ${codigoFactura} | Responsable: ${responsable} | Destino: ${destino}`,
        frecuencia: items[0]?.frecuencia || 'Semanal',
        items: envios.map(({ id_ingrediente, cantidad, unidad, id_tipo_mercado, fecha_vencimiento }) => ({
          id_ingrediente, cantidad, unidad, id_tipo_mercado, fecha_vencimiento,
        })),
      };

      this.entregasService.despachoLote(payload).subscribe({
        next: respuesta => {
          this.guardandoEnvio = false;
          const despachos = respuesta.despachos ?? [];
          const docDefinitivo = respuesta.codigo_documento || codigoFactura;
          const confirmados = envios.map((envio, i) => ({
            ...envio,
            id: Number(despachos[i]?.id_entrega) || undefined,
            documento_entrega: docDefinitivo,
            id_calculo_entrega: respuesta.id_calculo_entrega,
          }));
          this.incorporarEnviosConfirmados(confirmados, sigueEnLaVista());
          if (sigueEnLaVista()) {
            items.forEach(sel => this.fijarCantidadEnviar(sel, null));
            this.seleccionados = [];
            this.cantidadesEnviar = {};
            this.limpiarAutorizacionExceso();
            this.cargarHistorial();
            this.cargarCatalogos();
            this.actualizarCalculoAbastecimiento();
          }
          void this.alertas.success(
            'Factura de envío registrada',
            `Factura / Remisión ${docDefinitivo} · ${destino} (${items.length} productos)`,
          );
          this.cdr.markForCheck();
        },
        error: error => {
          this.guardandoEnvio = false;
          this.errorEnvioPanel = this.describirError(error);
          void this.alertas.error('No se pudo confirmar el despacho', this.errorEnvioPanel);
          this.cdr.markForCheck();
        },
      });
      return;
    }

    // El despacho siempre se dirige a la sede activa específica (por defecto Sede Principal)
    const idSedeDestino = idSede ?? this.idSede ?? datos.id_sede ?? this.authService.obtenerSedeActiva()?.id_sede;
    const nombreSedeDestino = this.nombreSede || 'Sede Principal';
    const destinoSede = `${this.nombreInstitucion} - ${nombreSedeDestino}`;

    const peticiones = items.map(sel => {
      const cantidad = this.cantidadEnviarDe(sel);
      const unidad = this.normalizarUnidad(sel.unidad) || 'Kg';
      return this.entregasService.registrar({
        id_ingrediente: sel.idIngrediente!,
        ingrediente: sel.idIngrediente!,
        id_tipo_mercado: sel.idTipoMercado!,
        tipo_mercado: sel.idTipoMercado!,
        id_institucion: datos.id_institucion!,
        institucion: datos.id_institucion!,
        institucion_nombre: this.nombreInstitucion,
        id_sede: idSedeDestino,
        sede: idSedeDestino,
        sede_nombre: nombreSedeDestino,
        fecha_entrega: hoy,
        fecha_salida: hoy,
        fecha_vencimiento: sel.fechaVencimiento,
        cantidad,
        frecuencia: sel.frecuencia,
        unidad,
        destino: destinoSede,
        responsable,
        documento_entrega: codigoFactura,
        codigo_documento: codigoFactura,
        numero_factura: codigoFactura,
        lote_registro: lote,
        observaciones: `Factura: ${codigoFactura} | Responsable: ${responsable} | Destino: ${destinoSede}`,
      } as any).pipe(
        map((resp: any) => ({
          ok: true,
          sel,
          cantidad,
          unidad,
          idSedeDestino,
          destinoSede,
          nombreSedeDestino,
          motivo: '',
          idResp: (resp?.id ?? resp?.id_entrega) as any,
        })),
        catchError(error => {
          console.error(`Error al enviar ${sel.ingrediente} a ${destinoSede}:`, error?.error ?? error);
          return of({
            ok: false,
            sel,
            cantidad,
            unidad,
            idSedeDestino,
            destinoSede,
            nombreSedeDestino,
            motivo: this.describirError(error),
            idResp: undefined as any,
          });
        }),
      );
    });

    // Enviar en lotes paralelos de hasta 4 peticiones para acelerar el despacho sin saturar el servidor
    merge(...peticiones, 4).pipe(toArray()).subscribe(resultados => {
      this.guardandoEnvio = false;
      const exitosos = resultados.filter(r => r.ok);
      const fallidos = resultados.filter(r => !r.ok);

      const confirmados = exitosos.map(r => ({
        ...datosEnvio(r.sel, r.cantidad, r.unidad, codigoFactura),
        id_sede: r.idSedeDestino,
        destino: r.destinoSede,
        id: Number(r.idResp) || undefined,
      }));
      this.incorporarEnviosConfirmados(confirmados, sigueEnLaVista());

      if (sigueEnLaVista()) {
        const idsExitosos = new Set(exitosos.map(r => r.sel.idIngrediente));
        exitosos.forEach(r => this.fijarCantidadEnviar(r.sel, null));
        this.seleccionados = this.seleccionados.filter(s => !idsExitosos.has(s.idIngrediente));
        if (exitosos.length) {
          this.cargarHistorial();
          this.cargarCatalogos();
        }
      }

      if (fallidos.length) {
        this.errorEnvioPanel = `Se enviaron ${exitosos.length} despacho(s). No se pudo enviar: ${fallidos.map(r => `${r.sel.ingrediente} (${r.motivo})`).join('; ')}.`;
        void this.alertas.error('Envío incompleto', this.errorEnvioPanel);
      } else {
        void this.alertas.success(
          'Factura de envío registrada',
          `Factura / Remisión ${codigoFactura} · ${items.length} producto(s) despachados con éxito a ${destinoSede}, con entrega el ${this.fechaCorta(hoy)}.`,
        );
      }
      this.cdr.markForCheck();
    });
  }

  private incorporarEnviosConfirmados(envios: EnvioConfirmado[], vistaActiva: boolean): void {
    if (!envios.length) return;
    const ids = new Set(envios.flatMap(envio => envio.id == null ? [] : [envio.id]));
    for (const envio of envios) {
      this.recordarIdEnvio(envio.id);
      if (envio.id != null) this.extrasEnvio[`id:${envio.id}`] = envio.responsable;
    }
    this.guardarCache(this.claveExtrasEnvio, this.extrasEnvio);
    this.enviosPendientes = [
      ...envios.filter(envio => envio.id != null),
      ...this.enviosPendientes.filter(envio => envio.id != null && !ids.has(envio.id)),
    ];
    this.guardarCache(this.claveEnviosPendientes, this.enviosPendientes);

    // Sincronizar automáticamente hacia la vista de la Institución (Recepción de Entregas) y Sedes
    try {
      const localesExistentes = JSON.parse(localStorage.getItem('sirae_entregas_locales') || '[]');
      const arrayLocales = Array.isArray(localesExistentes) ? localesExistentes : [];
      const nuevosParaInstitucion = envios.map(e => ({
        id: e.id,
        idIngrediente: e.id_ingrediente,
        id_ingrediente: e.id_ingrediente,
        idTipoMercado: e.id_tipo_mercado,
        id_tipo_mercado: e.id_tipo_mercado,
        idInstitucion: e.id_institucion,
        id_institucion: e.id_institucion,
        institucion: e.id_institucion,
        institucionNombre: this.nombreInstitucion,
        institucion_nombre: this.nombreInstitucion,
        idSede: e.id_sede,
        id_sede: e.id_sede,
        sede: e.id_sede,
        sedeNombre: this.nombreSede,
        sede_nombre: this.nombreSede,
        ingrediente: e.ingrediente_nombre,
        ingrediente_nombre: e.ingrediente_nombre,
        tipoMercado: e.id_tipo_mercado === 1 ? 'Perecederos' : 'Granos',
        frecuencia: e.frecuencia,
        cantidad: e.cantidad,
        unidad: e.unidad,
        fechaRecepcion: e.fecha_entrega,
        fecha_entrega: e.fecha_entrega,
        fechaVencimiento: e.fecha_vencimiento,
        fecha_vencimiento: e.fecha_vencimiento,
        estado: 'EN_TRANSITO',
        documentoEntrega: e.documento_entrega,
        documento_entrega: e.documento_entrega,
        numeroFactura: e.documento_entrega,
        numero_factura: e.documento_entrega,
        loteRegistro: e.lote_registro,
        lote_registro: e.lote_registro,
        destino: e.destino,
        responsable: e.responsable,
        observaciones: `Factura: ${e.documento_entrega || ''} | Responsable: ${e.responsable}`,
      }));
      // Guardar con deduplicación por id o combinación única
      const idSetLocales = new Set(nuevosParaInstitucion.map(n => n.id).filter(id => id != null));
      const localesLimpias = arrayLocales.filter((l: any) => l.id == null || !idSetLocales.has(l.id));
      localStorage.setItem('sirae_entregas_locales', JSON.stringify([...nuevosParaInstitucion, ...localesLimpias]));

      const enviosInstRaw = JSON.parse(localStorage.getItem('sirae_envios_institucion') || '[]');
      const arrayEnviosInst = Array.isArray(enviosInstRaw) ? enviosInstRaw : [];
      localStorage.setItem('sirae_envios_institucion', JSON.stringify([...envios, ...arrayEnviosInst]));
    } catch (e) {
      console.warn('Error sincronizando envíos locales para la institución:', e);
    }

    if (!vistaActiva) return;
    this.aplicarHistorial([
      ...envios,
      ...this.entregasRaw.filter(item => !ids.has(Number(item.id_entrega ?? item.id))),
    ]);
    this.mostrarHistorialEnvios = true;
  }

  // ===================== CALENDARIO (vista Historial) =====================
  mostrarCalendario = false;
  mesCalendario = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  diaSeleccionado = this.aISO(new Date());
  modalDiaAbierto = false;
  readonly nombresDias = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  private readonly nombresMeses = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

  irACalendario(): void { this.mostrarCalendario = true; }
  get tituloMes(): string { return `${this.nombresMeses[this.mesCalendario.getMonth()]} ${this.mesCalendario.getFullYear()}`; }
  mesAnterior(): void { this.mesCalendario = new Date(this.mesCalendario.getFullYear(), this.mesCalendario.getMonth() - 1, 1); }
  mesSiguiente(): void { this.mesCalendario = new Date(this.mesCalendario.getFullYear(), this.mesCalendario.getMonth() + 1, 1); }

  irAHoy(): void {
    const hoy = new Date();
    this.mesCalendario = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
    this.diaSeleccionado = this.aISO(hoy);
  }

  // Un día gris (otro mes) cambia el calendario a ese mes; además abre "Registro del día"
  seleccionarDia(iso: string): void {
    this.diaSeleccionado = iso;
    const [anio, mes] = iso.split('-').map(Number);
    if (anio !== this.mesCalendario.getFullYear() || mes - 1 !== this.mesCalendario.getMonth()) this.mesCalendario = new Date(anio, mes - 1, 1);
    this.modalDiaAbierto = true;
  }

  // El buscador también filtra el calendario por producto
  private get historialCalendario(): FilaEntrega[] {
    const q = this.textoFiltro.trim().toLowerCase();
    return q ? this.historial.filter(e => e.ingrediente.toLowerCase().includes(q)) : this.historial;
  }

  // Semanas completas (lunes a domingo) del mes que se ve
  get diasCalendario(): DiaCalendario[] {
    const lista = this.historialCalendario, hoy = this.aISO(new Date()), primero = this.mesCalendario;
    const desplazamiento = (primero.getDay() + 6) % 7;
    const dias: DiaCalendario[] = [];
    for (let i = 0; i < 42; i++) {
      const fecha = new Date(primero.getFullYear(), primero.getMonth(), 1 - desplazamiento + i);
      const iso = this.aISO(fecha);
      const recibidos = lista.filter(e => e.fechaRecepcion === iso);
      const estados = recibidos.map(e => this.estadoDe(e));
      dias.push({
        iso, numero: fecha.getDate(), enMes: fecha.getMonth() === primero.getMonth(), esHoy: iso === hoy,
        seleccionado: iso === this.diaSeleccionado, entregas: recibidos.length,
        estado: !recibidos.length ? null : estados.includes('Vencido') ? 'Vencido' : estados.includes('Próximo a vencer') ? 'Próximo a vencer' : 'Vigente',
        vencen: lista.filter(e => e.fechaVencimiento === iso).length,
      });
    }
    return dias[35].enMes ? dias : dias.slice(0, 35);
  }

  private delDia(campo: 'fechaRecepcion' | 'fechaVencimiento'): FilaEntrega[] {
    return this.historialCalendario.filter(e => e[campo] === this.diaSeleccionado)
      .sort((a, b) => a.ingrediente.localeCompare(b.ingrediente, 'es'));
  }

  get vencenDelDia(): FilaEntrega[] { return this.delDia('fechaVencimiento'); }

  claseChipEstado(estado: string | null): string {
    return estado === 'Vencido' ? 'est-bad' : estado === 'Próximo a vencer' ? 'est-warn' : 'est-ok';
  }

  // Entradas del día agrupadas por código (si no hay, usa el folio CI-AAAAMMDD).
  // El mismo producto (y unidad) se suma en una sola línea.
  get registrosDelDia(): RegistroDia[] {
    const mapa = new Map<string, RegistroDia>();
    for (const e of this.delDia('fechaRecepcion')) {
      const codigo = e.codigo || 'CI-' + e.fechaRecepcion.replace(/-/g, '');
      const reg = mapa.get(codigo) ?? {
        codigo, descripcion: 'Lote de entrega SIRAE', estado: e.estadoEntrega || 'Recibida',
        destino: '—', hora: '—', responsable: '—', fechaRegistro: '', items: []
      };
      reg.items.push(e);
      mapa.set(codigo, reg);
    }
    for (const reg of mapa.values()) {
      const unidos = new Map<string, FilaEntrega>();
      for (const i of reg.items) {
        const k = `${this.claveProducto(i.idIngrediente, i.ingrediente)}|${this.normalizarUnidad(i.unidad) || i.unidad}`;
        const previo = unidos.get(k);
        if (previo) previo.cantidad = Math.round((previo.cantidad + i.cantidad) * 100) / 100;
        else unidos.set(k, { ...i });
      }
      reg.items = Array.from(unidos.values());

      reg.destino = reg.items.find(i => i.destino)?.destino || this.nombreInstitucion || '—';
      reg.hora = reg.items.find(i => i.hora)?.hora || '—';
      reg.responsable = reg.items.find(i => i.responsable)?.responsable || '—';
      reg.fechaRegistro = reg.items.find(i => i.fechaRegistro)?.fechaRegistro || '';
    }
    return Array.from(mapa.values());
  }

  // ===================== REGISTRAR ENTRADA =====================
  // Pide fecha, destino, responsable y productos (cantidad y perecedero o no).
  // El vencimiento y la frecuencia se calculan con la última entrada de cada producto.
  mostrarModalEntrada = false;
  entradaFecha = this.fechaHoy();
  entradaDestino = '';
  entradaResponsable = '';
  entradaFilas: EntradaFila[] = [];
  guardandoEntrada = false;
  errorEntrada = '';
  busquedaEntrada = '';
  readonly unidadesEntrada = ['Kg', 'Libras', 'Litros', 'Unidades'];

  abrirModalEntrada(fecha?: string): void {
    this.entradaFecha = fecha || this.fechaHoy();
    const sedeActual = this.nombreSede ? this.destinosDisponibles.find(d => d.endsWith(` - ${this.nombreSede}`)) : undefined;
    this.entradaDestino = sedeActual ?? this.destinosDisponibles[0] ?? '';
    this.entradaResponsable = this.busquedaEntrada = this.errorEntrada = '';
    this.entradaFilas = [];
    this.mostrarModalEntrada = true;
  }

  get productosRapidos(): Opcion[] {
    const q = this.busquedaEntrada.trim().toLowerCase();
    return this.ingredientes.filter(i => !q || i.nombre.toLowerCase().includes(q)).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  estaEnEntrada(id: number): boolean { return this.entradaFilas.some(f => f.idIngrediente === id); }

  // Un producto no se repite: si ya tiene entrada ese día y destino, no se puede volver a registrar
  yaRegistrado(id: number | null): boolean {
    return id != null && this.historial.some(e => e.idIngrediente === id && e.fechaRecepcion === this.entradaFecha
      && this.norm(e.destino || this.nombreInstitucion) === this.norm(this.entradaDestino));
  }
  nombreIngrediente(id: number | null): string { return this.ingredientes.find(i => i.id === id)?.nombre ?? ''; }

  // Un toque agrega el producto; otro lo quita. Se sugiere su unidad y si es perecedero.
  alternarProductoEntrada(id: number): void {
    const i = this.entradaFilas.findIndex(f => f.idIngrediente === id);
    if (i >= 0) { this.entradaFilas.splice(i, 1); return; }
    if (this.yaRegistrado(id)) { this.errorEntrada = `${this.nombreIngrediente(id)} ya está registrado ese día y no se puede repetir.`; return; }
    const producto = this.catalogoMenu.find(p => p.id === id);
    const esNuevoPerecedero = producto ? this.esPerecedero(producto) : false;
    const tienePer = this.entradaFilas.some(f => f.perecedero);
    const tieneNoPer = this.entradaFilas.some(f => !f.perecedero);

    if (esNuevoPerecedero && tieneNoPer) {
      void this.alertas.warning('Tipo de mercado diferente', 'No mezcles perecederos y no perecederos en un mismo registro.');
      return;
    }
    if (!esNuevoPerecedero && tienePer) {
      void this.alertas.warning('Tipo de mercado diferente', 'No mezcles perecederos y no perecederos en un mismo registro.');
      return;
    }

    this.entradaFilas.push({
      idIngrediente: id, cantidad: null,
      unidad: producto?.unidad ?? 'Kg', perecedero: esNuevoPerecedero,
    });
  }

  quitarFilaEntrada(i: number): void { this.entradaFilas.splice(i, 1); }

  ajustarCantidadEntrada(fila: EntradaFila, paso: number): void {
    const nueva = Math.max(0, Math.round(((fila.cantidad ?? 0) + paso) * 100) / 100);
    fila.cantidad = nueva > 0 ? nueva : null;
  }

  private idTipoMercadoDe(perecedero: boolean): number | null {
    return this.tiposMercado.find(t => {
      const n = t.nombre.toLowerCase();
      return (n.includes('perecedero') && !n.includes('no perecedero')) === perecedero;
    })?.id ?? null;
  }

  // Vencimiento y frecuencia: se repiten los de la última entrada; si no hay, valores por defecto
  private datosAutomaticos(fila: EntradaFila): { vencimiento: string; frecuencia: string } {
    const ultima = this.ultimaEntradaDe(fila.idIngrediente);
    const dias = ultima?.fechaRecepcion && ultima.fechaVencimiento ? this.diasEntre(ultima.fechaRecepcion, ultima.fechaVencimiento) : 0;
    const vigencia = dias > 0 ? dias : (fila.perecedero ? 7 : 90);
    const cada = (ultima ? this.diasDeFrecuencia(ultima.frecuencia) : null) ?? 8;
    return { vencimiento: this.sumarDiasISO(this.entradaFecha, vigencia), frecuencia: cada === 1 ? 'Cada día' : `Cada ${cada} días` };
  }

  // ---- Respaldo en este navegador (si el backend no guarda destino / responsable / hora / fecha de registro) ----
  private readonly claveExtras = 'sirae_entradas_extra';
  private extras: Record<string, ExtraEntrada> = this.leerExtras();

  private leerExtras(): Record<string, ExtraEntrada> {
    try { return JSON.parse(localStorage.getItem(this.claveExtras) || '{}'); } catch { return {}; }
  }

  private claveCompuesta(idIng: number | null, fecha: string, cantidad: number): string { return `${idIng}|${fecha}|${cantidad}`; }

  // ---- Respaldo del responsable de cada ENVÍO (solo para envíos antiguos que sí lo guardaron) ----
  private readonly claveExtrasEnvio = 'sirae_envios_responsable';
  private extrasEnvio: Record<string, string> = this.leerExtrasEnvio();

  // ---- Ids de los registros que fueron ENVÍOS (por si el servidor no devuelve "fecha_salida") ----
  private readonly claveIdsEnvio = 'sirae_envios_ids';
  private idsEnvio = new Set<string>(this.leerIdsEnvio());

  private leerIdsEnvio(): string[] {
    try {
      const v = JSON.parse(localStorage.getItem(this.claveIdsEnvio) || '[]');
      return Array.isArray(v) ? v.map(String) : [];
    } catch { return []; }
  }

  private esEnvio(item: any): boolean {
    return !!item?.fecha_salida || this.idsEnvio.has(String(item?.id_entrega ?? item?.id));
  }

  private recordarIdEnvio(idResp: any): void {
    if (idResp == null) return;
    this.idsEnvio.add(String(idResp));
    this.guardarCache(this.claveIdsEnvio, Array.from(this.idsEnvio));
  }

  private leerExtrasEnvio(): Record<string, string> {
    try { return JSON.parse(localStorage.getItem(this.claveExtrasEnvio) || '{}'); } catch { return {}; }
  }

  private claveEnvio(ingrediente: string, fecha: string, cantidad: number): string {
    return `${this.norm(ingrediente)}|${fecha}|${Number(cantidad)}`;
  }

  // Busca el responsable guardado (de envíos antiguos) probando de la clave más exacta a la más general
  private responsableEnvioGuardado(item: any): string {
    const ref = item.id_ingrediente ?? item.ingrediente;
    const idIng = typeof ref === 'object' && ref ? Number(ref.id ?? ref.id_ingrediente) : Number(ref);
    const nombre = (typeof item.ingrediente === 'string' ? item.ingrediente : '') || item.ingrediente_nombre
      || (item.ingrediente && typeof item.ingrediente === 'object' ? item.ingrediente.nombre : '')
      || this.ingredientes.find(i => i.id === idIng)?.nombre || '';
    const fecha = this.soloFecha(item.fecha_salida ?? item.fecha_entrega);
    const cant = Number(item.cantidad) || 0;
    const destino = typeof item.destino === 'string' ? item.destino : '';
    const e = this.extrasEnvio;
    return e[`id:${item.id_entrega ?? item.id}`]
      ?? e[`ing:${idIng}|${fecha}|${cant}`]
      ?? e[this.claveEnvio(nombre, fecha, cant)]
      ?? e[`ing:${idIng}|${fecha}`]
      ?? e[`dia:${fecha}|${this.norm(destino)}`]
      ?? e[`dia:${fecha}`] ?? '';
  }

  private guardarExtra(id: number | undefined, fila: EntradaFila, datos: ExtraEntrada): void {
    if (id != null) this.extras[`id:${id}`] = datos;
    this.extras[this.claveCompuesta(fila.idIngrediente, this.entradaFecha, fila.cantidad ?? 0)] = datos;
    this.extras[`${fila.idIngrediente}|${this.entradaFecha}`] = datos;   // respaldo: mismo producto y día
    this.extras[`dia:${this.entradaFecha}|${this.norm(datos.destino)}`] = datos;   // respaldo: mismo día y destino
    this.guardarCache(this.claveExtras, this.extras);
  }

  private extraDe(id: number | undefined, idIng: number | null, fecha: string, cantidad: number, destino = ''): ExtraEntrada | undefined {
    return (id != null ? this.extras[`id:${id}`] : undefined)
      ?? this.extras[this.claveCompuesta(idIng, fecha, cantidad)]
      ?? this.extras[`${idIng}|${fecha}`]
      ?? this.extras[`dia:${fecha}|${this.norm(destino || this.destinosDisponibles[0] || this.nombreInstitucion)}`];
  }

  guardarEntrada(): void {
    if (this.guardandoEntrada) return;
    const filas = this.entradaFilas;
    const error = (m: string) => { this.errorEntrada = m; };
    const sinCantidad = filas.filter(f => !f.cantidad || f.cantidad <= 0);

    if (!this.entradaFecha) return error('Selecciona la fecha de entrega.');
    if (!this.entradaDestino.trim()) return error('Elige el destino.');
    if (!this.entradaResponsable.trim()) return error('Escribe quién hizo el registro (responsable).');
    if (!filas.length) return error('Toca los productos que entran para agregarlos.');

    // Validación estricta: No combinar productos perecederos con no perecederos en la entrada manual
    const tienePerEntrada = filas.some(f => f.perecedero);
    const tieneNoPerEntrada = filas.some(f => !f.perecedero);
    if (tienePerEntrada && tieneNoPerEntrada) {
      return error('No se pueden combinar productos perecederos con no perecederos en un mismo registro. Debes registrarlos por separado.');
    }
    const repetidos = filas.filter(f => this.yaRegistrado(f.idIngrediente));
    if (repetidos.length) return error(`Ya están registrados ese día y no se pueden repetir: ${repetidos.map(f => this.nombreIngrediente(f.idIngrediente)).join(', ')}.`);
    if (sinCantidad.length) return error(`Escribe la cantidad de: ${sinCantidad.map(f => this.nombreIngrediente(f.idIngrediente)).join(', ')}.`);
    if (filas.some(f => this.idTipoMercadoDe(f.perecedero) == null)) return error('No se encontró el tipo de mercado (Perecedero / No perecedero) en el catálogo del servidor.');

    this.errorEntrada = '';
    this.guardandoEntrada = true;
    let motivoFallo = '';

    const peticiones = filas.map(f => this.entregasService.registrar({
      id_ingrediente: f.idIngrediente!, id_tipo_mercado: this.idTipoMercadoDe(f.perecedero)!,
      frecuencia: this.datosAutomaticos(f).frecuencia, cantidad: f.cantidad!, unidad: f.unidad,
      fecha_entrega: this.entradaFecha, fecha_vencimiento: this.datosAutomaticos(f).vencimiento,
      ...this.datosInstitucion(this.entradaDestino),
      destino: this.entradaDestino.trim(), responsable: this.entradaResponsable.trim(),
      observaciones: `Responsable: ${this.entradaResponsable.trim()}`,   // se guarda en la base de datos
    } as any).pipe(
      map((resp: any) => ({ ok: true, fila: f, id: (resp?.id ?? resp?.id_entrega) as number | undefined })),
      catchError(err => {
        console.error('Error al registrar entrada', err);
        motivoFallo = this.describirError(err);
        return of({ ok: false, fila: f, id: undefined as number | undefined });
      }),
    ));

    forkJoin(peticiones).subscribe(resultados => {
      this.guardandoEntrada = false;
      const exitosas = resultados.filter(r => r.ok);
      const fallidas = resultados.filter(r => !r.ok).map(r => r.fila);

      const ahoraISO = new Date().toISOString();
      const hora = this.horaDe(ahoraISO), lote = String(Date.now());   // el lote identifica lo guardado junto
      const destino = this.entradaDestino.trim(), responsable = this.entradaResponsable.trim();
      exitosas.forEach(r => this.guardarExtra(r.id, r.fila, { destino, responsable, hora, fechaRegistro: this.fechaHoy(), loteRegistro: lote }));

      if (exitosas.length) {
        this.mostrarHistorialEnvios = true;
        // Aparece en el Historial al instante; al responder el servidor se reemplaza por los datos reales
        this.entregasRaw = [...exitosas.map((r, i) => ({
          id: r.id ?? Date.now() + i, id_ingrediente: r.fila.idIngrediente, id_tipo_mercado: this.idTipoMercadoDe(r.fila.perecedero),
          cantidad: r.fila.cantidad, unidad: r.fila.unidad, fecha_entrega: this.entradaFecha,
          fecha_vencimiento: this.datosAutomaticos(r.fila).vencimiento, frecuencia: this.datosAutomaticos(r.fila).frecuencia,
          destino, responsable, created_at: ahoraISO, lote_registro: lote,
        })), ...this.entregasRaw];
        this.reconstruirHistorial();

        const [anio, mes] = this.entradaFecha.split('-').map(Number);   // el calendario salta al día registrado
        this.mesCalendario = new Date(anio, mes - 1, 1);
        this.diaSeleccionado = this.entradaFecha;
        this.cargarHistorial();
        this.cargarCatalogos();
      }

      if (!fallidas.length) {
        this.mostrarModalEntrada = false;
        void this.alertas.success('Entrada registrada', `Se registraron ${exitosas.length} producto(s) con destino a ${destino}.`);
      } else {
        this.entradaFilas = fallidas;   // quedan solo las fallidas para reintentar
        this.errorEntrada = `Se guardaron ${exitosas.length} y fallaron ${fallidas.length}. ` + (motivoFallo ? `Motivo: ${motivoFallo}.` : '');
      }
      this.cdr.markForCheck();
    });
  }

  // ===================== ESTADO Y ALERTAS =====================
  diasDe(e: FilaEntrega): number {
    if (!e.fechaVencimiento) return 99999;
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    return Math.round((new Date(e.fechaVencimiento + 'T00:00:00').getTime() - hoy.getTime()) / 86400000);
  }

  // Perecederos avisan con 7 días; no perecederos con 30
  estadoDe(e: FilaEntrega): string {
    const dias = this.diasDe(e);
    return dias < 0 ? 'Vencido' : dias <= (e.categoria === 'Perecederos' ? 7 : 30) ? 'Próximo a vencer' : 'Vigente';
  }

  // ===================== EXPORTAR A EXCEL =====================
  exportarExcelHistorial(): void {
    const lista = this.historialFiltrado;
    if (!lista.length) { void this.alertas.warning('Sin registros', 'No hay registros para exportar.'); return; }

    const esc = (v: any) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const th = 'style="background:#FF8A00;color:#FFFFFF;font-weight:bold;text-align:center"';
    const tabla = (titulo: string, cabeceras: string[], filas: string[][]) => `
      <table><tr><td colspan="8" style="font-size:14pt;font-weight:bold;border:none">${titulo}</td></tr></table>
      <table border="1"><thead><tr>${cabeceras.map(c => `<th ${th}>${c}</th>`).join('')}</tr></thead>
      <tbody>${filas.map(f => `<tr>${f.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

    // Resumen: un renglón por producto y unidad (no mezcla unidades distintas)
    const resumen = new Map<string, { e: FilaEntrega; unidad: string; total: number; n: number; ultima: string; estado: string; vence: string }>();
    for (const e of lista) {
      const unidad = this.normalizarUnidad(e.unidad) || 'Sin unidad';
      const k = `${e.ingrediente.toLowerCase()}|${unidad}`;
      const r = resumen.get(k) ?? { e, unidad, total: 0, n: 0, ultima: '', estado: '', vence: '' };
      r.total += e.cantidad; r.n++;
      if (e.fechaRecepcion >= r.ultima) { r.ultima = e.fechaRecepcion; r.e = e; r.estado = this.estadoDe(e); }
      if (e.fechaVencimiento && this.diasDe(e) >= 0 && (!r.vence || e.fechaVencimiento < r.vence)) r.vence = e.fechaVencimiento;
      resumen.set(k, r);
    }
    const filasResumen = Array.from(resumen.values())
      .sort((a, b) => a.e.ingrediente.localeCompare(b.e.ingrediente, 'es') || a.unidad.localeCompare(b.unidad, 'es'))
      .map(r => [`<b>${esc(r.e.ingrediente)}</b>`, esc(r.e.tipoMercado), esc(r.unidad), `<b>${Math.round(r.total * 100) / 100}</b>`,
      String(r.n), this.fechaCorta(r.ultima), r.vence ? this.fechaCorta(r.vence) : '—', esc(r.estado)]);

    const filasDetalle = lista.map(e => [this.fechaCorta(e.fechaRecepcion), esc(e.ingrediente), esc(e.tipoMercado), esc(e.frecuencia),
    esc(e.cantidad), esc(e.unidad), this.fechaCorta(e.fechaVencimiento), esc(this.estadoDe(e))]);

    let tablaEnvios = '';
    if (this.historialEnvios.length) {
      const thAzul = 'style="background:#0D9488;color:#FFFFFF;font-weight:bold;text-align:center"';
      const filasEnv = this.historialEnvios.map(v => [
        this.fechaCorta(v.fechaSalida || v.fechaEntrega),
        esc(v.destino),
        esc(v.responsable || '—'),
        esc(v.ingrediente),
        esc(v.cantidad),
        esc(v.unidad),
      ]);
      tablaEnvios = `<br><br>
        <table><tr><td colspan="6" style="font-size:14pt;font-weight:bold;border:none">Facturas y envíos despachados</td></tr></table>
        <table border="1"><thead><tr>
          ${['Fecha de envío', 'Destino', 'Responsable (quién despachó)', 'Producto', 'Cantidad', 'Unidad'].map(c => `<th ${thAzul}>${c}</th>`).join('')}
        </tr></thead>
        <tbody>${filasEnv.map(f => `<tr>${f.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    }

    const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
      <head><meta charset="UTF-8"></head><body>
      ${tabla(`Resumen por producto (total recibido) - ${esc(this.nombreInstitucion)}`,
      ['Producto', 'Tipo de mercado', 'Unidad', 'Total recibido', 'N.º de entregas', 'Última entrega', 'Próximo vencimiento', 'Estado última entrega'], filasResumen)}
      <br><br>
      ${tabla('Detalle de entregas', ['Fecha', 'Ingrediente', 'Tipo de mercado', 'Frecuencia', 'Cantidad', 'Unidad', 'Vencimiento', 'Estado'], filasDetalle)}
      ${tablaEnvios}
      </body></html>`;

    const url = URL.createObjectURL(new Blob(['\ufeff' + html], { type: 'application/vnd.ms-excel;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `historial_entregas_${this.fechaHoy()}.xls`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
}
