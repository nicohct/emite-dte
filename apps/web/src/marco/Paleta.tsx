import * as Dialogo from '@radix-ui/react-dialog';
import { Command } from 'cmdk';
import { ArrowRight, FileText, Package, Plus, Search, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../api';
import { TIPO_CORTO, pesos, rut } from '../formato';
import type { DteListado, Empresa, Pagina, Producto } from '../tipos';
import { accionesVisibles, destinos } from './acciones';
import type { Acceso } from './navegacion';

interface Resultado {
  clave: string;
  grupo: 'Empresas' | 'Productos' | 'Documentos';
  texto: string;
  detalle: string;
  a: string;
}

const ICONO_GRUPO = { Empresas: Users, Productos: Package, Documentos: FileText };

/** Busca en la empresa elegida lo que el rol puede ver: empresas, productos y documentos por folio. */
async function buscar(q: string, emisorId: string, acceso: Acceso): Promise<Resultado[]> {
  const cola: Promise<Resultado[]>[] = [];
  const texto = encodeURIComponent(q);
  if (acceso.tiene('ventas:ver', 'compras:ver')) {
    cola.push(
      get<Pagina<Empresa>>(`/empresas?emisorId=${emisorId}&limit=5&q=${texto}`).then((p) =>
        p.data.map((e) => ({
          clave: `empresa:${e.id}`,
          grupo: 'Empresas' as const,
          texto: e.razonSocial,
          detalle: rut(e.rut),
          a: `/clientes/${e.id}`,
        })),
      ),
    );
  }
  if (acceso.tiene('inventario:ver', 'ventas:ver')) {
    cola.push(
      get<Pagina<Producto>>(`/productos?emisorId=${emisorId}&limit=5&q=${texto}`).then((p) =>
        p.data.map((x) => ({
          clave: `producto:${x.id}`,
          grupo: 'Productos' as const,
          texto: x.nombre,
          detalle: x.codigo,
          a: `/productos/${x.id}`,
        })),
      ),
    );
  }
  if (acceso.tiene('ventas:ver')) {
    const folio = /^\d{1,10}$/.test(q) ? `&folio=${q}` : `&q=${texto}`;
    cola.push(
      get<Pagina<DteListado>>(`/dtes?emisorId=${emisorId}&limit=5${folio}`).then((p) =>
        p.data.map((d) => ({
          clave: `dte:${d.id}`,
          grupo: 'Documentos' as const,
          texto: `${TIPO_CORTO[d.tipoDte] ?? d.tipoDte} ${d.folio ?? 'borrador'} · ${d.receptorSnapshot.razonSocial}`,
          detalle: pesos(d.montoTotal),
          a: `/documentos/${d.id}`,
        })),
      ),
    );
  }
  const partes = await Promise.allSettled(cola);
  return partes.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
}

const ITEM =
  'flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm data-[selected=true]:bg-muted [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground';
const GRUPO =
  '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground';

/**
 * Paleta de comandos: Ctrl+K o ⌘K abre una búsqueda para crear,
 * ir a cualquier pantalla o abrir una empresa, un producto o un documento de la empresa elegida.
 */
export function Paleta({
  abierta,
  alCambiar,
  acceso,
  emisorId,
}: {
  abierta: boolean;
  alCambiar: (abierta: boolean) => void;
  acceso: Acceso;
  emisorId: string | null;
}) {
  const navegar = useNavigate();
  const [q, setQ] = useState('');
  const [resultados, setResultados] = useState<Resultado[]>([]);
  const [buscando, setBuscando] = useState(false);

  useEffect(() => {
    if (!abierta) setQ('');
  }, [abierta]);

  useEffect(() => {
    const termino = q.trim();
    // Lo encontrado para el texto anterior ya no vale: Enter no debe abrir un resultado viejo.
    setResultados([]);
    if (!emisorId || termino.length < 2) return;
    let vigente = true;
    setBuscando(true);
    const t = setTimeout(() => {
      void buscar(termino, emisorId, acceso).then((r) => {
        if (!vigente) return;
        setResultados(r);
        setBuscando(false);
      });
    }, 250);
    return () => {
      vigente = false;
      clearTimeout(t);
    };
  }, [q, emisorId]);

  const ir = (a: string) => {
    alCambiar(false);
    navegar(a);
  };
  const grupos = (['Empresas', 'Productos', 'Documentos'] as const)
    .map((g) => ({ g, items: resultados.filter((r) => r.grupo === g) }))
    .filter((x) => x.items.length > 0);

  return (
    <Dialogo.Root open={abierta} onOpenChange={alCambiar}>
      <Dialogo.Portal>
        <Dialogo.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialogo.Content
          aria-describedby={undefined}
          className="ui fixed top-[12vh] left-1/2 z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-lg outline-none"
        >
          <Dialogo.Title className="sr-only">Buscar o ir a</Dialogo.Title>
          <Command
            loop
            filter={(valor, busqueda, claves) =>
              valor.startsWith('busqueda:') ||
              [valor, ...(claves ?? [])].join(' ').toLowerCase().includes(busqueda.toLowerCase())
                ? 1
                : 0
            }
          >
            <div className="flex items-center gap-2 border-b px-3">
              <Search className="size-4 text-muted-foreground" aria-hidden />
              <Command.Input
                value={q}
                onValueChange={setQ}
                placeholder="Buscar cliente, producto, folio o pantalla…"
                className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </div>
            <Command.List className="max-h-[60vh] overflow-y-auto p-1">
              <Command.Empty className="py-8 text-center text-sm text-muted-foreground">
                {buscando ? 'Buscando…' : 'Sin resultados'}
              </Command.Empty>
              {grupos.map(({ g, items }) => {
                const Icono = ICONO_GRUPO[g];
                return (
                  <Command.Group key={g} heading={g} className={GRUPO}>
                    {items.map((r) => (
                      <Command.Item
                        key={r.clave}
                        value={`busqueda:${r.clave}`}
                        onSelect={() => ir(r.a)}
                        className={ITEM}
                      >
                        <Icono aria-hidden />
                        <span className="truncate">{r.texto}</span>
                        <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                          {r.detalle}
                        </span>
                      </Command.Item>
                    ))}
                  </Command.Group>
                );
              })}
              <Command.Group heading="Crear" className={GRUPO}>
                {accionesVisibles(acceso).map((a) => (
                  <Command.Item
                    key={a.clave}
                    value={`nuevo:${a.clave}`}
                    keywords={['nuevo', 'nueva', 'crear', a.texto]}
                    onSelect={() => ir(a.a)}
                    className={ITEM}
                  >
                    <Plus aria-hidden />
                    Nuevo: {a.texto}
                  </Command.Item>
                ))}
              </Command.Group>
              <Command.Group heading="Ir a" className={GRUPO}>
                {destinos(acceso).map((d) => (
                  <Command.Item
                    key={d.a}
                    value={`ir:${d.a}`}
                    keywords={[d.texto, d.grupo]}
                    onSelect={() => ir(d.a)}
                    className={ITEM}
                  >
                    <ArrowRight aria-hidden />
                    {d.texto}
                    <span className="ml-auto text-xs text-muted-foreground">{d.grupo}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            </Command.List>
          </Command>
        </Dialogo.Content>
      </Dialogo.Portal>
    </Dialogo.Root>
  );
}
