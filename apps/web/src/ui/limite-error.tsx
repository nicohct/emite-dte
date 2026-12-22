import { Component, type ErrorInfo, type ReactNode } from 'react';

/**
 * Atrapa un error de una pantalla para que no deje la aplicación en blanco: muestra qué pasó y
 * deja volver a intentar o ir al Inicio. El marco y el menú siguen funcionando. `clave` (la ruta)
 * lo reinicia al navegar a otra pantalla.
 */
export class LimiteError extends Component<
  { children: ReactNode; clave?: string },
  { error: Error | null; clave?: string }
> {
  state: { error: Error | null; clave?: string } = { error: null, clave: this.props.clave };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  static getDerivedStateFromProps(
    props: { clave?: string },
    state: { error: Error | null; clave?: string },
  ) {
    return props.clave !== state.clave ? { error: null, clave: props.clave } : null;
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Error en la pantalla', error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="pila" role="alert">
        <div className="aviso error">
          <strong>Esta pantalla tuvo un error y no se pudo mostrar.</strong>
          <p>
            Lo demás de la aplicación sigue funcionando. Si se repite, avise al administrador con
            este detalle: <code>{error.message}</code>
          </p>
        </div>
        <div className="acciones">
          <button onClick={() => this.setState({ error: null })}>Volver a intentar</button>
          <a className="boton" href="/">
            Ir al Inicio
          </a>
        </div>
      </div>
    );
  }
}
