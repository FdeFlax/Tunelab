import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { leerIdentidadApi, pedirApi } from '../servicios/api/clienteApi.js';
import { leerCampo } from './mapasFlujo.js';

const finalizado = estado => ['completado', 'error', 'cancelado'].includes(estado);
const errorDefinitivo = error => [401, 404].includes(error?.respuesta?.status);

export function useFlujo(objeto, consigna = null) {
  const usuario = leerIdentidadApi()?.identificador;
  const montado = useRef(false);
  const ocupado = useRef(false);
  const cancelando = useRef(false);
  const [trabajo, setTrabajo] = useState(null);
  const [campo, setCampo] = useState(null);
  const [aviso, setAviso] = useState('');
  const [cancelacionPedida, setCancelacionPedida] = useState(false);
  const consignaValida = consigna === null || (typeof consigna === 'number' && Number.isFinite(consigna) && consigna >= 0 && consigna <= 100);
  const capacidad = useQuery({
    queryKey: ['capacidad-flujo', usuario, consigna],
    queryFn: ({ signal }) => pedirApi(`/flujo3d/capacidad${consigna === null ? '' : `?consigna=${consigna}`}`, { signal }),
    enabled: consignaValida,
    staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false,
  });
  const cancelacion = useMutation({
    mutationFn: id => pedirApi(`/flujo3d/calculos/${id}`, { method: 'DELETE' }),
    onError: () => {
      if (!montado.current) return;
      cancelando.current = false;
      setCancelacionPedida(false);
      setAviso('No se ha podido confirmar la cancelación. Puedes volver a intentarlo.');
    },
  });
  const inicio = useMutation({
    mutationFn: datos => pedirApi(`/flujo3d/calculos?modelo=${encodeURIComponent(datos.modelo)}&consigna=${datos.parametros.consignaPct}`, {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' },
      body: datos.objeto.posiciones, tiempoLimiteMs: 25000,
    }),
    onSuccess: (respuesta, datos) => {
      if (!montado.current) return;
      setTrabajo({ ...datos, id: respuesta.id });
      // Si se pulsó Cancelar durante el envío, ahora ya tenemos el identificador.
      if (cancelando.current) cancelacion.mutate(respuesta.id);
    },
    onError: error => {
      ocupado.current = false;
      if (montado.current) setAviso(error.detalle || 'No se pudo confirmar el inicio. Comprueba el servidor antes de volver a intentarlo.');
    },
  });
  const consulta = useQuery({
    queryKey: ['calculo-flujo', usuario, trabajo?.id],
    queryFn: ({ signal }) => pedirApi(`/flujo3d/calculos/${trabajo.id}`, { signal }),
    enabled: Boolean(trabajo), gcTime: 0,
    refetchInterval: q => errorDefinitivo(q.state.error) || finalizado(q.state.data?.estado) ? false : q.state.error ? 2500 : 800,
    refetchIntervalInBackground: true, refetchOnWindowFocus: false,
  });
  const activo = inicio.isPending || Boolean(trabajo);
  const puedeCalcular = !activo
    && consignaValida
    && !capacidad.isFetching
    && Boolean(capacidad.data?.configurado)
    && capacidad.data.parametros.aire.velocidadMs > 0;

  useEffect(() => { montado.current = true; return () => { montado.current = false; }; }, []);
  useEffect(() => { setCampo(null); setAviso(''); }, [objeto, consigna]);

  useEffect(() => {
    if (!trabajo) return;
    if (errorDefinitivo(consulta.error)) {
      setAviso(consulta.error.detalle || 'El cálculo ya no está disponible.');
      ocupado.current = false;
      setTrabajo(null);
      return;
    }
    const resultado = consulta.data;
    if (!resultado || !finalizado(resultado.estado)) return;
    if (resultado.estado === 'completado' && trabajo.objeto === objeto && trabajo.consigna === consigna && !cancelacionPedida) {
      try {
        if (resultado.resultado.modelo !== trabajo.modelo) throw new Error('Configuración diferente.');
        setCampo(leerCampo(resultado.resultado.volumen, trabajo.parametros));
        setAviso('');
      } catch { setAviso('No se ha podido representar el resultado recibido. Vuelve a calcular para recuperarlo.'); }
    } else setAviso(trabajo.objeto !== objeto || trabajo.consigna !== consigna ? '' : resultado.mensaje || 'Cálculo cancelado.');
    ocupado.current = false;
    setTrabajo(null);
  }, [consulta.data, consulta.error, trabajo, objeto, consigna, cancelacionPedida]);

  function calcular() {
    if (!objeto || ocupado.current || !puedeCalcular) return;
    ocupado.current = true; cancelando.current = false;
    setCampo(null); setAviso(''); setCancelacionPedida(false);
    inicio.mutate({ objeto, consigna, modelo: capacidad.data.modelo, parametros: capacidad.data.parametros });
  }
  function cancelar() {
    if (!ocupado.current || cancelando.current) return;
    cancelando.current = true;
    setCancelacionPedida(true);
    setAviso('Deteniendo el cálculo…');
    if (trabajo) {
      cancelacion.mutate(trabajo.id);
    }
  }
  return { capacidad, campo, calcular, cancelar, consignaValida, activo, puedeCalcular, cancelacionPedida,
    aviso: consulta.isError && !errorDefinitivo(consulta.error) ? 'Se ha perdido la conexión. Intentando recuperar el cálculo…' : aviso };
}
