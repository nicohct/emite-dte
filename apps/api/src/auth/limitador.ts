/**
 * Límite de intentos fallidos por clave (IP) en una ventana de tiempo, en memoria del proceso.
 * Complementa el bloqueo por usuario guardado en la base: frena a quien prueba muchos correos.
 */
export class LimitadorIntentos {
  private readonly fallos = new Map<string, number[]>();

  constructor(
    private readonly maximo: number,
    private readonly ventanaMs: number,
    private readonly ahora: () => number = Date.now,
  ) {}

  /** Segundos que faltan para poder intentar de nuevo, o 0 si puede intentar ya. */
  esperaSegundos(clave: string): number {
    const vigentes = this.vigentes(clave);
    if (vigentes.length < this.maximo) return 0;
    return Math.ceil((vigentes[0]! + this.ventanaMs - this.ahora()) / 1000);
  }

  registrarFallo(clave: string): void {
    this.fallos.set(clave, [...this.vigentes(clave), this.ahora()]);
    if (this.fallos.size > 10_000) this.podar();
  }

  limpiar(clave: string): void {
    this.fallos.delete(clave);
  }

  private vigentes(clave: string): number[] {
    const limite = this.ahora() - this.ventanaMs;
    return (this.fallos.get(clave) ?? []).filter((t) => t > limite);
  }

  private podar(): void {
    for (const clave of this.fallos.keys()) {
      if (this.vigentes(clave).length === 0) this.fallos.delete(clave);
    }
  }
}
