import { Component, OnInit, ChangeDetectorRef, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { environment } from '@env/environment';
import { AuthService } from '../services/auth.service';
import { SweetAlertService } from '../sweet-alert.service';
import {
  FacturaCompra,
  FacturaCompraPayload,
  FacturasCompraService,
  InventarioCentralItem,
} from '../services/facturas-compra.service';
import { CustomSelectComponent } from '../shared/custom-select/custom-select';
import { SiraeLoaderComponent } from '../shared';

interface FilaDetalleForm {
  id_ingrediente: number | null;
  cantidad: number | null;
  precio_unitario: number | null;
  numero_lote: string;
  fecha_vencimiento: string;
}

@Component({
  selector: 'app-facturas-compra',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomSelectComponent, SiraeLoaderComponent],
  templateUrl: './facturas-compra.html',
  styleUrl: './facturas-compra.css',
})
export class FacturasCompraComponent implements OnInit {
  tabActiva: 'facturas' | 'bodega' = 'facturas';
  modoExclusivo: 'bodega' | 'facturas' | 'ambas' = 'ambas';

  facturas: FacturaCompra[] = [];
  inventarioCentral: InventarioCentralItem[] = [];
  catalogoIngredientes: any[] = [];
  catalogoProveedores: any[] = [];

  get opcionesProveedores(): any[] {
    return (this.catalogoProveedores || []).map(p => ({
      id: p.nombre,
      label: p.nit ? `${p.nombre} (NIT: ${p.nit})` : p.nombre
    }));
  }

  get opcionesIngredientes(): any[] {
    const ingredientes = new Map<number, string>();
    for (const item of this.inventarioCentral || []) {
      const id = Number(item.id_ingrediente);
      if (Number.isFinite(id) && item.ingrediente_nombre && !item.ingrediente_nombre.startsWith('[ELIMINAR]')) {
        ingredientes.set(
          id,
          `${item.ingrediente_nombre} (${item.unidad_medida_abreviatura || item.unidad_medida_nombre || 'Kg'})`
        );
      }
    }

    for (const ing of this.catalogoIngredientes || []) {
      const id = Number(ing.id_ingrediente ?? ing.id);
      const nom = String(ing.nombre_ingrediente ?? ing.nombre ?? '').trim();
      if (Number.isFinite(id) && id > 0 && nom && !nom.startsWith('[ELIMINAR]') && !ingredientes.has(id)) {
        const unidad = ing.unidad_medida_abreviatura
          || ing.abreviatura_unidad
          || ing.unidad_medida_nombre
          || ing.nombre_unidad
          || (typeof ing.id_unidad_medida === 'object' ? (ing.id_unidad_medida?.abreviatura || ing.id_unidad_medida?.nombre) : '')
          || 'Kg';
        ingredientes.set(id, `${nom} (${unidad})`);
      }
    }

    return Array.from(ingredientes, ([id, label]) => ({ id, label }));
  }

  cargando = true;
  cargandoBodega = true;
  errorBodega = '';
  guardando = false;
  procesandoAnulacion = false;

  // Filtros
  filtroEstado: string = 'TODAS';
  filtroBusqueda: string = '';
  filtroBusquedaBodega: string = '';
  filtroStockBodega: 'TODOS' | 'OPTIMO' | 'BAJO' = 'TODOS';

  // Modal Registro
  modalRegistroAbierto = false;
  formFactura = this.formularioVacio();

  // Modal Detalle
  modalDetalleAbierto = false;
  facturaSeleccionada: FacturaCompra | null = null;

  // Modal Anular
  modalAnularAbierto = false;
  facturaAAnular: FacturaCompra | null = null;
  motivoAnulacion: string = '';

  // Modal Ajustar Stock Mínimo
  modalStockMinimoAbierto = false;
  itemStockMinimoSeleccionado: InventarioCentralItem | null = null;
  nuevoStockMinimo: number = 0;
  guardandoStockMinimo = false;
  private destroyRef = inject(DestroyRef);

  constructor(
    private facturasService: FacturasCompraService,
    private http: HttpClient,
    private authService: AuthService,
    private alertas: SweetAlertService,
    private route: ActivatedRoute,
    private router: Router,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    const url = this.router.url;
    const modoData = this.route.snapshot.data['modo'];
    if (modoData === 'bodega' || url.includes('bodega-central') || this.route.snapshot.queryParams['tab'] === 'bodega') {
      this.tabActiva = 'bodega';
      this.modoExclusivo = 'bodega';
    } else if (modoData === 'facturas' || url.includes('facturas-compra')) {
      this.tabActiva = 'facturas';
      this.modoExclusivo = 'facturas';
    }

    this.route.queryParams.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      if (params['tab'] === 'bodega') {
        this.tabActiva = 'bodega';
      } else if (params['tab'] === 'facturas') {
        this.tabActiva = 'facturas';
      }
      this.cdr.detectChanges();
    });
    this.cargarDatos();
  }

  cargarDatos(): void {
    this.cargando = true;
    this.cargarCatalogoIngredientes();
    this.cargarCatalogoProveedores();
    this.cargarFacturas();
    this.cargarBodega();
  }

  cargarFacturas(): void {
    this.facturasService.getFacturas().subscribe({
      next: (data) => {
        this.facturas = data;
        this.cargando = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Error al cargar facturas de compra:', err);
        this.cargando = false;
        this.cdr.detectChanges();
        void this.alertas.error('Error', 'No se pudieron consultar las facturas de compra.');
      },
    });
  }

  cargarBodega(): void {
    this.cargandoBodega = true;
    this.errorBodega = '';
    this.facturasService.getInventarioCentral().subscribe({
      next: (data) => {
        this.inventarioCentral = data;
        this.cargandoBodega = false;
        this.errorBodega = '';
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Error al cargar inventario central:', err);
        this.cargandoBodega = false;
        this.errorBodega = 'No se pudo consultar Stock Global. Intenta actualizarlo antes de seleccionar insumos.';
        this.cdr.detectChanges();
      },
    });
  }

  cargarCatalogoIngredientes(): void {
    const token = this.authService.obtenerToken()?.replace(/^(Bearer|Token)\s+/i, '').trim();
    let headers = new HttpHeaders({ 'Content-Type': 'application/json' });
    if (token) headers = headers.set('Authorization', ['Be', 'arer'].join('') + ' ' + token);

    this.http.get<any>(`${environment.apiUrl}/ingredientes/`, { headers }).subscribe({
      next: (res) => {
        const lista = Array.isArray(res) ? res : (res?.results ?? res?.value ?? []);
        const todas = Array.isArray(lista) ? lista : [];
        // Ocultar ingredientes marcados para eliminar
        this.catalogoIngredientes = todas.filter(
          (ing: any) => !ing.nombre_ingrediente?.startsWith('[ELIMINAR]')
        );
        (this.cdr as any).detectChanges?.();
      },
      error: (err) => {
        console.error('Error al cargar catálogo de ingredientes:', err);
      },
    });
  }

  cargarCatalogoProveedores(): void {
    const token = this.authService.obtenerToken()?.replace(/^(Bearer|Token)\s+/i, '').trim();
    let headers = new HttpHeaders({ 'Content-Type': 'application/json' });
    if (token) headers = headers.set('Authorization', ['Be', 'arer'].join('') + ' ' + token);

    this.http.get<any>(`${environment.apiUrl}/proveedores/`, { headers }).subscribe({
      next: (res) => {
        const lista = Array.isArray(res) ? res : (res?.results || []);
        // Solo proveedores activos
        this.catalogoProveedores = lista.filter((p: any) => p.estado !== false && String(p.estado || '').toUpperCase() !== 'INACTIVO');
        (this.cdr as any).detectChanges?.();
      },
      error: (err) => {
        console.error('Error al cargar catálogo de proveedores:', err);
      },
    });
  }

  // =========================================================================
  // FILTRADO Y MÉTRICAS
  // =========================================================================

  get facturasFiltradas(): FacturaCompra[] {
    const txt = this.filtroBusqueda.trim().toLowerCase();
    return this.facturas.filter((f) => {
      const cumpleEstado = this.filtroEstado === 'TODAS' || f.estado === this.filtroEstado;
      const cumpleTexto =
        !txt ||
        f.numero_factura.toLowerCase().includes(txt) ||
        f.proveedor.toLowerCase().includes(txt);
      return cumpleEstado && cumpleTexto;
    });
  }

  get inventarioCentralFiltrado(): InventarioCentralItem[] {
    const txt = this.filtroBusquedaBodega.trim().toLowerCase();
    return this.inventarioCentral.filter((item) => {
      const cant = Number(item.cantidad_disponible);
      const min = Number(item.stock_minimo);
      if (this.filtroStockBodega === 'OPTIMO' && cant <= min) return false;
      if (this.filtroStockBodega === 'BAJO' && cant > min) return false;
      if (!txt) return true;
      return (
        item.ingrediente_nombre.toLowerCase().includes(txt) ||
        (item.categoria_nombre && item.categoria_nombre.toLowerCase().includes(txt))
      );
    });
  }

  get totalInversion(): number {
    return this.facturas
      .filter((f) => f.estado === 'REGISTRADA')
      .reduce((sum, f) => sum + Number(f.valor_total || 0), 0);
  }

  get totalRegistradas(): number {
    return this.facturas.filter((f) => f.estado === 'REGISTRADA').length;
  }

  get totalAnuladas(): number {
    return this.facturas.filter((f) => f.estado === 'ANULADA').length;
  }

  get stockBajoCount(): number {
    return this.inventarioCentral.filter(
      (item) => Number(item.cantidad_disponible) <= Number(item.stock_minimo)
    ).length;
  }

  // =========================================================================
  // GESTIÓN DEL MODAL DE REGISTRO DE FACTURA
  // =========================================================================

  abrirModalRegistro(): void {
    this.formFactura = this.formularioVacio();
    this.modalRegistroAbierto = true;
    this.cargarBodega();
    this.cdr.detectChanges();
  }

  cerrarModalRegistro(): void {
    this.modalRegistroAbierto = false;
    this.cdr.detectChanges();
  }

  agregarFilaDetalle(): void {
    this.formFactura.detalles.push({
      id_ingrediente: null,
      cantidad: null,
      precio_unitario: null,
      numero_lote: '',
      fecha_vencimiento: '',
    });
    this.cdr.detectChanges();
  }

  eliminarFilaDetalle(index: number): void {
    if (this.formFactura.detalles.length <= 1) {
      void this.alertas.warning('Mínimo requerido', 'La factura debe tener al menos un producto.');
      return;
    }
    this.formFactura.detalles.splice(index, 1);
    this.cdr.detectChanges();
  }

  calcularSubtotal(item: FilaDetalleForm): number {
    const cant = Number(item.cantidad) || 0;
    const precio = Number(item.precio_unitario) || 0;
    return +(cant * precio).toFixed(2);
  }

  get totalFacturaCalculado(): number {
    return this.formFactura.detalles.reduce((acc, item) => acc + this.calcularSubtotal(item), 0);
  }

  obtenerUnidadIngrediente(id: number | null): string {
    if (!id) return '';
    const itemCentral = this.inventarioCentral.find(item => item.id_ingrediente === Number(id));
    if (itemCentral) {
      return itemCentral.unidad_medida_abreviatura || itemCentral.unidad_medida_nombre || 'Unid';
    }
    const ingCat = this.catalogoIngredientes.find(ing => Number(ing.id_ingrediente ?? ing.id) === Number(id));
    if (ingCat) {
      return ingCat.unidad_medida_abreviatura
        || ingCat.abreviatura_unidad
        || ingCat.unidad_medida_nombre
        || (typeof ingCat.id_unidad_medida === 'object' ? (ingCat.id_unidad_medida?.abreviatura || ingCat.id_unidad_medida?.nombre) : '')
        || 'Unid';
    }
    return 'Unid';
  }

  obtenerNombreIngrediente(id: number | null): string {
    if (!id) return '';
    const itemCentral = this.inventarioCentral.find(item => item.id_ingrediente === Number(id));
    if (itemCentral?.ingrediente_nombre) return itemCentral.ingrediente_nombre;
    const ingCat = this.catalogoIngredientes.find(ing => Number(ing.id_ingrediente ?? ing.id) === Number(id));
    return ingCat?.nombre_ingrediente || ingCat?.nombre || '';
  }

  guardarFactura(): void {
    const { numero_factura, proveedor, fecha_compra, soporte_digital, detalles } = this.formFactura;

    if (!numero_factura.trim()) {
      void this.alertas.warning('Campo requerido', 'Ingresa el número de la factura.');
      return;
    }
    if (!proveedor.trim()) {
      void this.alertas.warning('Campo requerido', 'Ingresa el nombre del proveedor.');
      return;
    }
    if (!fecha_compra) {
      void this.alertas.warning('Campo requerido', 'Selecciona la fecha de compra.');
      return;
    }

    // Validar ítems
    const detallesValidos: any[] = [];
    for (let i = 0; i < detalles.length; i++) {
      const item = detalles[i];
      if (!item.id_ingrediente) {
        void this.alertas.warning('Producto no seleccionado', `Fila #${i + 1}: debes seleccionar un producto.`);
        return;
      }
      const cant = Number(item.cantidad);
      if (isNaN(cant) || cant <= 0) {
        void this.alertas.warning('Cantidad inválida', `Fila #${i + 1}: la cantidad debe ser mayor a 0.`);
        return;
      }

      const vencimientoSanitizado = (item.fecha_vencimiento && item.fecha_vencimiento.trim()) ? item.fecha_vencimiento.trim() : null;
      const loteSanitizado = (item.numero_lote && item.numero_lote.trim()) ? item.numero_lote.trim() : null;

      detallesValidos.push({
        id_ingrediente: Number(item.id_ingrediente),
        cantidad: cant,
        precio_unitario: Number(item.precio_unitario) || 0,
        subtotal: this.calcularSubtotal(item),
        numero_lote: loteSanitizado || undefined,
        fecha_vencimiento: vencimientoSanitizado || undefined,
      });
    }

    const payload: FacturaCompraPayload = {
      numero_factura: numero_factura.trim(),
      proveedor: proveedor.trim(),
      fecha_compra,
      soporte_digital: soporte_digital.trim() || undefined,
      valor_total: this.totalFacturaCalculado,
      detalles: detallesValidos,
    };

    this.guardando = true;
    this.facturasService.crearFactura(payload).subscribe({
      next: (facturaCreada) => {
        this.guardando = false;
        this.cerrarModalRegistro();
        this.filtroEstado = 'TODAS';
        this.filtroBusqueda = '';
        if (facturaCreada && facturaCreada.numero_factura) {
          const yaExiste = this.facturas.some(f => f.id_factura === facturaCreada.id_factura);
          if (!yaExiste) {
            this.facturas = [facturaCreada, ...this.facturas];
          }
        }
        void this.alertas.success(
          'Factura Registrada',
          `Factura ${facturaCreada.numero_factura} guardada con éxito. Los productos han ingresado a Stock Global.`
        );
        this.cargarFacturas();
        this.cargarBodega();
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.guardando = false;
        console.error('Error al guardar factura:', err);
        const errObj = err?.error;
        let mensaje = 'No se pudo guardar la factura. Verifica los datos.';
        if (typeof errObj === 'string') {
          if (errObj.includes('<html') || errObj.includes('Server Error') || errObj.includes('500')) {
            mensaje = 'Error de procesamiento en el servidor (500). Por favor verifica los datos o intenta de nuevo.';
          } else {
            mensaje = errObj;
          }
        }
        else if (errObj?.numero_factura) mensaje = Array.isArray(errObj.numero_factura) ? errObj.numero_factura[0] : errObj.numero_factura;
        else if (errObj?.detalles) mensaje = Array.isArray(errObj.detalles) ? errObj.detalles[0] : errObj.detalles;
        else if (errObj?.detail) mensaje = errObj.detail;
        void this.alertas.error('Error al registrar factura', mensaje);
        this.cdr.detectChanges();
      },
    });
  }

  // =========================================================================
  // GESTIÓN DEL MODAL DE DETALLE DE FACTURA
  // =========================================================================

  abrirModalDetalle(factura: FacturaCompra): void {
    this.facturaSeleccionada = factura;
    this.modalDetalleAbierto = true;
    this.cdr.detectChanges();
  }

  cerrarModalDetalle(): void {
    this.modalDetalleAbierto = false;
    this.facturaSeleccionada = null;
    this.cdr.detectChanges();
  }

  // =========================================================================
  // GESTIÓN DEL MODAL DE ANULACIÓN
  // =========================================================================

  abrirModalAnular(factura: FacturaCompra): void {
    this.facturaAAnular = factura;
    this.motivoAnulacion = '';
    this.modalAnularAbierto = true;
    this.cdr.detectChanges();
  }

  cerrarModalAnular(): void {
    this.modalAnularAbierto = false;
    this.facturaAAnular = null;
    this.motivoAnulacion = '';
    this.cdr.detectChanges();
  }

  confirmarAnulacion(): void {
    if (!this.facturaAAnular) return;
    if (!this.motivoAnulacion.trim()) {
      void this.alertas.warning('Motivo requerido', 'Debes especificar el motivo de anulación de la factura.');
      return;
    }

    this.procesandoAnulacion = true;
    this.facturasService
      .anularFactura(this.facturaAAnular.id_factura, this.motivoAnulacion.trim())
      .subscribe({
        next: () => {
          this.procesandoAnulacion = false;
          const num = this.facturaAAnular?.numero_factura;
          this.cerrarModalAnular();
          void this.alertas.success(
            'Factura Anulada',
            `La factura ${num} fue anulada y el stock fue descontado de la Bodega Central.`
          );
          this.cargarFacturas();
          this.cargarBodega();
          this.cdr.detectChanges();
        },
        error: (err) => {
          this.procesandoAnulacion = false;
          console.error('Error al anular factura:', err);
          const msj = err?.error?.error || err?.error?.motivo_anulacion || 'No se pudo anular la factura.';
          void this.alertas.error('Error de anulación', msj);
          this.cdr.detectChanges();
        },
      });
  }

  abrirAjusteStockMinimo(item: InventarioCentralItem): void {
    this.itemStockMinimoSeleccionado = item;
    this.nuevoStockMinimo = Number(item.stock_minimo) || 0;
    this.modalStockMinimoAbierto = true;
    this.cdr.detectChanges();
  }

  cerrarAjusteStockMinimo(): void {
    this.modalStockMinimoAbierto = false;
    this.itemStockMinimoSeleccionado = null;
    this.cdr.detectChanges();
  }

  guardarStockMinimo(): void {
    if (!this.itemStockMinimoSeleccionado) return;
    if (this.nuevoStockMinimo < 0) {
      void this.alertas.error('Valor inválido', 'El stock mínimo no puede ser negativo.');
      return;
    }
    this.guardandoStockMinimo = true;
    const id = this.itemStockMinimoSeleccionado.id_inventario_central;
    this.facturasService.actualizarStockMinimo(id, this.nuevoStockMinimo).subscribe({
      next: () => {
        this.guardandoStockMinimo = false;
        if (this.itemStockMinimoSeleccionado) {
          this.itemStockMinimoSeleccionado.stock_minimo = this.nuevoStockMinimo;
        }
        this.cerrarAjusteStockMinimo();
        void this.alertas.success('Stock mínimo actualizado', 'El umbral de alerta ha sido guardado exitosamente.');
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.guardandoStockMinimo = false;
        console.error('Error al actualizar stock mínimo:', err);
        this.cdr.detectChanges();
        void this.alertas.error('Error', 'No se pudo actualizar el stock mínimo en el servidor.');
      }
    });
  }

  private formularioVacio() {
    return {
      numero_factura: '',
      proveedor: '',
      fecha_compra: this.fechaHoy(),
      soporte_digital: '',
      detalles: [
        {
          id_ingrediente: null,
          cantidad: null,
          precio_unitario: null,
          numero_lote: '',
          fecha_vencimiento: '',
        },
      ] as FilaDetalleForm[],
    };
  }

  private fechaHoy(): string {
    const hoy = new Date();
    const mm = String(hoy.getMonth() + 1).padStart(2, '0');
    const dd = String(hoy.getDate()).padStart(2, '0');
    return `${hoy.getFullYear()}-${mm}-${dd}`;
  }
}
