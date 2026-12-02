param(
    [switch]$NoAbrirNavegador,
    [switch]$Diagnostico
)

$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $raiz 'backend'
$python = Join-Path $backend '.venv\Scripts\python.exe'
$vite = Join-Path $raiz 'node_modules\vite\bin\vite.js'
$logs = Join-Path $raiz 'logs'
$urlWeb = 'http://127.0.0.1:5173/'
$urlApi = 'http://127.0.0.1:8010/api/listo'
function Escribir-Estado([string]$estado, [string]$mensaje) {
    Write-Host "[$estado] $mensaje"
    Add-Content -LiteralPath $script:registro -Value "[$estado] $mensaje"
}

function Test-Puerto([string]$servidor, [int]$puerto) {
    $cliente = [System.Net.Sockets.TcpClient]::new()
    try { return $cliente.ConnectAsync($servidor, $puerto).Wait(750) -and $cliente.Connected }
    catch { return $false }
    finally { $cliente.Dispose() }
}

function Leer-JsonHttp([string]$url) {
    try {
        $respuesta = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 5
        return $respuesta.Content | ConvertFrom-Json
    } catch {
        # PowerShell 5.1 lanza una excepcion tambien para los 503 con diagnostico.
        $respuesta = $_.Exception.Response
        if ($respuesta -and $respuesta.StatusCode -eq 503) {
            $lector = [System.IO.StreamReader]::new($respuesta.GetResponseStream())
            try { return $lector.ReadToEnd() | ConvertFrom-Json } catch { return $null }
            finally { $lector.Dispose() }
        }
        return $null
    }
}

function Test-Identidad($respuesta, [string]$instalacion) {
    return $respuesta -and $respuesta.protocolo -eq 'tunelab-local-v1' -and $respuesta.instalacion -eq $instalacion
}

function Test-AccesoLocal([string]$url) {
    try {
        $respuesta = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 5 -Headers @{ 'X-Usuario-Uacloud' = 'alu_demo' }
        $usuarios = @($respuesta.Content | ConvertFrom-Json)
        return $respuesta.StatusCode -eq 200 -and $usuarios.Count -eq 1 -and $usuarios[0].identificador_uacloud -eq 'alu_demo'
    } catch { return $false }
}

function Obtener-ProblemaApi($respuesta, [string]$instalacion) {
    if (-not (Test-Identidad $respuesta $instalacion)) { return 'La API de esta carpeta no responde con la comprobacion actual. Si 8010 ya esta ocupado, comprueba si sigue abierta una version anterior y reiniciala al terminar los ensayos.' }
    if ($respuesta.base_datos.estado -ne 'ok') {
        if ($respuesta.base_datos.detalle) { return $respuesta.base_datos.detalle }
        return 'El servidor no confirma la disponibilidad de la base de datos.'
    }
    if ($respuesta.base_datos.esquema -ne 'actualizado') { return 'Hay migraciones pendientes. Cierra la API al terminar los ensayos y vuelve a lanzar Tunelab para aplicarlas.' }
    if ($respuesta.controlador -ne 'listo' -or $respuesta.estado -ne 'listo') { return 'El proceso de captura no esta disponible. Consulta backend-error.log y reinicia la API al terminar los ensayos.' }
    return $null
}

function Ejecutar-Json([string]$ejecutable, [string[]]$argumentos, [string]$directorio) {
    $preferencia = $ErrorActionPreference
    Push-Location $directorio
    try {
        # Los fallos nativos se manejan con su JSON/codigo de salida, no se muestran URLs privadas.
        $ErrorActionPreference = 'Continue'
        $salida = & $ejecutable @argumentos 2> (Join-Path $logs 'diagnostico-error.log')
        $codigo = $LASTEXITCODE
        $ErrorActionPreference = $preferencia
        try { $resultado = ($salida -join "`n") | ConvertFrom-Json }
        catch { throw 'No se pudo leer la configuracion. Comprueba las dependencias instaladas; consulta diagnostico-error.log.' }
        if (-not $resultado -or ($codigo -ne 0 -and $resultado.estado -ne 'error')) { throw 'No se pudo ejecutar la comprobacion. Consulta diagnostico-error.log.' }
        return $resultado
    } finally {
        $ErrorActionPreference = $preferencia
        Pop-Location
    }
}

function Esperar-Servidor([string]$url, $proceso, [string]$registroError) {
    $limite = (Get-Date).AddSeconds(40)
    do {
        if ($proceso.HasExited) { throw "El proceso se ha cerrado antes de arrancar. Consulta $registroError." }
        $respuesta = Leer-JsonHttp $url
        if ($respuesta) { return $respuesta }
        Start-Sleep -Milliseconds 500
    } while ((Get-Date) -lt $limite)
    throw "El servidor no responde a tiempo. Consulta $registroError. No vuelvas a abrir otras copias sin revisar el error."
}

$mutex = [System.Threading.Mutex]::new($false, 'Local\Tunelab-arranque-local')
$bloqueado = $false
$codigoSalida = 0
try {
    try { $bloqueado = $mutex.WaitOne(0) }
    catch [System.Threading.AbandonedMutexException] { $bloqueado = $true }
    if (-not $bloqueado) { throw 'Ya hay un arranque o diagnostico de Tunelab en curso. Espera a que termine.' }
    New-Item -ItemType Directory -Path $logs -Force | Out-Null
    $script:registro = Join-Path $logs 'arranque.log'
    Set-Content -LiteralPath $script:registro -Value "Tunelab - $(Get-Date -Format s)" -Encoding UTF8
    Write-Host "`nTunelab - $(if ($Diagnostico) {'diagnostico (sin iniciar servicios)'} else {'arranque local'})`n"

    if (-not (Test-Path $python)) { throw 'Falta backend/.venv. Consulta la instalacion inicial en docs/ARRANQUE_LOCAL.md.' }
    if (-not (Test-Path $vite)) { throw 'Faltan dependencias de la web. Ejecuta npm ci en la carpeta del proyecto.' }
    $node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
    if (-not $node) { throw 'No se encuentra Node.js en PATH. Instala una version compatible con Vite y vuelve a abrir el lanzador.' }
    $config = Ejecutar-Json $python @('-m', 'app.diagnostico', '--configuracion') $backend
    if ($config.estado -ne 'ok') { throw $config.detalle }
    if ($config.motor -ne 'mysql') { throw 'Este lanzador necesita MySQL configurado en DATABASE_URL (backend/.env).' }
    $webConfig = Ejecutar-Json $node @((Join-Path $raiz 'scripts\comprobar-frontend.mjs')) $raiz
    if ($webConfig.estado -ne 'ok') { throw $webConfig.detalle }
    Escribir-Estado 'OK' 'Dependencias y configuracion leidas.'

    $bd = Ejecutar-Json $python @('-m', 'app.diagnostico') $backend
    if ($bd.estado -ne 'ok') {
        Escribir-Estado 'ERROR' $bd.detalle
        if (-not $Diagnostico) { throw 'La base de datos no esta lista. Inicia MySQL por separado y revisa backend/.env antes de volver a abrir Tunelab.' }
    } else { Escribir-Estado 'OK' "MySQL admite consultas. Esquema: $($bd.esquema)." }

    $api = Leer-JsonHttp $urlApi
    if (-not $Diagnostico -and -not (Test-Puerto '127.0.0.1' 8010)) {
        Escribir-Estado '...' 'Aplicando migraciones pendientes...'
        $migracion = Start-Process -FilePath $python -ArgumentList '-m', 'alembic', 'upgrade', 'head' `
            -WorkingDirectory $backend -WindowStyle Hidden -Wait -PassThru `
            -RedirectStandardOutput (Join-Path $logs 'migraciones.log') -RedirectStandardError (Join-Path $logs 'migraciones-error.log')
        if ($migracion.ExitCode -ne 0) { throw 'No se pudo actualizar la base de datos. Consulta migraciones-error.log en la carpeta de registros.' }
        Escribir-Estado '...' 'Iniciando el servidor...'
        $procesoApi = Start-Process -FilePath $python -ArgumentList '-m', 'uvicorn', 'app.main:app', `
            '--host', '127.0.0.1', '--port', '8010', '--no-proxy-headers' `
            -WorkingDirectory $backend -WindowStyle Hidden -PassThru `
            -RedirectStandardOutput (Join-Path $logs 'backend.log') -RedirectStandardError (Join-Path $logs 'backend-error.log')
        $api = Esperar-Servidor $urlApi $procesoApi 'backend-error.log'
    }
    $problemaApi = Obtener-ProblemaApi $api $config.instalacion
    if ($problemaApi) {
        Escribir-Estado 'ERROR' $problemaApi
        if (-not $Diagnostico) { throw 'El servidor no esta listo. No se abrira el navegador.' }
    } else { Escribir-Estado 'OK' 'Servidor, base de datos y captura listos.' }

    $web = Leer-JsonHttp ($urlWeb + '__tunelab_local')
    if (-not $Diagnostico -and -not (Test-Puerto '127.0.0.1' 5173)) {
        Escribir-Estado '...' 'Iniciando la web...'
        $procesoWeb = Start-Process -FilePath $node -ArgumentList "`"$vite`"", '--host', '127.0.0.1', `
            '--port', '5173', '--strictPort' -WorkingDirectory $raiz -WindowStyle Hidden -PassThru `
            -RedirectStandardOutput (Join-Path $logs 'frontend.log') -RedirectStandardError (Join-Path $logs 'frontend-error.log')
        $web = Esperar-Servidor ($urlWeb + '__tunelab_local') $procesoWeb 'frontend-error.log'
    }
    $webLista = Test-Identidad $web $config.instalacion
    if (-not $webLista) {
        Escribir-Estado 'ERROR' 'La web de esta carpeta no esta disponible en 5173. Si el puerto esta ocupado, cierra esa instancia antigua o ajena; no se cambiara al 5174.'
        if (-not $Diagnostico) { throw 'No se pudo verificar la web. No se abrira el navegador.' }
    } else { Escribir-Estado 'OK' 'Web correcta disponible en el puerto 5173.' }
    $accesoListo = $config.acceso_local -and $config.origen_local
    if (Test-Identidad $api $config.instalacion) { $accesoListo = $accesoListo -and $api.acceso_local -and $api.origen_local }
    if (-not $accesoListo) { Escribir-Estado 'ERROR' 'El acceso demo local esta bloqueado. Revisa ENTORNO=desarrollo, AUTENTICACION_MODO=demo y CORS_ORIGINS en backend/.env; reinicia la API tras modificarlos. No uses la demo en un servidor publico.' }
    if ($bd.estado -ne 'ok' -or $problemaApi -or -not $webLista -or -not $accesoListo) { throw 'Hay comprobaciones pendientes. Corrige los mensajes anteriores y vuelve a ejecutar el lanzador.' }
    # El acceso demo puede crear su usuario en la primera visita: no hacerlo en diagnostico.
    if (-not $Diagnostico -and -not (Test-AccesoLocal ($urlApi -replace '/listo$', '/usuarios'))) {
        throw 'La API responde, pero el acceso de prueba no funciona. Consulta backend-error.log. No se abrira el navegador.'
    }
    Escribir-Estado 'OK' "Tunelab listo: $urlWeb"
    if (-not $Diagnostico -and -not $NoAbrirNavegador) { Start-Process $urlWeb }
} catch {
    $codigoSalida = 1
    Write-Host "`nNo se ha completado: $($_.Exception.Message)" -ForegroundColor Red
    if ($bloqueado -and $script:registro) { Add-Content -LiteralPath $script:registro -Value $_.Exception.Message }
} finally {
    if ($bloqueado) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
Write-Host "`nRegistros: $logs"
exit $codigoSalida
