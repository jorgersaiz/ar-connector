# Pruebas de desarrollo (e2e)

Pruebas funcionales y de interfaz contra una instancia **aislada** de la
aplicación (proyecto Docker `arqa`, modo `filesystem`, sin BBVA). No toca la
instancia real (puertos 4200/8080) ni su base de datos.

| Qué | Dónde |
|---|---|
| Panel de pruebas | http://localhost:4300 (`admin@arktic.local` / `admin1234`; consultor `ana.pruebas@arktic.local` / `ana12345`) |
| API de pruebas | http://localhost:8180 |
| Catálogos, envíos (`outbox/`) y feedback simulado (`feedback/`) | `samples/e2e-catalogues/` |
| Resultados | `e2e/resultados/` |

## Uso

Requiere Docker Desktop arrancado y Node 22. La primera vez: `npm install` en
esta carpeta (instala `playwright-core`; usa el Edge del sistema).

```powershell
.\e2e\arrancar.ps1 -Borrar     # base de datos de pruebas desde cero
.\e2e\arrancar.ps1             # construir y arrancar
cd e2e
node pruebas-api.mjs           # ~100 casos por API; deja preparado el feedback de mañana
node pruebas-ui.mjs            # ~30 casos de interfaz con capturas en resultados/ui/
node nocturnas.mjs             # al día siguiente: lo que han hecho solos los procesos
node devsync.mjs               # instancia real (DEV), solo lectura; --sync fuerza los catálogos
node plantillas.mjs            # borrado de plantillas sin tocar lo enviado (fechas de 2027)
```

`pruebas-api.mjs` usa fechas fijas de diciembre de 2026 (`TODAY`,
`TOMORROW` al principio del fichero): para repetirlo otro día hay que
cambiarlas por fechas de la quincena abierta.

`probe.py` hace lecturas (GET) directas a la API de BBVA con la credencial
del `.env`, desde un contenedor de Python (ver el informe para el comando).
