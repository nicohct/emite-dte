import ExcelJS from 'exceljs';

export interface HojaExcel {
  /** Hasta 31 caracteres, sin `[]:*?/\`. */
  nombre: string;
  cabecera: string[];
  filas: Array<Array<string | number | null>>;
}

/** Libro con una hoja por sección: cabecera en negrita, columnas con ancho según el contenido. */
export async function generarExcel(hojas: HojaExcel[]): Promise<Buffer> {
  const libro = new ExcelJS.Workbook();
  libro.creator = 'Emite DTE';
  for (const h of hojas) {
    const hoja = libro.addWorksheet(h.nombre.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31));
    hoja.addRow(h.cabecera).font = { bold: true };
    for (const f of h.filas) hoja.addRow(f);
    hoja.columns.forEach((col, i) => {
      const ancho = Math.max(
        h.cabecera[i]?.length ?? 0,
        ...h.filas.slice(0, 500).map((f) => String(f[i] ?? '').length),
      );
      col.width = Math.min(60, Math.max(8, ancho + 2));
    });
    hoja.views = [{ state: 'frozen', ySplit: 1 }];
  }
  const datos = await libro.xlsx.writeBuffer();
  return Buffer.from(datos as ArrayBuffer);
}
