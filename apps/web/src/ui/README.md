# Componentes base

Componentes de la interfaz nueva, a partir de [shadcn/ui](https://ui.shadcn.com) (MIT) sobre
Radix, con los tokens de `src/estilos/tema.css`. El código vive en el repositorio: se adapta aquí,
no se actualiza desde un paquete.

- Nombres en español para lo propio (`Boton`, `Tarjeta`, `Insignia`), props en el estilo de React.
- Las pantallas antiguas siguen con `componentes.tsx` y `estilos.css` hasta que se migren
 . Una pantalla nueva usa sólo estos.
- Clases con `cn()` (clsx + tailwind-merge): la última gana, así `className` siempre puede
  ajustar un componente.
- Listados con `TablaDatos` (`tabla-datos.tsx`): la página trae los datos y pagina; la tabla pone
  orden por columna (`siguienteOrden`), columnas a elección (se recuerdan como
  `columnas.<clave>`), selección con acciones en lote, menú por fila y tarjetas en el teléfono.
