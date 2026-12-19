import { describe, expect, it } from 'vitest';
import {
  claveTemporal,
  hashClave,
  hashToken,
  igualesSinFugaDeTiempo,
  leerCookie,
  nuevaApiKey,
  problemaDeClave,
  verificarClave,
} from './claves';
import { LimitadorIntentos } from './limitador';

describe('contraseñas', () => {
  it('verifica la contraseña correcta y rechaza otras', async () => {
    const hash = await hashClave('una clave de prueba larga');
    expect(hash).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(await verificarClave('una clave de prueba larga', hash)).toBe(true);
    expect(await verificarClave('una clave de prueba larg', hash)).toBe(false);
    expect(await verificarClave('x', 'formato-desconocido')).toBe(false);
  });

  it('usa una sal distinta cada vez', async () => {
    expect(await hashClave('misma clave 123')).not.toBe(await hashClave('misma clave 123'));
  });

  it('normaliza Unicode: la misma clave con tilde compuesta o precompuesta', async () => {
    const hash = await hashClave('canción secreta 2026');
    expect(await verificarClave('canción secreta 2026', hash)).toBe(true);
  });

  it('exige contraseñas razonables y genera temporales legibles', () => {
    expect(problemaDeClave('corta')).toMatch(/12/);
    expect(problemaDeClave('aaaaaaaaaaaaaa')).toBeTruthy();
    expect(problemaDeClave('una frase bastante larga')).toBeNull();
    const temporal = claveTemporal();
    expect(temporal).toMatch(/^[A-Za-z2-9]{6}-[A-Za-z2-9]{6}-[A-Za-z2-9]{6}$/);
    expect(temporal).not.toMatch(/[01lO]/);
  });
});

describe('API keys y tokens', () => {
  it('genera claves con prefijo, únicas, y guarda sólo su hash', () => {
    const a = nuevaApiKey();
    const b = nuevaApiKey();
    expect(a.clave).toMatch(/^edte_[A-Za-z0-9_-]{43}$/);
    expect(a.prefijo).toBe(a.clave.slice(0, 12));
    expect(a.hash).toBe(hashToken(a.clave));
    expect(a.hash).not.toContain(a.clave);
    expect(a.clave).not.toBe(b.clave);
  });

  it('compara secretos sin lanzar con largos distintos', () => {
    expect(igualesSinFugaDeTiempo('abc', 'abc')).toBe(true);
    expect(igualesSinFugaDeTiempo('abc', 'abd')).toBe(false);
    expect(igualesSinFugaDeTiempo('abc', 'ab')).toBe(false);
  });

  it('lee cookies del header', () => {
    expect(leerCookie('a=1; emite_sesion=xyz%3D; b=2', 'emite_sesion')).toBe('xyz=');
    expect(leerCookie('a=1', 'emite_sesion')).toBeUndefined();
    expect(leerCookie(undefined, 'emite_sesion')).toBeUndefined();
  });
});

describe('LimitadorIntentos', () => {
  it('bloquea tras el máximo de fallos en la ventana y libera al pasar el tiempo', () => {
    let t = 0;
    const l = new LimitadorIntentos(3, 60_000, () => t);
    for (let i = 0; i < 3; i += 1) l.registrarFallo('ip');
    expect(l.esperaSegundos('ip')).toBe(60);
    expect(l.esperaSegundos('otra')).toBe(0);
    t = 60_001;
    expect(l.esperaSegundos('ip')).toBe(0);
    l.registrarFallo('ip');
    l.limpiar('ip');
    expect(l.esperaSegundos('ip')).toBe(0);
  });
});
