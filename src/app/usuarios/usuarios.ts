import { Component, OnInit, ChangeDetectorRef, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { UsuarioService } from '../services/usuario.service';
import { RolService } from '../services/rol.service';
import { BancoDatosService } from '../services/banco-datos.service';
import { SweetAlertService } from '../sweet-alert.service';
import { CustomSelectComponent } from '../shared/custom-select/custom-select';
import { environment } from '@env/environment';

import { AuthService } from '@core/auth';

@Component({
  selector: 'app-usuarios',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, CustomSelectComponent],
  templateUrl: './usuarios.html',
  styleUrls: ['./usuarios.css', '../banco-datos/banco-datos.css']
})
export class UsuariosComponent implements OnInit {

  usuarios: any[] = [];
  roles: any[] = []; // Opciones para el select según el creador
  todosLosRoles: any[] = []; // Diccionario completo para mapear nombres en la tabla
  instituciones: any[] = [];
  sedes: any[] = [];

  readonly tiposDocumento = [
    { value: 'CC', label: 'Cédula de Ciudadanía' },
    { value: 'CE', label: 'Cédula de Extranjería' },
    { value: 'TI', label: 'Tarjeta de Identidad' }
  ];

  get esSuperAdmin(): boolean {
    const usuarioActual = this.authService.obtenerUsuario();
    if (!usuarioActual) return false;
    return !!(
      usuarioActual.is_superuser ||
      this.authService.esSuperAdministrador(usuarioActual.rol)
    );
  }

  get esAdminInstitucional(): boolean {
    const usuarioActual = this.authService.obtenerUsuario();
    if (!usuarioActual || this.esSuperAdmin) return false;
    return this.authService.esAdministrador(usuarioActual.rol);
  }

  get idInstitucionAdminActual(): number | null {
    const usuarioActual = this.authService.obtenerUsuario();
    const raw: any = usuarioActual?.id_institucion;
    if (!raw) return null;
    return typeof raw === 'object' ? Number(raw.id_institucion || raw.id) : Number(raw);
  }

  get opcionesFiltroRol(): any[] {
    const catalogo = this.todosLosRoles.length > 0 ? this.todosLosRoles : this.roles;
    let rolesOpciones = catalogo;

    if (this.esSuperAdmin) {
      rolesOpciones = catalogo.filter((r: any) => {
        const nom = (r.nombre_rol || r.nombre || '').toLowerCase();
        const esAdminRol = (nom === 'administrador' || nom === 'admin' || (nom.includes('admin') && !nom.includes('super')));
        const esSupervRol = nom.includes('supervisor') || nom.includes('coordinador');
        return esAdminRol || esSupervRol;
      });
    }

    return [
      { id_rol: '', nombre_rol: 'Todos los Roles' },
      ...(rolesOpciones || [])
    ];
  }

  modoEdicion: boolean = false;
  usuarioSeleccionadoId?: number;
  mostrarModal: boolean = false;
  mostrarModalDetalleSupervisor: boolean = false;
  supervisorDetalle: any = null;
  usuarioDetalleModal: any = null;
  institucionesDetalleModal: any[] = [];

  filtroTexto: string = '';
  filtroRol: string = '';

  usuarioForm: any = {
    nombre: '',
    apellido: '',
    correo: '',
    tipo_documento: 'CC',
    numero_documento: '',
    rol: '',
    id_institucion: null,
    id_sede: null,
    password: '',
    is_active: true
  };

  supervisorInstitucionesSeleccionadas: number[] = [];
  supervisorRelacionesOriginales: any[] = [];
  private destroyRef = inject(DestroyRef);

  constructor(
    private usuarioService: UsuarioService,
    private rolService: RolService,
    private bancoDatosService: BancoDatosService,
    private sweetAlert: SweetAlertService,
    private cdr: ChangeDetectorRef,
    private authService: AuthService,
    private http: HttpClient
  ) {}

  ngOnInit(): void {
    this.authService.sedeActiva$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.cdr.markForCheck();
      });
    this.cargarRoles();
    this.cargarUsuarios();
    this.cargarInstitucionesYSedes();
  }

  cargarInstitucionesYSedes(forzarRecarga = false): void {
    this.bancoDatosService.obtenerDatos('instituciones', forzarRecarga).subscribe({
      next: (datos: any) => {
        this.instituciones = Array.isArray(datos) ? datos : (datos.results || datos.data || []);
        (this.cdr as any).detectChanges?.();
      },
      error: (err) => console.error('Error al cargar instituciones en usuarios:', err)
    });

    this.bancoDatosService.obtenerDatos('sedes', forzarRecarga).subscribe({
      next: (datos: any) => {
        this.sedes = Array.isArray(datos) ? datos : (datos.results || datos.data || []);
        (this.cdr as any).detectChanges?.();
      },
      error: (err) => console.error('Error al cargar sedes en usuarios:', err)
    });
  }

  esRolConInstitucion(): boolean {
    if (!this.usuarioForm.rol) return false;
    const nom = this.obtenerNombreRol(this.usuarioForm.rol).toLowerCase();
    return !nom.includes('super');
  }

  esRolRequiereInstitucion(): boolean {
    if (!this.usuarioForm.rol) return false;
    const nom = this.obtenerNombreRol(this.usuarioForm.rol).toLowerCase();
    return nom.includes('admin') && !nom.includes('super');
  }

  esRolSupervisor(usuario?: any): boolean {
    const u = usuario || this.usuarioForm;
    return this.esUsuarioSupervisor(u);
  }

  esUsuarioSupervisor(u: any): boolean {
    if (!u) return false;
    // 1. Chequeo por rol_detalle
    const nomDetalle = (u.rol_detalle?.nombre_rol || u.rol_detalle?.nombre || '').toLowerCase();
    if (nomDetalle && (nomDetalle.includes('supervisor') || nomDetalle.includes('coordinador'))) return true;

    // 2. Chequeo por rol directo (string o objeto)
    if (typeof u.rol === 'string') {
      const r = u.rol.toLowerCase();
      if (r.includes('supervisor') || r.includes('coordinador')) return true;
    }
    if (typeof u.rol === 'object' && u.rol !== null) {
      const r = (u.rol.nombre_rol || u.rol.nombre || '').toLowerCase();
      if (r.includes('supervisor') || r.includes('coordinador')) return true;
    }

    // 3. Chequeo buscando en el catálogo de roles
    const idRol = typeof u.rol === 'object' ? (u.rol?.id_rol || u.rol?.id || u.rol?.pk) : u.rol;
    if (idRol) {
      const nomCatalog = this.obtenerNombreRol(idRol).toLowerCase();
      if (nomCatalog.includes('supervisor') || nomCatalog.includes('coordinador')) return true;
    }

    // 4. Si el backend ya le serializó instituciones_supervisor
    if (Array.isArray(u.instituciones_supervisor) && u.instituciones_supervisor.length > 0) {
      return true;
    }

    return false;
  }

  esUsuarioAdmin(u: any): boolean {
    if (!u) return false;
    // 1. Chequeo por rol_detalle
    const nomDetalle = (u.rol_detalle?.nombre_rol || u.rol_detalle?.nombre || '').toLowerCase();
    if (nomDetalle && nomDetalle.includes('admin') && !nomDetalle.includes('super')) return true;

    // 2. Chequeo por rol directo (string o objeto)
    if (typeof u.rol === 'string') {
      const r = u.rol.toLowerCase();
      if (r.includes('admin') && !r.includes('super')) return true;
    }
    if (typeof u.rol === 'object' && u.rol !== null) {
      const r = (u.rol.nombre_rol || u.rol.nombre || '').toLowerCase();
      if (r.includes('admin') && !r.includes('super')) return true;
    }

    // 3. Chequeo buscando en el catálogo de roles
    const idRol = typeof u.rol === 'object' ? (u.rol?.id_rol || u.rol?.id || u.rol?.pk) : u.rol;
    if (idRol) {
      const nomCatalog = this.obtenerNombreRol(idRol).toLowerCase();
      if (nomCatalog.includes('admin') && !nomCatalog.includes('super')) return true;
    }

    return false;
  }

  esUsuarioVisible(u: any): boolean {
    if (this.esSuperAdmin) {
      return this.esUsuarioAdmin(u) || this.esUsuarioSupervisor(u);
    }
    if (this.esAdminInstitucional && this.idInstitucionAdminActual) {
      const uInst = typeof u.id_institucion === 'object'
        ? (u.id_institucion?.id_institucion || u.id_institucion?.id)
        : u.id_institucion;
      if (uInst && Number(uInst) !== Number(this.idInstitucionAdminActual)) {
        return false;
      }
      return !this.esUsuarioAdmin(u) && !this.esUsuarioSupervisor(u);
    }
    return true;
  }

  esUsuarioJefa(u: any): boolean {
    if (!u) return false;
    const nomDetalle = (u.rol_detalle?.nombre_rol || u.rol_detalle?.nombre || '').toLowerCase();
    if (nomDetalle.includes('jefa') || nomDetalle.includes('jefe')) return true;
    if (typeof u.rol === 'string' && (u.rol.toLowerCase().includes('jefa') || u.rol.toLowerCase().includes('jefe'))) {
      return true;
    }
    const idRol = typeof u.rol === 'object' ? (u.rol?.id_rol || u.rol?.id || u.rol?.pk) : u.rol;
    if (idRol) {
      const nomCat = this.obtenerNombreRol(idRol).toLowerCase();
      if (nomCat.includes('jefa') || nomCat.includes('jefe')) return true;
    }
    return false;
  }

  esRolJefa(): boolean {
    if (!this.usuarioForm.rol) return false;
    const nom = this.obtenerNombreRol(this.usuarioForm.rol).toLowerCase();
    return nom.includes('jefa') || nom.includes('jefe');
  }

  esRolManipuladoraOCocina(): boolean {
    if (!this.usuarioForm.rol) return false;
    const nom = this.obtenerNombreRol(this.usuarioForm.rol).toLowerCase();
    return nom.includes('jefa') || nom.includes('jefe') || nom.includes('manipuladora') || nom.includes('cocina');
  }

  obtenerJefaAsignadaASede(sede: any): any | null {
    const idSede = Number(sede?.id_sede || sede?.id);
    if (!idSede) return null;
    return this.usuarios.find(u => {
      if (u.is_active === false) return false;
      if (!this.esUsuarioJefa(u)) return false;
      const uSede = typeof u.id_sede === 'object' ? (u.id_sede?.id_sede || u.id_sede?.id) : u.id_sede;
      if (Number(uSede) !== idSede) return false;
      const uId = u.id_usuario || u.id || u.pk;
      if (this.modoEdicion && this.usuarioSeleccionadoId && Number(uId) === Number(this.usuarioSeleccionadoId)) {
        return false;
      }
      return true;
    }) || null;
  }

  sedeAsignadaAOtraJefa(sede: any): boolean {
    return !!this.obtenerJefaAsignadaASede(sede);
  }

  get sedesOpcionesFormulario(): any[] {
    const lista = this.sedesDeInstitucionSeleccionada;
    const validarJefaUnica = this.esRolJefa();
    return lista.map(s => {
      const jefaActual = validarJefaUnica ? this.obtenerJefaAsignadaASede(s) : null;
      const ocupadoTexto = jefaActual
        ? ` (⚠️ Jefa actual: ${jefaActual.nombre || ''} ${jefaActual.apellido || ''})`.trim()
        : '';
      return {
        ...s,
        nombre_sede_display: `${s.nombre_sede || s.nombre}${ocupadoTexto}`,
        deshabilitado: !!jefaActual
      };
    });
  }

  contarSedesSupervisor(u: any): number {
    if (!u?.instituciones_supervisor || !Array.isArray(u.instituciones_supervisor)) return 0;
    return u.instituciones_supervisor.reduce((acc: number, inst: any) => acc + (inst.sedes?.length || 0), 0);
  }

  contarSedesTotalDetalle(): number {
    if (!this.institucionesDetalleModal || !Array.isArray(this.institucionesDetalleModal)) return 0;
    return this.institucionesDetalleModal.reduce((acc: number, inst: any) => acc + (inst.sedes?.length || 0), 0);
  }

  verDetalleUsuario(u: any): void {
    this.usuarioDetalleModal = u;
    this.supervisorDetalle = u; // Compatibilidad
    
    if (this.esUsuarioSupervisor(u)) {
      this.institucionesDetalleModal = u.instituciones_supervisor || [];
    } else if (u.id_institucion) {
      const sedesInst = this.obtenerSedesDeInstitucion(u.id_institucion);
      const instObj = this.instituciones.find(i => Number(i.id_institucion || i.id) === Number(u.id_institucion));
      this.institucionesDetalleModal = [{
        id_institucion: u.id_institucion,
        nombre_institucion: u.institucion_nombre || instObj?.nombre_institucion || instObj?.nombre || 'Institución Educativa',
        nit: instObj?.nit || instObj?.codigo_dane || '',
        sedes: sedesInst
      }];
    } else {
      this.institucionesDetalleModal = [];
    }

    this.mostrarModalDetalleSupervisor = true;
  }

  verDetalleInstitucionesSupervisor(u: any): void {
    this.verDetalleUsuario(u);
  }

  cerrarModalDetalleSupervisor(): void {
    this.mostrarModalDetalleSupervisor = false;
    this.supervisorDetalle = null;
    this.usuarioDetalleModal = null;
    this.institucionesDetalleModal = [];
  }

  editarDesdeDetalle(): void {
    const u = this.usuarioDetalleModal || this.supervisorDetalle;
    this.cerrarModalDetalleSupervisor();
    if (u) {
      this.abrirFormulario(u);
    }
  }

  esRolAdmin(): boolean {
    if (!this.usuarioForm.rol) return false;
    const nom = this.obtenerNombreRol(this.usuarioForm.rol).toLowerCase();
    return nom.includes('admin') && !nom.includes('super');
  }

  // Helper: Saber si una institución ya tiene un Supervisor asignado diferente del que estamos editando
  institucionAsignadaAotroSupervisor(inst: any): boolean {
    if (!inst) return false;
    const supAsignado = inst.supervisor_asignado;
    if (!supAsignado) return false;
    if (this.modoEdicion && this.usuarioSeleccionadoId && Number(supAsignado.id_usuario) === Number(this.usuarioSeleccionadoId)) {
      return false;
    }
    return true;
  }

  nombreSupervisorAsignado(inst: any): string {
    return inst?.supervisor_asignado?.nombre_completo || 'Otro supervisor';
  }

  // Helper: Saber si una institución ya tiene un Administrador asignado diferente del que estamos editando
  institucionAsignadaAotroAdmin(inst: any): boolean {
    if (!inst) return false;
    const adminAsignado = inst.administrador_asignado;
    if (!adminAsignado) return false;
    if (this.modoEdicion && this.usuarioSeleccionadoId && Number(adminAsignado.id_usuario) === Number(this.usuarioSeleccionadoId)) {
      return false;
    }
    return true;
  }

  nombreAdminAsignado(inst: any): string {
    return inst?.administrador_asignado?.nombre_completo || 'Otro administrador';
  }

  get institucionesOpcionesAdmin(): any[] {
    return this.instituciones.map(inst => {
      const ocupado = this.institucionAsignadaAotroAdmin(inst);
      const ocupadoPor = ocupado ? ` (⚠️ Ocupada por: ${this.nombreAdminAsignado(inst)})` : '';
      return {
        ...inst,
        nombre_display: `${inst.nombre_institucion || inst.nombre}${ocupadoPor}`,
        deshabilitado: ocupado
      };
    });
  }

  toggleInstitucionSupervisor(inst: any): void {
    if (this.institucionAsignadaAotroSupervisor(inst)) {
      const nombre = this.nombreSupervisorAsignado(inst);
      this.sweetAlert.warning(
        'Institución Ocupada',
        `Esta institución ya se encuentra asignada al Supervisor ${nombre}. Cada institución solo puede tener un único Supervisor responsable.`
      );
      return;
    }
    const id = Number(inst.id_institucion || inst.id);
    const idx = this.supervisorInstitucionesSeleccionadas.indexOf(id);
    if (idx > -1) {
      this.supervisorInstitucionesSeleccionadas.splice(idx, 1);
    } else {
      this.supervisorInstitucionesSeleccionadas.push(id);
    }
    this.cdr.detectChanges();
  }

  institucionSupervisorSeleccionada(id: number): boolean {
    return this.supervisorInstitucionesSeleccionadas.includes(Number(id));
  }

  sincronizarInstitucionesSupervisor(supervisorId: number): Observable<any> {
    const actuales = this.supervisorInstitucionesSeleccionadas.map(Number);
    const originales = this.supervisorRelacionesOriginales;
    const operaciones: Observable<any>[] = [];

    // 1. Eliminar relaciones desmarcadas
    originales.forEach((rel: any) => {
      const relInstId = typeof rel.id_institucion === 'object' ? (rel.id_institucion?.id_institucion || rel.id_institucion?.id) : rel.id_institucion;
      if (!actuales.includes(Number(relInstId))) {
        const relId = rel.id_supervisor_institucion || rel.id;
        if (relId) {
          operaciones.push(
            this.http.delete(`${environment.apiUrl}/supervisor-instituciones/${relId}/`).pipe(
              catchError(err => {
                console.warn('Error al desvincular institución:', err);
                return of(null);
              })
            )
          );
        }
      }
    });

    // 2. Vincular nuevas instituciones marcadas
    actuales.forEach((instId: number) => {
      const yaExiste = originales.some((rel: any) => {
        const relInstId = typeof rel.id_institucion === 'object' ? (rel.id_institucion?.id_institucion || rel.id_institucion?.id) : rel.id_institucion;
        return Number(relInstId) === Number(instId);
      });
      if (!yaExiste) {
        operaciones.push(
          this.http.post(`${environment.apiUrl}/supervisor-instituciones/`, {
            id_supervisor: supervisorId,
            id_institucion: instId
          }).pipe(
            catchError(err => {
              console.warn('Error al vincular institución a supervisor:', err);
              return of(null);
            })
          )
        );
      }
    });

    if (operaciones.length === 0) {
      return of([]);
    }

    return forkJoin(operaciones);
  }

  obtenerSedesDeInstitucion(idInst: any): any[] {
    if (!idInst) return [];
    const instId = typeof idInst === 'object' && idInst !== null
      ? (idInst.id_institucion ?? idInst.id)
      : Number(idInst);
    return this.sedes.filter(s => {
      const sInstId = typeof s.id_institucion === 'object' && s.id_institucion !== null
        ? (s.id_institucion.id_institucion ?? s.id_institucion.id)
        : Number(s.id_institucion);
      return Number(sInstId) === Number(instId);
    });
  }

  esRolConSede(): boolean {
    if (!this.usuarioForm.rol) return false;
    if (this.esRolSupervisor() || this.esRolAdmin()) return false;
    const nom = this.obtenerNombreRol(this.usuarioForm.rol).toLowerCase();
    if (nom.includes('super') || nom.includes('admin')) return false;
    return this.esRolManipuladoraOCocina();
  }

  onRolChange(): void {
    if (!this.esRolConSede()) {
      this.usuarioForm.id_sede = null;
    }
    if (this.esRolSupervisor() || !this.esRolConInstitucion()) {
      this.usuarioForm.id_institucion = null;
    }
  }

  get sedesDeInstitucionSeleccionada(): any[] {
    return this.obtenerSedesDeInstitucion(this.usuarioForm.id_institucion);
  }

  onInstitucionChange(): void {
    if (this.usuarioForm.id_sede) {
      const existe = this.sedesDeInstitucionSeleccionada.some(
        s => (s.id_sede || s.id) === Number(this.usuarioForm.id_sede)
      );
      if (!existe) {
        this.usuarioForm.id_sede = null;
      }
    }
  }

  cargarUsuarios(): void {
    this.usuarioService.getUsuarios().subscribe({
      next: (datos: any[]) => {
        this.usuarios = Array.isArray(datos) ? datos : (datos as any).results || [];
        this.cdr.detectChanges();
      },
      error: (error) => {
        console.error('Error al cargar usuarios:', error);
        this.sweetAlert.error('Error', 'No se pudieron cargar los usuarios del sistema.');
      }
    });
  }

  cargarRoles(): void {
    this.rolService.getRoles().subscribe({
      next: (datos: any) => {
        const rolesApi = Array.isArray(datos) ? datos : (datos.results || datos.data || []);
        // Normalizamos las propiedades para soportar id_rol / id y nombre_rol / nombre
        const normalizados = rolesApi.map((r: any) => ({
          id_rol: r.id_rol || r.id || r.pk,
          nombre_rol: r.nombre_rol || r.nombre || r.name
        }));

        this.todosLosRoles = normalizados;

        const usuarioActual = this.authService.obtenerUsuario();
        const esSuper = this.esSuperAdmin;
        const esAdmin = this.authService.esAdministrador(usuarioActual?.rol);

        if (esSuper) {
          // El Super Administrador SOLO crea y asigna Administradores y Supervisores
          this.roles = normalizados.filter((r: any) => {
            const nom = (r.nombre_rol || '').toLowerCase();
            const esAdminRol = (nom === 'administrador' || nom === 'admin' || (nom.includes('admin') && !nom.includes('super')));
            const esSupervRol = nom.includes('supervisor') || nom.includes('coordinador');
            return esAdminRol || esSupervRol;
          });
        } else if (esAdmin) {
          // El Administrador de colegio solo crea personal de cocina
          this.roles = normalizados.filter((r: any) => {
            const nom = (r.nombre_rol || '').toLowerCase();
            return nom.includes('manipuladora') || nom.includes('jefa') || nom.includes('cocina');
          });
        } else {
          this.roles = normalizados;
        }

        this.cdr.detectChanges();
      },
      error: (error) => {
        console.error('Error al cargar los roles:', error);
        this.sweetAlert.error('Atención', 'No se pudieron sincronizar los roles desde la base de datos.');
      }
    });
  }

  obtenerNombreRol(idRol: any): string {
    if (!idRol) return 'Sin Rol';
    const idBuscado = typeof idRol === 'object' ? (idRol.id_rol || idRol.id || idRol.pk) : idRol;
    const catalogo = this.todosLosRoles.length > 0 ? this.todosLosRoles : this.roles;
    const rolEncontrado = catalogo.find(r => r.id_rol == idBuscado);
    if (!rolEncontrado) {
      if (typeof idRol === 'object') {
        return idRol.nombre_rol || idRol.nombre || 'Rol';
      }
      return `Rol ID: ${idRol}`;
    }
    
    return rolEncontrado.nombre_rol;
  }

  get usuariosBase(): any[] {
    return this.usuarios.filter(u => this.esUsuarioVisible(u));
  }

  get usuariosFiltrados(): any[] {
    const usuarioActual = this.authService.obtenerUsuario();
    const esAdmin = !!(usuarioActual && this.authService.esAdministrador(usuarioActual.rol) && !this.esSuperAdmin);
    const sedeActiva = this.authService.obtenerSedeActiva();
    const idSedeFiltro = esAdmin && sedeActiva && Number(sedeActiva.id_sede) > 0 ? Number(sedeActiva.id_sede) : null;

    return this.usuariosBase.filter(u => {
      if (idSedeFiltro) {
        const uSede = typeof u.id_sede === 'object' ? (u.id_sede?.id_sede || u.id_sede?.id) : u.id_sede;
        if (Number(uSede) !== idSedeFiltro) return false;
      }

      const textoMatch = 
        (u.nombre?.toLowerCase() || '').includes(this.filtroTexto.toLowerCase()) ||
        (u.apellido?.toLowerCase() || '').includes(this.filtroTexto.toLowerCase()) ||
        (u.numero_documento || '').includes(this.filtroTexto) ||
        (u.correo?.toLowerCase() || '').includes(this.filtroTexto.toLowerCase());
      
      const uRolId = typeof u.rol === 'object' ? (u.rol?.id_rol || u.rol?.id || u.rol?.pk) : u.rol;
      const rolMatch = this.filtroRol ? uRolId?.toString() === this.filtroRol.toString() : true;

      return textoMatch && rolMatch;
    });
  }

  abrirFormulario(usuario?: any): void {
    this.mostrarModal = true;
    this.supervisorInstitucionesSeleccionadas = [];
    this.supervisorRelacionesOriginales = [];
    
    if (usuario) {
      this.modoEdicion = true;
      this.usuarioSeleccionadoId = usuario.id_usuario || usuario.id || usuario.pk || usuario.user_id;
      const rolValor = typeof usuario.rol === 'object' ? (usuario.rol?.id_rol || usuario.rol?.id || usuario.rol?.pk) : usuario.rol;
      const instValor = typeof usuario.id_institucion === 'object' 
        ? (usuario.id_institucion?.id_institucion || usuario.id_institucion?.id) 
        : usuario.id_institucion;
      const sedeValor = typeof usuario.id_sede === 'object'
        ? (usuario.id_sede?.id_sede || usuario.id_sede?.id)
        : usuario.id_sede;
      const jornadaValor = typeof usuario.id_jornada === 'object'
        ? (usuario.id_jornada?.id_jornada || usuario.id_jornada?.id)
        : usuario.id_jornada;

      this.usuarioForm = { 
        ...usuario, 
        rol: Number(rolValor) || '',
        id_institucion: instValor ? Number(instValor) : null,
        id_sede: sedeValor ? Number(sedeValor) : null,
        id_jornada: jornadaValor ? Number(jornadaValor) : null,
        password: '' 
      };

      if (this.esRolAdmin() || !this.esRolConSede()) {
        this.usuarioForm.id_sede = null;
      }

      // Si el usuario ya trae instituciones_supervisor cargadas, las poblamos de inmediato
      if (Array.isArray(usuario.instituciones_supervisor) && usuario.instituciones_supervisor.length > 0) {
        this.supervisorInstitucionesSeleccionadas = usuario.instituciones_supervisor.map((i: any) => Number(i.id_institucion || i.id));
      }

      // Si es supervisor, consultamos la tabla relacional para tener los id_supervisor_institucion exactos para desvincular
      const esSupervisor = this.esRolSupervisor(usuario) || this.esRolSupervisor(this.usuarioForm);
      if (esSupervisor && this.usuarioSeleccionadoId) {
        this.http.get<any[]>(`${environment.apiUrl}/supervisor-instituciones/?id_supervisor=${this.usuarioSeleccionadoId}`).subscribe({
          next: (rels: any) => {
            const lista = Array.isArray(rels) ? rels : (rels.results || []);
            this.supervisorRelacionesOriginales = lista;
            this.supervisorInstitucionesSeleccionadas = lista.map((r: any) => {
              const instId = typeof r.id_institucion === 'object' ? (r.id_institucion?.id_institucion || r.id_institucion?.id) : r.id_institucion;
              return Number(instId);
            });
            this.cdr.detectChanges();
          },
          error: (err) => console.error('Error al cargar instituciones del supervisor:', err)
        });
      }
      return;
    }
    
    this.modoEdicion = false;
    this.usuarioSeleccionadoId = undefined;
    
    this.usuarioForm = {
      nombre: '',
      apellido: '',
      correo: '',
      tipo_documento: 'CC',
      numero_documento: '',
      rol: '',
      id_institucion: this.esAdminInstitucional ? this.idInstitucionAdminActual : null,
      id_sede: null,
      password: '',
      is_active: true
    };
  }

  cerrarFormulario(): void {
    this.mostrarModal = false;
  }

  private formatearMensajeError(err: any): string {
    if (err.error) {
      if (typeof err.error === 'object') {
        const primerCampo = Object.keys(err.error)[0];
        const detalle = err.error[primerCampo];
        if (Array.isArray(detalle)) {
          return `${primerCampo.replace(/_/g, ' ')}: ${detalle[0]}`;
        } else if (typeof detalle === 'string') {
          return detalle;
        }
      } else if (typeof err.error === 'string') {
        return err.error;
      }
    }
    return 'Ocurrió un error inesperado en el servidor.';
  }

  guardarUsuario(): void {
    if (!this.usuarioForm.nombre || !this.usuarioForm.apellido || !this.usuarioForm.correo || !this.usuarioForm.numero_documento || !this.usuarioForm.rol) {
      this.sweetAlert.warning('Campos incompletos', 'Por favor llena todos los campos obligatorios incluyendo el rol.');
      return;
    }

    if (this.esRolRequiereInstitucion() && !this.usuarioForm.id_institucion) {
      this.sweetAlert.warning('Institución requerida', 'Debes seleccionar la institución educativa a la que pertenecerá el administrador.');
      return;
    }

    if (this.esAdminInstitucional && this.idInstitucionAdminActual) {
      this.usuarioForm.id_institucion = this.idInstitucionAdminActual;
    }

    if ((this.esAdminInstitucional || this.esRolManipuladoraOCocina()) && !this.usuarioForm.id_sede) {
      this.sweetAlert.warning(
        'Sede requerida',
        'Debes seleccionar la sede educativa a la que pertenecerá la Jefa de Manipuladoras o Manipuladora.'
      );
      return;
    }

    if (this.esRolJefa() && this.usuarioForm.id_sede) {
      const sedeSel = this.sedes.find(s => Number(s.id_sede || s.id) === Number(this.usuarioForm.id_sede));
      const jefaExistente = this.obtenerJefaAsignadaASede(sedeSel || { id_sede: this.usuarioForm.id_sede });
      if (jefaExistente) {
        this.sweetAlert.warning(
          'Sede ya cuenta con Jefa de Manipuladoras',
          `La sede "${sedeSel?.nombre_sede || 'seleccionada'}" ya tiene asignada a la Jefa de Manipuladoras ${jefaExistente.nombre} ${jefaExistente.apellido || ''}. Cada sede maneja su propia minuta de 20 días con una única Jefa de Manipuladoras responsable.`
        );
        return;
      }
    }

    if (this.esRolAdmin() && this.usuarioForm.id_institucion) {
      const instSel = this.instituciones.find(i => Number(i.id_institucion || i.id) === Number(this.usuarioForm.id_institucion));
      if (instSel && this.institucionAsignadaAotroAdmin(instSel)) {
        this.sweetAlert.warning(
          'Institución con Administrador',
          `La institución "${instSel.nombre_institucion || instSel.nombre}" ya tiene asignado al Administrador ${this.nombreAdminAsignado(instSel)}. Cada institución solo puede tener un único Administrador activo.`
        );
        return;
      }
    }

    if (this.esRolAdmin() || !this.esRolConSede()) {
      this.usuarioForm.id_sede = null;
    }

    const datosEnviar: any = {
      ...this.usuarioForm,
      rol: Number(this.usuarioForm.rol),
      id_institucion: this.usuarioForm.id_institucion ? Number(this.usuarioForm.id_institucion) : null,
      id_sede: (this.esRolAdmin() || !this.esRolConSede()) ? null : (this.usuarioForm.id_sede ? Number(this.usuarioForm.id_sede) : null),
      id_jornada: (this.esRolAdmin() || !this.esRolConSede())
        ? null
        : (this.usuarioForm.id_jornada ? Number(this.usuarioForm.id_jornada) : null)
    };

    if (this.modoEdicion && this.usuarioSeleccionadoId) {
      if (!datosEnviar.password || datosEnviar.password.trim() === '') {
        delete datosEnviar.password;
      }

      const idEditando = this.usuarioSeleccionadoId;
      const esSup = this.esRolSupervisor();
      this.usuarioService.actualizarUsuario(idEditando, datosEnviar).subscribe({
        next: () => {
          if (esSup) {
            this.sincronizarInstitucionesSupervisor(idEditando).subscribe({
              next: () => {
                this.sweetAlert.success('¡Actualizado!', 'El usuario y sus asignaciones se guardaron correctamente.');
                this.cerrarFormulario();
                this.cargarUsuarios();
                this.cargarInstitucionesYSedes(true);
              },
              error: () => {
                this.sweetAlert.success('¡Actualizado!', 'El usuario se actualizó correctamente.');
                this.cerrarFormulario();
                this.cargarUsuarios();
                this.cargarInstitucionesYSedes(true);
              }
            });
          } else {
            this.sweetAlert.success('¡Actualizado!', 'El usuario se actualizó correctamente.');
            this.cerrarFormulario();
            this.cargarUsuarios();
            this.cargarInstitucionesYSedes(true);
          }
        },
        error: (err) => {
          const mensajeError = this.formatearMensajeError(err);
          this.sweetAlert.error('Error de Servidor', mensajeError);
        }
      });
    } else {
      if (!datosEnviar.password) {
        this.sweetAlert.warning('Contraseña requerida', 'Debes ingresar una contraseña para registrar el usuario.');
        return;
      }

      const esSup = this.esRolSupervisor();
      this.usuarioService.crearUsuario(datosEnviar).subscribe({
        next: (nuevoUsuario: any) => {
          const nuevoId = nuevoUsuario?.id_usuario || nuevoUsuario?.id;
          if (esSup && nuevoId) {
            this.sincronizarInstitucionesSupervisor(nuevoId).subscribe({
              next: () => {
                this.sweetAlert.success('¡Creado!', 'El usuario y sus asignaciones se registraron correctamente.');
                this.cerrarFormulario();
                this.cargarUsuarios();
                this.cargarInstitucionesYSedes(true);
              },
              error: () => {
                this.sweetAlert.success('¡Creado!', 'El usuario se registró correctamente.');
                this.cerrarFormulario();
                this.cargarUsuarios();
                this.cargarInstitucionesYSedes(true);
              }
            });
          } else {
            this.sweetAlert.success('¡Creado!', 'El usuario se registró correctamente.');
            this.cerrarFormulario();
            this.cargarUsuarios();
            this.cargarInstitucionesYSedes(true);
          }
        },
        error: (err) => {
          const mensajeError = this.formatearMensajeError(err);
          this.sweetAlert.error('Error de Servidor', mensajeError);
        }
      });
    }
  }

  editarUsuario(usuario: any): void {
    this.abrirFormulario(usuario);
  }

  toggleEstadoUsuario(usuario: any): void {
    const id = usuario.id_usuario || usuario.id || usuario.pk || usuario.user_id;
    if (!id) {
      this.sweetAlert.error('Error', 'Este usuario no tiene un ID válido.');
      return;
    }

    const nuevoEstado = !usuario.is_active;
    const datosEnviar = {
      is_active: nuevoEstado
    };

    this.usuarioService.actualizarUsuario(id, datosEnviar).subscribe({
      next: () => {
        usuario.is_active = nuevoEstado;
        this.cargarInstitucionesYSedes(true);
        this.sweetAlert.success(
          nuevoEstado ? 'Usuario activado' : 'Usuario inactivado',
          `El usuario ahora está ${nuevoEstado ? 'Activo' : 'Inactivo'}.`
        );
        (this.cdr as any).detectChanges?.();
      },
      error: (err) => {
        const mensajeError = this.formatearMensajeError(err);
        this.sweetAlert.error('Error al cambiar estado', mensajeError);
        this.cdr.detectChanges();
      }
    });
  }

  eliminarUsuario(usuario: any): void {
    const id = usuario.id_usuario || usuario.id || usuario.pk || usuario.user_id;
    if (!id) {
      this.sweetAlert.error('Error', 'Este usuario no tiene un ID válido para eliminar.');
      return;
    }

    this.sweetAlert.confirm('¿Eliminar usuario?', `¿Deseas eliminar a ${usuario.nombre}?`, 'Sí, eliminar')
      .then((result: any) => {
        if (result.isConfirmed) {
          this.usuarioService.eliminarUsuario(id).subscribe({
            next: () => {
              this.sweetAlert.success('Eliminado', 'El usuario fue eliminado con éxito.');
              this.cargarUsuarios();
            },
            error: (err) => {
              const mensajeError = this.formatearMensajeError(err);
              this.sweetAlert.error('Error de Servidor', mensajeError);
            }
          });
        }
      });
  }
}