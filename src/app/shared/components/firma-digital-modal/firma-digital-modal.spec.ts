import { SimpleChange } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { FirmaDigitalModalComponent } from './firma-digital-modal';
import { FirmaDigitalRegistro } from '../../../services/planillas-operativas.service';

describe('FirmaDigitalModalComponent', () => {
  let fixture: ComponentFixture<FirmaDigitalModalComponent>;
  let component: FirmaDigitalModalComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FirmaDigitalModalComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(FirmaDigitalModalComponent);
    component = fixture.componentInstance;
  });

  function abrirModal() {
    component.tipoFirmante = 'supervisor';
    component.nombreInicial = '_________________';
    component.cedulaInicial = '_________________';
    component.telefonoInicial = '';
    component.contextoDocumento = 'IE San José · Sede Central · MINUTA_1';
    component.abierto = true;
    component.ngOnChanges({
      abierto: new SimpleChange(false, true, true),
    });
    fixture.detectChanges();
  }

  it('limpia placeholders al abrir y valida nombre, cédula y trazo', () => {
    abrirModal();

    expect(component.nombre).toBe('');
    expect(component.cedula).toBe('');

    component.confirmarFirma();
    expect(component.errorFormulario).toContain('nombre completo');

    component.nombre = 'María Pérez';
    component.confirmarFirma();
    expect(component.errorFormulario).toContain('cédula');

    component.cedula = '1061789432';
    component.confirmarFirma();
    expect(component.errorFormulario).toContain('Traza la firma');
  });

  it('permite deshacer y limpiar trazos antes de emitir la firma digital', () => {
    abrirModal();
    component.nombre = 'Carlos Ramírez';
    component.cedula = '1061999111';
    component.telefono = '3105551234';

    const emitirSpy = vi.fn<(reg: FirmaDigitalRegistro) => void>();
    component.firmar.subscribe(emitirSpy);

    component.trazos = [
      [{ x: 10, y: 20 }, { x: 40, y: 35 }],
      [{ x: 50, y: 20 }, { x: 80, y: 40 }],
    ];
    expect(component.tieneTrazo).toBe(true);

    component.deshacerUltimoTrazo();
    expect(component.trazos).toHaveLength(1);

    component.limpiarCanvas();
    expect(component.tieneTrazo).toBe(false);

    component.trazos = [[{ x: 12, y: 18 }, { x: 95, y: 45 }]];
    component.confirmarFirma();

    expect(component.errorFormulario).toBe('');
    expect(emitirSpy).toHaveBeenCalledTimes(1);
    const registro = emitirSpy.mock.calls[0][0];
    expect(registro.firmanteNombre).toBe('Carlos Ramírez');
    expect(registro.firmanteCedula).toBe('1061999111');
    expect(registro.firmanteTelefono).toBe('3105551234');
    expect(registro.codigoVerificacion).toMatch(/^PAE-SUP-[A-Z0-9]+$/);
    expect(registro.fechaHora).toBeTruthy();
  });
});
