import { Component, OnInit, OnDestroy, ChangeDetectorRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { forkJoin, of } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';
import { AuthService, AuthenticatedUser } from '../core/auth/auth.service';
import { SweetAlertService } from '../core/services/sweet-alert.service';
import { ReconocimientoFacialService } from '../services/reconocimiento-facial.service';
import { environment } from '../../environments/environment';

@Component({
  selector: 'app-perfil',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule],
  templateUrl: './perfil.html',
  styleUrls: ['./perfil.css']
})
export class PerfilComponent implements OnInit, OnDestroy {
  private fb = inject(FormBuilder);
  private http = inject(HttpClient);
  private authService = inject(AuthService);
  private sweetAlert = inject(SweetAlertService);
  private cdr = inject(ChangeDetectorRef);
  private facialService = inject(ReconocimientoFacialService);

  contratosInstitucion: { numeroContrato: string; estado: string }[] = [];
  sedesInstitucion: { id_sede: number; nombre_sede: string; cupos: number }[] = [];
  cargandoContrato = false;

  cargando = false;
  guardando = false;
  modoEdicion = false;
  mensajeExito = '';
  mensajeError = '';

  // Control de pestañas en la interfaz
  tabActiva: 'info' | 'facial' | 'seguridad' = 'info';

  // Variables para Cambio de Contraseña
  passwordForm = {
    actual: '',
    nueva: '',
    confirmar: ''
  };
  passwordProcesando = false;
  passwordError = '';
  passwordMensaje = '';
  mostrarPasswordActual = false;
  mostrarPasswordNueva = false;
  mostrarPasswordConfirmar = false;

  // Variables para Reconocimiento Facial Biométrico en Perfil
  tieneBiometria = false;
  cargandoBiometria = false;
  mostrarModalFacial = false;
  pasoFacial: 1 | 2 | 3 = 1;
  fotoCapturada = '';
  mensajeFacial = '';
  cargandoFacial = false;
  streamVideo: MediaStream | null = null;

  // Criterio 1: Datos actuales del usuario autenticado
  usuario: AuthenticatedUser | null = null;

  // Criterios 2 y 4: Formulario reactivo con campos autorizados y validaciones
  perfilForm: FormGroup = this.fb.group({
    nombre: [
      '',
      [
        Validators.required,
        Validators.minLength(2),
        Validators.pattern(/^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ\s\.\-]+$/)
      ]
    ],
    apellido: [
      '',
      [
        Validators.required,
        Validators.minLength(2),
        Validators.pattern(/^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ\s\.\-]+$/)
      ]
    ]
  });

  ngOnInit(): void {
    this.cargarDatosUsuario();
    this.consultarBiometria();
    this.cargarInfoContratoInstitucion();
  }

  private extraerLista(res: any): any[] {
    if (Array.isArray(res)) return res;
    if (res && typeof res === 'object') {
      if (Array.isArray(res.results)) return res.results;
      if (Array.isArray(res.data)) return res.data;
    }
    return [];
  }

  private cargarInfoContratoInstitucion(): void {
    if (this.esSuperAdmin || this.esSupervisor) return;
    this.cargandoContrato = true;

    const userInstId = Number(this.usuario?.id_institucion || this.authService.obtenerUsuario()?.id_institucion || 0) || null;

    forkJoin({
      sedes: this.http.get<unknown>(`${environment.apiUrl}/sedes/`).pipe(catchError(() => of([]))),
      contratos: this.http.get<unknown>(`${environment.apiUrl}/contratos/`).pipe(
        catchError(() => of([])),
        switchMap((res) => {
          const lista = this.extraerLista(res);
          const filtrados = userInstId
            ? lista.filter((c: any) => !c.id_institucion || Number(c.id_institucion) === userInstId)
            : lista;
          if (filtrados.length === 0) return of([]);
          const peticiones = filtrados.slice(0, 8).map((c: any) => {
            const idC = Number(c.id_contrato || c.id);
            return this.http.get<any>(`${environment.apiUrl}/contratos/${idC}/distribucion/`).pipe(
              map((dist) => ({ contrato: c, dist })),
              catchError(() => of({ contrato: c, dist: null }))
            );
          });
          return forkJoin(peticiones);
        })
      )
    }).subscribe({
      next: ({ sedes, contratos }) => {
        const rawSedes = this.extraerLista(sedes).filter((s: any) =>
          !userInstId || !s.id_institucion || Number(s.id_institucion) === userInstId
        );
        const sedesIdsInst = new Set(rawSedes.map((s: any) => Number(s.id_sede || s.id)));
        const cuposPorSede = new Map<number, number>();
        const contratosMap = new Map<string, { numeroContrato: string; estado: string }>();

        for (const item of contratos as any[]) {
          const c = item?.contrato;
          const dist = item?.dist;
          if (!c) continue;
          const num = String(c.numero_contrato || c.codigo || `CTR-${c.id_contrato || c.id}`).trim();
          const est = String(c.estado || 'Activo').trim();
          const sedesDist = Array.isArray(dist?.sedes) ? dist.sedes : [];
          const perteneceInst =
            (userInstId && Number(c.id_institucion) === userInstId) ||
            sedesDist.some((sd: any) => sedesIdsInst.has(Number(sd.id_sede || sd.id)));

          if (perteneceInst || !userInstId) {
            if (!contratosMap.has(num)) {
              contratosMap.set(num, { numeroContrato: num, estado: est });
            }
            for (const sd of sedesDist) {
              const idS = Number(sd.id_sede || sd.id || 0);
              const cup = Number(sd.cupos_asignados ?? sd.cuposAsignados ?? sd.cupos ?? 0);
              if (idS > 0 && cup > 0 && !cuposPorSede.has(idS)) {
                cuposPorSede.set(idS, cup);
              }
            }
          }
        }

        this.contratosInstitucion = Array.from(contratosMap.values());
        this.sedesInstitucion = rawSedes.map((s: any) => {
          const idS = Number(s.id_sede || s.id);
          return {
            id_sede: idS,
            nombre_sede: String(s.nombre_sede || s.nombre || `Sede ${idS}`),
            cupos: cuposPorSede.get(idS) ?? Number(s.cupos_totales ?? s.cupos ?? 0)
          };
        });
        this.cargandoContrato = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.cargandoContrato = false;
        this.cdr.detectChanges();
      }
    });
  }

  onFotoSeleccionada(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;
    const file = input.files[0];

    if (!file.type.startsWith('image/')) {
      void this.sweetAlert.warning('Archivo no válido', 'Por favor selecciona una imagen válida (JPG o PNG).');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const base64 = reader.result as string;
      this.authService.actualizarPerfil({ foto_perfil: base64 }).subscribe({
        next: () => {
          if (this.usuario) {
            this.usuario.foto_perfil = base64;
          }
          void this.sweetAlert.success('Foto actualizada', 'Tu foto de perfil se guardó correctamente.');
          this.cdr.detectChanges();
        },
        error: () => {
          void this.sweetAlert.error('Error', 'No se pudo guardar la foto de perfil en el servidor.');
        }
      });
    };
    reader.readAsDataURL(file);
  }

  eliminarFotoPerfil(): void {
    this.authService.actualizarPerfil({ foto_perfil: '' }).subscribe({
      next: () => {
        if (this.usuario) {
          this.usuario.foto_perfil = null;
        }
        void this.sweetAlert.success('Foto eliminada', 'Se restableció el avatar por defecto.');
        this.cdr.detectChanges();
      },
      error: () => {
        void this.sweetAlert.error('Error', 'No fue posible eliminar la foto de perfil.');
      }
    });
  }

  ngOnDestroy(): void {
    if (this.streamVideo) {
      this.streamVideo.getTracks().forEach(track => track.stop());
      this.streamVideo = null;
    }
  }

  get nombreControl() {
    return this.perfilForm.get('nombre');
  }

  get apellidoControl() {
    return this.perfilForm.get('apellido');
  }

  get iniciales(): string {
    const n = this.usuario?.nombre?.trim();
    const a = this.usuario?.apellido?.trim();
    if (n && a) {
      return (n.charAt(0) + a.charAt(0)).toUpperCase();
    }
    if (n) {
      const partes = n.split(/\s+/).filter(Boolean);
      if (partes.length >= 2) {
        return (partes[0].charAt(0) + partes[1].charAt(0)).toUpperCase();
      }
      return n.slice(0, 2).toUpperCase();
    }
    if (this.usuario?.correo) {
      return this.usuario.correo.slice(0, 2).toUpperCase();
    }
    return 'SA';
  }

  get esSupervisor(): boolean {
    if (this.usuario?.correo?.toLowerCase().includes('supervisor')) return true;
    if (Array.isArray(this.usuario?.instituciones_supervisor) && this.usuario.instituciones_supervisor.length > 0) return true;
    return this.authService.esSupervisor(this.usuario?.rol);
  }

  get esSuperAdmin(): boolean {
    if (this.esSupervisor || this.authService.esSupervisor(this.usuario?.rol) || this.authService.esJefa(this.usuario?.rol)) {
      return false;
    }
    if (this.usuario?.correo?.toLowerCase().includes('superadmin')) return true;
    return this.authService.esSuperAdministrador(this.usuario?.rol);
  }

  get esAdmin(): boolean {
    if (this.esSupervisor || this.esSuperAdmin || this.authService.esJefa(this.usuario?.rol)) {
      return false;
    }
    return true;
  }

  get rolDisplay(): string {
    if (this.esSupervisor || this.authService.esSupervisor(this.usuario?.rol)) {
      return 'Supervisor';
    }
    if (this.esSuperAdmin || this.authService.esSuperAdministrador(this.usuario?.rol)) {
      return 'Super Administrador';
    }
    if (this.authService.esJefa(this.usuario?.rol)) {
      return 'Jefa de manipuladoras';
    }
    return 'Administrador';
  }

  /**
   * Criterio 1: Visualización de datos actuales desde el backend (/api/usuarios/me/)
   */
  cargarDatosUsuario(): void {
    this.cargando = true;
    this.usuario = this.authService.obtenerUsuario();

    this.authService.obtenerPerfil().subscribe({
      next: (perfilServidor) => {
        if (perfilServidor) {
          this.usuario = perfilServidor;
        }
        this.cargando = false;
        this.cdr.detectChanges();
      },
      error: () => {
        // En caso de modo offline o indisponibilidad temporal, conservar usuario local
        this.cargando = false;
        this.cdr.detectChanges();
      }
    });
  }

  /**
   * Criterios 2 y 3: Activación del formulario reactivo y precarga de información actual
   */
  activarEdicion(): void {
    this.mensajeExito = '';
    this.mensajeError = '';
    const u = this.usuario || this.authService.obtenerUsuario();

    this.perfilForm.patchValue({
      nombre: u?.nombre || '',
      apellido: u?.apellido || '',
    });
    this.perfilForm.markAsPristine();
    this.perfilForm.markAsUntouched();
    this.modoEdicion = true;
  }

  cancelarEdicion(): void {
    this.modoEdicion = false;
    this.mensajeError = '';
    this.mensajeExito = '';
    this.perfilForm.reset();
  }

  /**
   * Criterios 4, 5 y 6: Validación previa, restricción de campos protegidos y retroalimentación
   */
  guardarCambios(): void {
    if (this.perfilForm.invalid) {
      this.perfilForm.markAllAsTouched();
      this.mensajeError = 'Por favor verifica los campos obligatorios. El nombre y apellido deben tener al menos 2 letras válidas.';
      void this.sweetAlert.warning('Formulario incompleto', this.mensajeError);
      return;
    }

    this.guardando = true;
    this.mensajeError = '';
    this.mensajeExito = '';

    const { nombre, apellido } = this.perfilForm.value;

    // Criterio 5: Solo se transmiten los campos autorizados para autogestión
    this.authService.actualizarPerfil({
      nombre: nombre.trim(),
      apellido: apellido.trim(),
    }).subscribe({
      next: (actualizado) => {
        this.guardando = false;
        this.modoEdicion = false;
        if (this.usuario) {
          this.usuario = {
            ...this.usuario,
            nombre: actualizado.nombre ?? nombre.trim(),
            apellido: actualizado.apellido ?? apellido.trim(),
          };
        }
        this.mensajeExito = 'Perfil actualizado exitosamente.';
        void this.sweetAlert.success('Perfil actualizado', 'Tus datos se guardaron correctamente.');
        this.cdr.detectChanges();
      },
      error: (err: any) => {
        this.guardando = false;
        const detalle = err.error?.nombre?.[0]
          || err.error?.apellido?.[0]
          || err.error?.detail
          || err.message
          || 'No fue posible guardar los cambios en el servidor.';
        this.mensajeError = detalle;
        void this.sweetAlert.error('Error al actualizar', detalle);
        this.cdr.detectChanges();
      }
    });
  }

  // ==========================================
  // RECONOCIMIENTO FACIAL BIOMÉTRICO (PERFIL)
  // ==========================================

  consultarBiometria(): void {
    this.cargandoBiometria = true;
    this.facialService.consultarEstadoBiometria().subscribe({
      next: (res) => {
        this.tieneBiometria = Boolean(res?.tiene_biometria);
        this.cargandoBiometria = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.cargandoBiometria = false;
        this.cdr.detectChanges();
      }
    });
  }

  async abrirModalFacial(): Promise<void> {
    this.pasoFacial = 1;
    this.fotoCapturada = '';
    this.mensajeFacial = '';
    this.cargandoFacial = false;
    this.mostrarModalFacial = true;
    this.cdr.detectChanges();

    try {
      this.streamVideo = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }
      });
      setTimeout(() => {
        const videoElement = document.getElementById('videoWebcamPerfil') as HTMLVideoElement;
        if (videoElement && this.streamVideo) {
          videoElement.srcObject = this.streamVideo;
          videoElement.play();
        }
      }, 100);
    } catch (err) {
      this.mensajeFacial = 'No se pudo acceder a la cámara. Revisa los permisos de tu navegador.';
      this.cdr.detectChanges();
    }
  }

  cerrarModalFacial(): void {
    if (this.streamVideo) {
      this.streamVideo.getTracks().forEach(track => track.stop());
      this.streamVideo = null;
    }
    this.mostrarModalFacial = false;
    this.pasoFacial = 1;
    this.fotoCapturada = '';
    this.cargandoFacial = false;
    this.mensajeFacial = '';
    this.cdr.detectChanges();
  }

  capturarYRegistrarRostro(): void {
    const videoElement = document.getElementById('videoWebcamPerfil') as HTMLVideoElement;
    if (!videoElement) return;

    // 1. Capturar el fotograma directamente de la cámara en espejo horizontal
    const canvas = document.createElement('canvas');
    canvas.width = videoElement.videoWidth || 640;
    canvas.height = videoElement.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(videoElement, 0, 0, canvas.width, canvas.height);
    const imagenBase64 = canvas.toDataURL('image/jpeg', 0.95);
    this.fotoCapturada = imagenBase64;

    // 2. Activar la animación de escaneo en el paso 2
    this.pasoFacial = 2;
    this.cargandoFacial = true;
    this.mensajeFacial = '';
    this.cdr.detectChanges();

    // 3. Registrar biometría en el backend
    this.facialService.registrarRostro(imagenBase64).subscribe({
      next: () => {
        this.cargandoFacial = false;
        this.tieneBiometria = true;
        this.pasoFacial = 3;
        void this.sweetAlert.success('Rostro registrado', 'Tu biometría facial se vinculó exitosamente a tu cuenta.');
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.cargandoFacial = false;
        this.pasoFacial = 1;
        this.mensajeFacial = err.error?.detail || 'No se detectó un rostro claro en la imagen. Enfoca bien la cámara e inténtalo de nuevo.';
        this.cdr.detectChanges();
      }
    });
  }

  async confirmarEliminarBiometria(): Promise<void> {
    const result = await this.sweetAlert.confirm(
      '¿Desvincular rostro?',
      'Si eliminas tu biometría facial, no podrás iniciar sesión con tu rostro y deberás usar tu contraseña.',
      'Sí, desvincular'
    );
    if (result.isConfirmed) {
      this.facialService.eliminarBiometria().subscribe({
        next: () => {
          this.tieneBiometria = false;
          void this.sweetAlert.success('Biometría eliminada', 'Tu rostro ha sido desvinculado.');
          this.cdr.detectChanges();
        },
        error: () => {
          void this.sweetAlert.error('Error', 'No fue posible eliminar la biometría facial.');
        }
      });
    }
  }

  // ==========================================
  // CAMBIO DE CONTRASEÑA EN PERFIL
  // ==========================================
  private normalizarTexto(texto: string): string {
    return String(texto || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  private obtenerDatosPersonalesProhibidos(): { tokens: string[]; exactos: string[] } {
    const u = this.usuario || this.authService.obtenerUsuario();
    const tokens = new Set<string>();
    const exactos = new Set<string>();

    if (!u) return { tokens: [], exactos: [] };

    const agregarPartes = (valor?: string | null) => {
      if (!valor) return;
      for (const parte of this.normalizarTexto(valor).split(/[\s._-]+/)) {
        const limpia = parte.replace(/[^a-z0-9]/g, '');
        if (limpia.length >= 4) tokens.add(limpia);
        else if (limpia.length === 3) exactos.add(limpia);
      }
    };

    agregarPartes(u.nombre);
    agregarPartes(u.apellido);
    if (u.correo) {
      agregarPartes(u.correo.split('@')[0]);
    }
    const doc = this.normalizarTexto(u.numero_documento || '').replace(/[^a-z0-9]/g, '');
    if (doc.length >= 4) {
      tokens.add(doc);
    }

    return { tokens: Array.from(tokens), exactos: Array.from(exactos) };
  }

  private detectarPalabraComunODatoPersonal(password: string): string | null {
    if (!password) return null;

    const norm = this.normalizarTexto(password);
    const compact = norm.replace(/[^a-z0-9]/g, '');
    const soloLetras = norm.replace(/[^a-z]/g, '');

    if (/(.)\1{3,}/.test(norm)) {
      return 'Evita repetir el mismo carácter cuatro o más veces seguidas.';
    }

    const { tokens, exactos } = this.obtenerDatosPersonalesProhibidos();
    if (tokens.some(t => compact.includes(t)) || exactos.some(e => soloLetras === e)) {
      return 'Evita incluir tu nombre, apellido, correo o documento en la contraseña.';
    }

    const secuenciasYComunes = [
      '1234', '2345', '3456', '4567', '5678', '6789', '7890',
      '0987', '9876', '8765', '7654', '6543', '5432', '4321',
      'abcd', 'bcde', 'cdef', 'qwerty', 'asdf', 'zxcv',
      'password', 'contrasena'
    ];
    if (secuenciasYComunes.some(seq => compact.includes(seq))) {
      return 'Evita usar secuencias numéricas, de teclado o palabras comunes como "contraseña" o "password".';
    }

    const palabrasDebilesExactas = [
      'admin', 'administrador', 'supervisor', 'sirae', 'clave',
      'usuario', 'acceso', 'welcome', 'letmein', 'prueba',
      'test', 'colombia', 'pae', 'institucion', 'colegio', 'escuela'
    ];
    if (palabrasDebilesExactas.includes(soloLetras)) {
      return 'Evita palabras genéricas o relacionadas con el sistema sin mayor combinación.';
    }

    return null;
  }

  get reglaLongitud(): boolean {
    return this.passwordForm.nueva.length === 8;
  }

  get reglaMayuscula(): boolean {
    return /[A-ZÁÉÍÓÚÑÜ]/.test(this.passwordForm.nueva);
  }

  get reglaMinuscula(): boolean {
    return /[a-záéíóúñü]/.test(this.passwordForm.nueva);
  }

  get reglaNumero(): boolean {
    return /\d/.test(this.passwordForm.nueva);
  }

  get motivoDatosComunes(): string | null {
    return this.passwordForm.nueva ? this.detectarPalabraComunODatoPersonal(this.passwordForm.nueva) : null;
  }

  get reglaSinDatosComunes(): boolean {
    return this.passwordForm.nueva.length > 0 && this.motivoDatosComunes === null;
  }

  get reglaDiferenteActual(): boolean {
    return !this.passwordForm.actual || !this.passwordForm.nueva || this.passwordForm.nueva !== this.passwordForm.actual;
  }

  get reglaCombinacionCompleta(): boolean {
    return this.reglaLongitud && this.reglaMayuscula && this.reglaMinuscula && this.reglaNumero;
  }

  get passwordCoincide(): boolean {
    return Boolean(this.passwordForm.confirmar) && this.passwordForm.nueva === this.passwordForm.confirmar;
  }

  get requisitosPassword(): Array<{ etiqueta: string; cumplido: boolean }> {
    return [
      { etiqueta: '8 caracteres exactos', cumplido: this.reglaLongitud },
      { etiqueta: 'Una mayúscula', cumplido: this.reglaMayuscula },
      { etiqueta: 'Una minúscula', cumplido: this.reglaMinuscula },
      { etiqueta: 'Un número', cumplido: this.reglaNumero },
      { etiqueta: 'Sin datos personales ni palabras comunes', cumplido: this.reglaSinDatosComunes },
    ];
  }

  get fuerzaPassword(): { porcentaje: number; etiqueta: string; colorBarra: string; colorTexto: string } {
    if (!this.passwordForm.nueva) {
      return { porcentaje: 0, etiqueta: '', colorBarra: 'bg-slate-200', colorTexto: 'text-slate-400' };
    }
    const puntaje = [
      this.reglaLongitud,
      this.reglaMayuscula,
      this.reglaMinuscula,
      this.reglaNumero,
      this.reglaSinDatosComunes && this.reglaDiferenteActual,
    ].filter(Boolean).length;

    if (puntaje <= 2 || !this.reglaSinDatosComunes) {
      return { porcentaje: 35, etiqueta: 'Débil', colorBarra: 'bg-red-500', colorTexto: 'text-red-600' };
    }
    if (puntaje < 5) {
      return { porcentaje: 70, etiqueta: 'Media', colorBarra: 'bg-[#F5B81F]', colorTexto: 'text-[#B45309]' };
    }
    return { porcentaje: 100, etiqueta: 'Segura', colorBarra: 'bg-[#16a34a]', colorTexto: 'text-[#16a34a]' };
  }

  get erroresPasswordNueva(): string | null {
    if (!this.passwordForm.actual || !this.passwordForm.nueva || !this.passwordForm.confirmar) {
      return 'Por favor completa todos los campos requeridos.';
    }
    if (!this.reglaLongitud) {
      return 'La nueva contraseña debe tener exactamente 8 caracteres.';
    }
    if (!this.reglaMayuscula) {
      return 'La nueva contraseña debe incluir al menos una letra mayúscula.';
    }
    if (!this.reglaMinuscula) {
      return 'La nueva contraseña debe incluir al menos una letra minúscula.';
    }
    if (!this.reglaNumero) {
      return 'La nueva contraseña debe incluir al menos un número.';
    }
    const motivoComun = this.motivoDatosComunes;
    if (motivoComun) {
      return motivoComun;
    }
    if (this.passwordForm.nueva === this.passwordForm.actual) {
      return 'La nueva contraseña debe ser diferente a la contraseña actual.';
    }
    if (this.passwordForm.nueva !== this.passwordForm.confirmar) {
      return 'Las nuevas contraseñas no coinciden.';
    }
    return null;
  }

  limpiarAlertasPassword(): void {
    if (this.passwordError) this.passwordError = '';
    if (this.passwordMensaje) this.passwordMensaje = '';
  }

  cambiarPassword(): void {
    this.passwordError = '';
    this.passwordMensaje = '';

    const errorValidacion = this.erroresPasswordNueva;
    if (errorValidacion) {
      this.passwordError = errorValidacion;
      void this.sweetAlert.warning('Revisa tu nueva contraseña', errorValidacion);
      return;
    }

    this.passwordProcesando = true;
    this.authService.cambiarContrasena({
      password_actual: this.passwordForm.actual,
      nueva_password: this.passwordForm.nueva,
      confirmar_password: this.passwordForm.confirmar,
    }).subscribe({
      next: (res: any) => {
        this.passwordProcesando = false;
        this.passwordMensaje = res.mensaje || 'Contraseña actualizada correctamente.';
        this.passwordForm = { actual: '', nueva: '', confirmar: '' };
        void this.sweetAlert.success('Contraseña actualizada', this.passwordMensaje);
        this.cdr.detectChanges();
      },
      error: (err: any) => {
        this.passwordProcesando = false;
        this.passwordError = err.error?.error || err.error?.detail || 'No fue posible actualizar la contraseña.';
        void this.sweetAlert.error('Error', this.passwordError);
        this.cdr.detectChanges();
      }
    });
  }
}
