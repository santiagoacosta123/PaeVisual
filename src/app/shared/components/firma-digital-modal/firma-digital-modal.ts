import { CommonModule } from '@angular/common';
import {
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  ViewChild,
  inject,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  FirmaDigitalRegistro,
  PlanillasOperativasService,
  TipoFirmantePlanilla,
} from '../../../services/planillas-operativas.service';

interface PuntoTrazo {
  x: number;
  y: number;
}

@Component({
  selector: 'app-firma-digital-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './firma-digital-modal.html',
  styleUrls: ['./firma-digital-modal.css'],
})
export class FirmaDigitalModalComponent implements OnChanges {
  private readonly planillasService = inject(PlanillasOperativasService);

  @Input() abierto = false;
  @Input() tipoFirmante: TipoFirmantePlanilla = 'supervisor';
  @Input() tituloRol = '';
  @Input() nombreInicial = '';
  @Input() cedulaInicial = '';
  @Input() telefonoInicial = '';
  @Input() contextoDocumento = '';
  @Input() firmaExistente: FirmaDigitalRegistro | null = null;

  @Output() cerrar = new EventEmitter<void>();
  @Output() firmar = new EventEmitter<FirmaDigitalRegistro>();

  @ViewChild('canvasFirma') canvasRef?: ElementRef<HTMLCanvasElement>;

  nombre = '';
  cedula = '';
  telefono = '';
  aceptaConformidad = true;
  errorFormulario = '';

  trazos: PuntoTrazo[][] = [];
  private trazoActual: PuntoTrazo[] | null = null;
  private dibujando = false;
  private anchoLogico = 560;
  private altoLogico = 190;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['abierto']?.currentValue === true) {
      this.inicializarFormulario();
      setTimeout(() => this.prepararCanvas(), 0);
    }
  }

  @HostListener('document:keydown.escape')
  alPresionarEscape(): void {
    if (this.abierto) {
      this.cerrarModal();
    }
  }

  get etiquetaRol(): string {
    if (this.tituloRol.trim()) return this.tituloRol.trim();
    return 'SUPERVISOR / ENTREGA DE MERCANCÍAS';
  }

  get descripcionRol(): string {
    return 'Certifica el despacho y entrega conforme de las mercancías e inventario asignados a la sede.';
  }

  get tieneTrazo(): boolean {
    return this.trazos.some(t => t.length > 0);
  }

  private limpiarPlaceholder(valor: string | undefined): string {
    const limpio = String(valor || '').trim();
    return !limpio || /^_+$/.test(limpio) ? '' : limpio;
  }

  private inicializarFormulario(): void {
    this.nombre =
      this.limpiarPlaceholder(this.firmaExistente?.firmanteNombre) ||
      this.limpiarPlaceholder(this.nombreInicial);
    this.cedula =
      this.limpiarPlaceholder(this.firmaExistente?.firmanteCedula) ||
      this.limpiarPlaceholder(this.cedulaInicial);
    this.telefono =
      this.limpiarPlaceholder(this.firmaExistente?.firmanteTelefono) ||
      this.limpiarPlaceholder(this.telefonoInicial);
    this.aceptaConformidad = true;
    this.errorFormulario = '';
    this.trazos = [];
    this.trazoActual = null;
    this.dibujando = false;
  }

  private prepararCanvas(): void {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    this.anchoLogico = rect.width > 0 ? Math.round(rect.width) : 560;
    this.altoLogico = rect.height > 0 ? Math.round(rect.height) : 190;

    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
    canvas.width = this.anchoLogico * dpr;
    canvas.height = this.altoLogico * dpr;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.redibujarTrazos();
  }

  alIniciarTrazo(event: PointerEvent): void {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas) return;

    event.preventDefault();
    try {
      canvas.setPointerCapture?.(event.pointerId);
    } catch {
      // Ignorar si el entorno no soporta pointer capture
    }

    const punto = this.obtenerPuntoRelativo(event, canvas);
    this.dibujando = true;
    this.errorFormulario = '';
    this.trazoActual = [punto];
    this.trazos.push(this.trazoActual);
    this.redibujarTrazos();
  }

  alMoverTrazo(event: PointerEvent): void {
    if (!this.dibujando || !this.trazoActual) return;
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas) return;

    event.preventDefault();
    const punto = this.obtenerPuntoRelativo(event, canvas);
    const ultimo = this.trazoActual[this.trazoActual.length - 1];
    const dist = Math.hypot(punto.x - ultimo.x, punto.y - ultimo.y);
    if (dist < 1.2) return;

    this.trazoActual.push(punto);
    this.redibujarTrazos();
  }

  alFinalizarTrazo(event?: PointerEvent): void {
    if (!this.dibujando) return;
    const canvas = this.canvasRef?.nativeElement;
    if (canvas && event) {
      try {
        canvas.releasePointerCapture?.(event.pointerId);
      } catch {
        // Ignorar si ya fue liberado
      }
    }
    this.dibujando = false;
    this.trazoActual = null;
  }

  private obtenerPuntoRelativo(event: PointerEvent, canvas: HTMLCanvasElement): PuntoTrazo {
    const rect = canvas.getBoundingClientRect();
    const ancho = rect.width > 0 ? rect.width : this.anchoLogico;
    const alto = rect.height > 0 ? rect.height : this.altoLogico;
    const x = Math.max(0, Math.min(ancho, event.clientX - rect.left));
    const y = Math.max(0, Math.min(alto, event.clientY - rect.top));
    return { x, y };
  }

  private redibujarTrazos(): void {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, this.anchoLogico, this.altoLogico);
    ctx.strokeStyle = '#0f172a';
    ctx.fillStyle = '#0f172a';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const trazo of this.trazos) {
      if (trazo.length === 0) continue;
      if (trazo.length === 1) {
        ctx.beginPath();
        ctx.arc(trazo[0].x, trazo[0].y, 1.3, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }

      ctx.beginPath();
      ctx.moveTo(trazo[0].x, trazo[0].y);
      for (let i = 1; i < trazo.length - 1; i++) {
        const midX = (trazo[i].x + trazo[i + 1].x) / 2;
        const midY = (trazo[i].y + trazo[i + 1].y) / 2;
        ctx.quadraticCurveTo(trazo[i].x, trazo[i].y, midX, midY);
      }
      const ultimo = trazo[trazo.length - 1];
      ctx.lineTo(ultimo.x, ultimo.y);
      ctx.stroke();
    }
  }

  deshacerUltimoTrazo(): void {
    if (this.trazos.length === 0) return;
    this.trazos.pop();
    this.redibujarTrazos();
  }

  limpiarCanvas(): void {
    this.trazos = [];
    this.trazoActual = null;
    this.dibujando = false;
    this.errorFormulario = '';
    this.redibujarTrazos();
  }

  cerrarModal(): void {
    this.cerrar.emit();
  }

  confirmarFirma(): void {
    const nombreLimpio = this.nombre.trim();
    const cedulaLimpia = this.cedula.trim();
    const telefonoLimpio = this.telefono.trim();

    if (nombreLimpio.length < 3) {
      this.errorFormulario = 'Ingresa el nombre completo del firmante (mínimo 3 caracteres).';
      return;
    }
    if (cedulaLimpia.length < 4) {
      this.errorFormulario = 'Ingresa el número de cédula o documento del firmante.';
      return;
    }
    if (!this.tieneTrazo) {
      this.errorFormulario = 'Traza la firma digital dentro del recuadro antes de confirmar.';
      return;
    }
    if (!this.aceptaConformidad) {
      this.errorFormulario = 'Debes confirmar la declaración de veracidad de la entrega.';
      return;
    }

    const imagenDataUrl = this.exportarImagenFirma();
    const fechaHora = new Date().toISOString();
    const codigoVerificacion = this.planillasService.generarCodigoVerificacionFirma({
      tipo: this.tipoFirmante,
      nombre: nombreLimpio,
      cedula: cedulaLimpia,
      contexto: this.contextoDocumento || 'REMISION_PAE',
      fechaHora,
    });

    this.firmar.emit({
      imagenDataUrl,
      firmanteNombre: nombreLimpio,
      firmanteCedula: cedulaLimpia,
      ...(telefonoLimpio ? { firmanteTelefono: telefonoLimpio } : {}),
      cargo: this.etiquetaRol,
      fechaHora,
      codigoVerificacion,
    });
  }

  private exportarImagenFirma(): string {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas) return '';
    try {
      return canvas.toDataURL('image/png');
    } catch {
      return '';
    }
  }
}
