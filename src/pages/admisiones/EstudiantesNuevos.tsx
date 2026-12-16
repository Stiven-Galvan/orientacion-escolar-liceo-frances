import { ClasificarAdmision } from "./clasificacion";
import { escalaAdmision, type Clasificacion } from "./escalaAdmision";
import "./clasificacion.css";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cargarEntrevistas, convertirEntrevista, guardarEntrevista, guardarEntrevistaHermanos, operarEntrevista, obtenerSoporte, eliminarEntrevista, rechazarEntrevista } from "../../lib/entrevistas";
import type { EntrevistaGuardada as Entrevista, SoporteGuardado } from "../../lib/entrevistas";
import type { Perfil, Rol } from "../../types/perfil";
import { mensajeError, nombreGrado } from "../estudiantes/modelos";
import type { FormEvent } from "react";
import "./EstudiantesNuevos.css";
import DocumentosPdf from "../../components/DocumentosPdf";
import { BUCKET_SOPORTES } from "../../lib/archivosPdf";
import CompromisoPrivado from "../estudiantes/CompromisoPrivado";
import BotonesDocumento from "./components/BotonesDocumento";
import EntrevistasEquipo from "./components/EntrevistasEquipo";
import DatosAspirante from "./components/DatosAspirante";
import FirmasEntrevista from "./components/FirmasEntrevista";
import type { Firmas } from "./components/FirmasEntrevista";
import VistaPreviaEntrevista from "./components/VistaPreviaEntrevista";
import { descargarEntrevista } from "./utils/descargarEntrevista";
const GRADOS = [
  "Pre-Kinder",
  "Kinder",
  "Transición",
  "1.º",
  "2.º",
  "3.º",
  "4.º",
  "5.º",
  "6.º",
  "7.º",
  "8.º",
  "9.º",
  "10.º",
  "11.º",
];
const CONDICIONES = [
  // TRASTORNOS DEL NEURODESARROLLO
  "Trastorno del espectro autista (TEA)",
  "Trastorno por déficit de atención e hiperactividad (TDAH)",
  "Discapacidad intelectual",
  "Trastornos de la comunicación y del lenguaje",
  "Trastorno del desarrollo de la coordinación",
  // TRASTORNOS DEL APRENDIZAJE
  "Dislexia",
  "Discalculia",
  "Trastorno específico del aprendizaje con dificultades mixtas",
  // DIFICULTADES EMOCIONALES
  "Depresión",
  "Ansiedad",
  // OTRAS DISCAPACIDADES
  "Discapacidad auditiva",
  "Discapacidad visual",
  "Discapacidad física",
  // OTRAS CONDICIONES
  "Otra condición",
];
const FUENTES = [
  "Reportado por acudiente",
  "Documento profesional presentado",
  "Fuentes mixtas; detalladas en observaciones",
];
const SECCIONES = [
  ["historiaEscolar", "Historia escolar del estudiante"],
  ["contextoFamiliar", "Contexto familiar"],
  ["apoyos", "Necesidades educativas y apoyos requeridos"],
  ["documentos", "Matriz de documentos presentados"],
  ["observacionesFormato", "Observaciones del psicólogo/a"],
  ["compromisos", "Compromisos"],
  ["recomendaciones", "Recomendaciones"],
] as const;
type Vista = "lista" | "entrevista" | "firmas" | "adicionales" | "dashboard";
type DatosEntrevista = Record<string, string>;
type CampoTexto = {
  clave: string;
  etiqueta: string;
  tipo: "text" | "tel" | "email";
  obligatorio?: boolean;
  completo?: boolean;
};
const CAMPOS_CONTACTO: CampoTexto[] = [
  {
    clave: "celular",
    etiqueta: "Celular de contacto",
    tipo: "tel",
  },
  {
    clave: "correo",
    etiqueta: "Correo de contacto",
    tipo: "email",
  },
  {
    clave: "acudientes",
    etiqueta: "Nombre de los acudientes",
    tipo: "text",
    obligatorio: true,
    completo: true,
  },
  {
    clave: "eps",
    etiqueta: "EPS",
    tipo: "text",
  },
  {
    clave: "ips",
    etiqueta: "IPS",
    tipo: "text",
  },
];
function fechaColombia() {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Bogota",
  }).format(new Date());
}
function codigoGrado(grado?: string) {
  const texto = grado?.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "") ?? "";
  return ["pre-kinder", "kinder", "transicion"].includes(texto) ? texto : texto.replace(/[^0-9]/g, "");
}

function datosIniciales(orientador: string): DatosEntrevista {
  const fecha = fechaColombia();
  return {
    nombre: "",
    nacimiento: "",
    tipoDocumento: "TI",
    documento: "",
    fecha,
    ingreso: String(Number(fecha.slice(0, 4)) + 1),
    grado: "",
    celular: "",
    correo: "",
    acudientes: "",
    eps: "",
    ips: "",
    orientador,
    tarjetaProfesional: "",
    grupo: "",
    esPrueba: "false",
    historiaEscolar: "",
    contextoFamiliar: "",
    apoyos: "",
    documentos: "",
    observacionesFormato: "",
    compromisos: "",
    recomendaciones: "",
  };
}
function datosParaDocumento(datos: DatosEntrevista): DatosEntrevista {
  return { ...datos, grado: `${datos.grado}${datos.grupo?.trim() ? ` · Grupo ${datos.grupo.trim()}` : ""}` };
}
function permiteArchivar(entrevista: Entrevista) {
  return (
    entrevista.estado === "Sin seguimiento" &&
    entrevista.condiciones.length === 0 &&
    !entrevista.notasPrivadas.trim() &&
    (!entrevista.soporteProfesional || entrevista.firmas?.adjunto === "tarjeta_profesional")
  );
}
type Props = { perfil: Perfil; rolVista: Rol; activa: boolean; onAbrirEstudiante: (id: string) => void; onAdmitido: (id: string, mensaje: string) => void; onPendientes: (valor: boolean) => void };
export default function EstudiantesNuevos({ perfil, rolVista, activa, onAbrirEstudiante, onAdmitido, onPendientes }: Props) {
  const vistaDelegada = perfil.rol === "desarrollador" && (rolVista === "orientador" || rolVista === "superadministrador")
    ? rolVista : undefined;
  const vistaOperacion = vistaDelegada ?? (perfil.rol === "desarrollador" ? "superadministrador" : undefined);
  const rolAdmision = vistaOperacion ?? perfil.rol;
  const mostrarClasificacion = rolAdmision === "orientador" || rolAdmision === "superadministrador";
  const puedeDecidir = rolAdmision === "superadministrador";
  const [clasificacion, setClasificacion] = useState<Clasificacion | "">("");
  const [edicionClasificacion, setEdicionClasificacion] = useState<string | null>(null);
  const [vista, setVista] = useState<Vista>("lista");
  const [datos, setDatos] = useState<DatosEntrevista>(() => datosIniciales(perfil.nombre));
  const [hermano, setHermano] = useState<{
    id: string; datos: DatosEntrevista; notas: string; condiciones: string[];
    fuente: string; clasificacion: Clasificacion | "";
  } | null>(null);
  const [notas, setNotas] = useState("");
  const [condiciones, setCondiciones] = useState<string[]>([]);
  const [fuente, setFuente] = useState(FUENTES[0]);
  const [revisionEquipo, setRevisionEquipo] = useState(0);
  const [gradoFiltro, setGradoFiltro] = useState("");
  const [entrevistas, setEntrevistas] = useState<Entrevista[]>([]);
  const [borradorId, setBorradorId] = useState<string>(() => crypto.randomUUID());
  const [cargando, setCargando] = useState(true);
  const [admisionPendiente, setAdmisionPendiente] = useState<Entrevista | null>(null);
  const [salonAdmision, setSalonAdmision] = useState("");
  const dialogoAdmision = useRef<HTMLDialogElement>(null);
  const [firmas, setFirmas] = useState<Firmas | null>(null);
  const [soporteProfesional, setSoporteProfesional] = useState<File | null>(
    null,
  );
  const [adjuntoAnterior, setAdjuntoAnterior] = useState(false);
  const [detalleId, setDetalleId] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [mostrarArchivo, setMostrarArchivo] = useState(false);
  const [mensaje, setMensaje] = useState("");
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const operacion = useRef(false);
  const formularioAbierto = vista === "entrevista" || vista === "firmas" || vista === "adicionales";
  useEffect(() => {
    const dialogo = dialogoAdmision.current;
    if (activa && admisionPendiente && dialogo && !dialogo.open) dialogo.showModal();
  }, [activa, admisionPendiente]);
  useEffect(() => {
    onPendientes(activa && (formularioAbierto || ocupado));
    return () => onPendientes(false);
  }, [activa, formularioAbierto, ocupado, onPendientes]);
  useEffect(() => {
    if (!formularioAbierto && !ocupado) return;
    const avisar = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [formularioAbierto, ocupado]);
  const actualizar = useCallback(async () => {
    setRevisionEquipo(valor => valor + 1);
    setCargando(true);
    try { setEntrevistas(await cargarEntrevistas(undefined, mostrarClasificacion, vistaOperacion, perfil.auth_user_id)); }
    catch (fallo) { setError(mensajeError(fallo)); }
    finally { setCargando(false); }
  }, [mostrarClasificacion, vistaOperacion, perfil.auth_user_id]);
  useEffect(() => {
    if (!activa) return;
    let vigente = true;
    // La carga inicial ya empieza en true. Los cambios de estado se realizan
    // al recibir la respuesta externa, sin llamar a actualizar al montar.
    async function cargarInicial() {
      try {
        const guardadas = await cargarEntrevistas(undefined, mostrarClasificacion, vistaOperacion, perfil.auth_user_id);
        if (vigente) setEntrevistas(guardadas);
      } catch (fallo) {
        if (vigente) setError(mensajeError(fallo));
      } finally {
        if (vigente) setCargando(false);
      }
    }
    void cargarInicial();
    return () => { vigente = false; };
  }, [activa, mostrarClasificacion, vistaOperacion, perfil.auth_user_id]);
  function reemplazar(item: Entrevista) { setEntrevistas(prev => [item, ...prev.filter(e => e.id !== item.id)]); }
  const entrevistaPrevia = entrevistas.find((item) => item.id === previewId) ?? null;
  const datosPrevia = useMemo(
    () => entrevistaPrevia ? datosParaDocumento(entrevistaPrevia.datos) : null,
    [entrevistaPrevia],
  );
  function cambiar(campo: string, valor: string) {
    setDatos((prev) => ({ ...prev, [campo]: valor }));
    setFirmas(null);
    setError("");
  }
  function cambiarHermano(campo: string, valor: string) {
    setHermano(prev => prev && { ...prev, datos: { ...prev.datos, [campo]: valor } });
    setFirmas(null);
    setError("");
  }
  function alternarHermano() {
    if (hermano && hermano.datos.nombre.trim() &&
      !window.confirm("¿Quitar los datos del segundo aspirante de esta entrevista?")) return;
    setHermano(hermano ? null : {
      id: crypto.randomUUID(), datos: { ...datosIniciales(perfil.nombre), ingreso: datos.ingreso },
      notas: "", condiciones: [], fuente: FUENTES[0], clasificacion: "",
    });
    setFirmas(null);
    setError("");
  }
  function datosDelHermano(): DatosEntrevista | null {
    if (!hermano) return null;
    const { acudientes, celular, correo, contextoFamiliar, tarjetaProfesional, orientador, esPrueba, fecha } = datos;
    return { ...hermano.datos, acudientes, celular, correo, contextoFamiliar, tarjetaProfesional, orientador, esPrueba, fecha };
  }
  function nuevaEntrevista() {
    setHermano(null);
    setClasificacion("");
    setBorradorId(crypto.randomUUID());
    setDatos(datosIniciales(perfil.nombre));
    setNotas("");
    setCondiciones([]);
    setFuente(FUENTES[0]);
    setFirmas(null);
    setSoporteProfesional(null);
    setAdjuntoAnterior(false);
    setDetalleId(null);
    setPreviewId(null);
    setMostrarArchivo(false);
    setMensaje("");
    setError("");
    setVista("entrevista");
  }
  function volverLista() {
    setVista("lista");
    setDetalleId(null);
    setPreviewId(null);
    setMensaje("");
    setError("");
  }
  function cancelarEntrevista() {
    const confirmar = window.confirm(
      "¿Salir sin registrar esta entrevista? Se descartarán sus datos, firmas y soporte.",
    );
    if (!confirmar) return;
    setFirmas(null);
    setSoporteProfesional(null);
    volverLista();
  }
  function terminarFormato(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      datos.nombre.trim().length < 2 ||
      !datos.documento.trim() ||
      !datos.acudientes.trim() ||
      !datos.orientador.trim()
    ) {
      setError(
        "Completa el nombre, el documento, los acudientes y el orientador. No pueden contener solo espacios.",
      );
      return;
    }
    if (datos.correo.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos.correo.trim())) {
      setError("Revisa el correo de contacto antes de pasar a firmas.");
      return;
    }
    if (hermano) {
      if (hermano.datos.nombre.trim().length < 2) {
        setError("Completa el nombre del segundo aspirante.");
        return;
      }
      if (datos.tipoDocumento === hermano.datos.tipoDocumento &&
        datos.documento.trim().toUpperCase() === hermano.datos.documento.trim().toUpperCase()) {
        setError("Usa un documento diferente para cada aspirante.");
        return;
      }
      setHermano({ ...hermano, datos: { ...hermano.datos, nombre: hermano.datos.nombre.trim(), documento: hermano.datos.documento.trim() } });
    }
    setDatos((prev) => ({
      ...prev,
      nombre: prev.nombre.trim(),
      documento: prev.documento.trim(),
      acudientes: prev.acudientes.trim(),
      orientador: prev.orientador.trim(),
    }));
    setError("");
    setVista("firmas");
  }
  function cambiarCondicion(condicion: string, seleccionada: boolean) {
    const nuevas = seleccionada
      ? [...condiciones, condicion]
      : condiciones.filter((item) => item !== condicion);
    setCondiciones(nuevas);
    setError("");
    if (nuevas.length === 0) {
      setFuente(FUENTES[0]);
    }
  }
  async function guardar(sinAdicionales: boolean) {
    if (operacion.current) return;
    if (mostrarClasificacion && (!clasificacion || (hermano && !hermano.clasificacion))) {
      setError("Selecciona la clasificación interna de cada aspirante antes de terminar.");
      return;
    }
    if (!firmas) {
      setError("Completa los datos y la aceptación del acudiente.");
      setVista("firmas");
      return;
    }
    if (!hermano && !sinAdicionales && !notas.trim()) {
      setError(
        "Escribe las observaciones adicionales o selecciona “No se agregan cosas adicionales”.",
      );
      return;
    }
    if (sinAdicionales && (notas.trim() || condiciones.length > 0)) {
      if (!window.confirm("Se descartarán las notas adicionales y las condiciones seleccionadas. ¿Continuar?")) return;
    }
    if (hermano && ((condiciones.length && !notas.trim()) || (hermano.condiciones.length && !hermano.notas.trim()))) {
      setError("Escribe el motivo de las condiciones registradas en las observaciones privadas de ese aspirante.");
      return;
    }
    const registroFirmas: Firmas = {
      ...firmas,
      adjunto: soporteProfesional ? (adjuntoAnterior ? "soporte_anterior" : "tarjeta_profesional") : undefined,
    };
    operacion.current = true; setOcupado(true); setError(""); setMensaje("");
    try {
      if (hermano) {
        const datosSegundo = datosDelHermano();
        if (!datosSegundo) return;
        const registros = [
          { datos, notas, condiciones, fuente, clasificacion },
          { datos: datosSegundo, notas: hermano.notas, condiciones: hermano.condiciones, fuente: hermano.fuente, clasificacion: hermano.clasificacion },
        ].map(registro => ({
          datos: { ...registro.datos, tarjetaProfesional: registro.datos.tarjetaProfesional?.trim() ?? "" },
          notasPrivadas: registro.notas.trim(),
          condiciones: registro.condiciones,
          fuente: registro.condiciones.length ? registro.fuente : "",
          sinAdicionales: !registro.notas.trim() && !registro.condiciones.length,
          clasificacion: registro.clasificacion || undefined,
        }));
        const guardadas = await guardarEntrevistaHermanos(borradorId, hermano.id, registros, registroFirmas, vistaOperacion);
        guardadas.forEach(reemplazar);
        setHermano(null); setDetalleId(null); setPreviewId(null); setFirmas(null); setSoporteProfesional(null);
        setMostrarArchivo(false); setVista("lista");
        setMensaje("Entrevista conjunta guardada. Cada aspirante tiene su ficha y su informe.");
        return;
      }
      const item = await guardarEntrevista(borradorId, { ...datos, tarjetaProfesional: datos.tarjetaProfesional?.trim() ?? "" }, registroFirmas, sinAdicionales ? "" : notas.trim(), sinAdicionales ? [] : condiciones, !sinAdicionales && condiciones.length ? fuente : "", sinAdicionales, soporteProfesional, clasificacion || undefined, vistaOperacion);
      reemplazar(item); setDetalleId(null); setPreviewId(null); setFirmas(null); setSoporteProfesional(null); setMostrarArchivo(false); setVista("lista");
      setMensaje("Entrevista guardada. Puedes consultar el informe desde el listado.");
    } catch (fallo) { setError(mensajeError(fallo)); }
    finally { operacion.current = false; setOcupado(false); setRevisionEquipo(valor => valor + 1); }
  }
  async function actualizarClasificacion(item: Entrevista) {
    if (!clasificacion || operacion.current) return;
    operacion.current = true;
    setOcupado(true);
    setError("");
    try {
      const fila = await operarEntrevista("clasificar", item.id, { clasificacion, version: item.version }, vistaOperacion);
      const actualizada = convertirEntrevista(fila);
      setEntrevistas(prev => prev.map(entrevista => entrevista.id === item.id ? actualizada : entrevista));
      setEdicionClasificacion(null);
      setMensaje("Clasificación interna guardada.");
      setRevisionEquipo(valor => valor + 1);
    } catch (fallo) {
      setError(mensajeError(fallo));
      await actualizar();
    } finally {
      operacion.current = false;
      setOcupado(false);
    }
  }
  async function decidir(item: Entrevista, estado: "Admitido" | "No admitido", salon?: string) {
    if (!puedeDecidir || operacion.current) return;
    const id = item.id;
    if (item.eliminando || item.archivado || item.estado !== "Pendiente") return;
    if (estado === "Admitido" && Number(item.datos.ingreso) === 2027 && salon === undefined) {
      const grupo = item.datos.grupo?.trim().toUpperCase();
      setError("");
      setMensaje("");
      setSalonAdmision(grupo === "A" || grupo === "B" ? grupo : "");
      setAdmisionPendiente(item);
      return;
    }
    if (salon === undefined && !window.confirm(estado === "No admitido" ? `¿No admitir a ${item.datos.nombre}? Se eliminarán su entrevista, firmas, clasificación y soporte. Esta acción no crea ni elimina una ficha de estudiante ya existente.` : `¿Admitir a ${item.datos.nombre}? Su expediente pasará a Estudiantes y saldrá de este listado.`)) return;
    operacion.current = true; setOcupado(true); setError(""); setMensaje("");
    try {
      if (estado === "No admitido") {
        await rechazarEntrevista(item, vistaOperacion); setEntrevistas(prev => prev.filter(e => e.id !== item.id)); setDetalleId(null); setPreviewId(null); setMensaje("Aspirante no admitido: su entrevista, firmas y soportes se eliminaron."); return;
      }
      let fila = await operarEntrevista("decidir", id, { estado, version: item.version, confirmar_existente: false, ...(salon === undefined ? {} : { salon_admision: salon }) }, vistaOperacion);
      if (fila.requiere_confirmacion) {
        if (!window.confirm(`Ya existe ${fila.nombre_existente} con ese documento. ¿Vincular la entrevista conservando la ficha y la matrícula existentes?`)) return;
        fila = await operarEntrevista("decidir", id, { estado, version: item.version, confirmar_existente: true, ...(salon === undefined ? {} : { salon_admision: salon }) }, vistaOperacion);
      }
      if (typeof fila.estudiante_id !== "string" || !fila.estudiante_id) {
        throw new Error("La admisión no devolvió una ficha. Actualiza el listado antes de volver a intentarlo.");
      }
      setEntrevistas(prev => prev.filter(e => e.id !== item.id)); setDetalleId(null); setPreviewId(null);
      setAdmisionPendiente(null);
      const proceso = item.clasificacion === "morado" ? " Se activó el PIAR." : item.clasificacion === "azul" ? " Se abrió el caso en Seguimiento." : "";
      onAdmitido(fila.estudiante_id, `${item.datos.nombre} quedó en Estudiantes.${proceso}`);
    } catch (fallo) { setError(mensajeError(fallo)); await actualizar(); }
    finally { operacion.current = false; setOcupado(false); setRevisionEquipo(valor => valor + 1); }
  }
  async function completarRechazo(item: Entrevista) {
    if (!puedeDecidir || operacion.current) return;
    operacion.current = true; setOcupado(true); setError(""); setMensaje("");
    try { await rechazarEntrevista(item, vistaOperacion); setEntrevistas(prev => prev.filter(e => e.id !== item.id)); setMensaje("Rechazo completado: entrevista, firmas y soportes eliminados."); }
    catch (fallo) { await actualizar(); setError(mensajeError(fallo)); }
    finally { operacion.current = false; setOcupado(false); setRevisionEquipo(valor => valor + 1); }
  }
  async function cambiarArchivo(id: string, archivado: boolean) {
    if (operacion.current) return;
    const item = entrevistas.find(e => e.id === id); if (!item || item.eliminando) return;
    if (archivado && !permiteArchivar(item)) { setError("Solo se archivan entrevistas sin seguimiento, notas, condiciones ni soporte."); return; }
    operacion.current = true; setOcupado(true); setError(""); setMensaje("");
    try { reemplazar(convertirEntrevista(await operarEntrevista("archivar", id, { archivado, version: item.version }))); setMensaje(archivado ? "Entrevista archivada." : "Entrevista restaurada."); }
    catch (fallo) { setError(mensajeError(fallo)); await actualizar(); }
    finally { operacion.current = false; setOcupado(false); setRevisionEquipo(valor => valor + 1); }
  }
  function archivarEntrevista(id: string) { void cambiarArchivo(id, true); }
  function restaurarEntrevista(id: string) { void cambiarArchivo(id, false); }
  async function borrar(item: Entrevista) {
    if (!["superadministrador", "desarrollador"].includes(rolAdmision) || operacion.current) return;
    const confirmacion = window.prompt(`Se eliminarán esta entrevista, sus firmas y el soporte. La ficha del estudiante y el historial de la acción se conservan. Escribe ELIMINAR para confirmar la baja de ${item.datos.nombre}`);
    if (confirmacion === null) return;
    if (confirmacion.trim().toUpperCase() !== "ELIMINAR") { setError("Debes escribir ELIMINAR para confirmar."); return; }
    operacion.current = true; setOcupado(true); setError(""); setMensaje("");
    try { await eliminarEntrevista(item, item.datos.nombre); setEntrevistas(prev => prev.filter(e => e.id !== item.id)); setDetalleId(null); setPreviewId(null); setMensaje("Entrevista y archivos eliminados. El historial de la acción se conserva."); }
    catch (fallo) { setError(mensajeError(fallo)); await actualizar(); }
    finally { operacion.current = false; setOcupado(false); setRevisionEquipo(valor => valor + 1); }
  }
  async function continuarBorrador(item: Entrevista) {
    setClasificacion("");
    setHermano(null);
    if ((item.creadoPor !== perfil.auth_user_id && perfil.rol !== "desarrollador") || item.eliminando || operacion.current) return;
    operacion.current = true; setOcupado(true); setError(""); setMensaje("");
    try {
      let archivo: File | null = null;
      if (item.soporteProfesional) {
        try { const blob = await obtenerSoporte(item.soporteProfesional); archivo = new File([blob], item.soporteProfesional.name, { type: item.soporteProfesional.type }); }
        catch { setMensaje("El borrador se recuperó. No se pudo descargar el soporte anterior."); }
      }
      setBorradorId(item.id); setDatos(item.datos); setNotas(item.notasPrivadas); setCondiciones(item.condiciones); setFuente(item.fuente || FUENTES[0]); setFirmas(item.firmas); setSoporteProfesional(archivo);
      setAdjuntoAnterior(Boolean(item.soporteProfesional && item.firmas?.adjunto !== "tarjeta_profesional"));
      setVista("firmas");
    } finally { operacion.current = false; setOcupado(false); setRevisionEquipo(valor => valor + 1); }
  }
  async function descargarPDF(entrevista: Entrevista) {
    try {
      setError("");
      // El PDF no recibe las notas privadas ni el soporte profesional.
      await descargarEntrevista(datosParaDocumento(entrevista.datos), entrevista.firmas);
    } catch {
      setError(
        "No fue posible generar el PDF. Revisa el archivo del escudo y la configuración del generador.",
      );
    }
  }
  async function descargarSoporte(archivo: SoporteGuardado) {
    let blob: Blob;
    try { blob = await obtenerSoporte(archivo); } catch (fallo) { setError(mensajeError(fallo)); return; }
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement("a");
    enlace.href = url;
    enlace.download = archivo.name;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function abrirVistaPrevia(id: string) {
    setPreviewId(actual => actual === id ? null : id);
    setDetalleId(null);
    setMensaje("");
    setError("");
  }
  function abrirObservaciones(id: string) {
    setEdicionClasificacion(null);
    setDetalleId(actual => actual === id ? null : id);
    setPreviewId(null);
    setMensaje("");
    setError("");
  }
  function controlClasificacion(item: Entrevista, origen = "lista") {
    const clave = `${origen}-${item.id}`;
    const editando = edicionClasificacion === clave;
    return <div className="en-class-control">
      {editando ? <>
        <ClasificarAdmision valor={clasificacion} onChange={setClasificacion} grupo={clave} />
        <div className="en-actions">
          <button type="button" className="primary-button" disabled={!clasificacion}
            onClick={() => void actualizarClasificacion(item)}>Guardar clasificación</button>
          <button type="button" className="en-secondary" onClick={() => setEdicionClasificacion(null)}>Cancelar</button>
        </div>
      </> : <button type="button" className="en-secondary" onClick={() => {
        setClasificacion(item.clasificacion ?? "");
        setEdicionClasificacion(clave);
        setError("");
        setMensaje("");
      }}>{item.clasificacion ? "Cambiar clasificación" : "Clasificar por color"}</button>}
    </div>;
  }

  function puedeEditarEntrevista(item: Entrevista) {
    return rolAdmision === "superadministrador" || item.creadoPor === perfil.auth_user_id;
  }

  function observacionesDe(item: Entrevista, id = `observaciones-${item.id}`) {
    return <section id={id} className="en-observaciones-inline"
      aria-label={`Observaciones de ${item.datos.nombre}`}>
      <h3>Observaciones adicionales privadas</h3>
      <p className="en-private-note">
        {item.notasPrivadas || "Sin observaciones adicionales."}
      </p>
      <div className="en-section">
        <p className="en-muted">
          <strong>Condiciones registradas:</strong>{" "}
          {item.condiciones.join(" · ") ||
            "Sin condición especificada"}
        </p>
        <p className="en-muted">
          <strong>Fuente:</strong> {item.fuente || "No registrada"}
        </p>
      </div>
      <CompromisoPrivado key={item.id} entidad="entrevista" id={item.id} puedeEditar={puedeEditarEntrevista(item)} />
      {puedeEditarEntrevista(item) && !item.eliminando && <DocumentosPdf bucket={BUCKET_SOPORTES} carpeta={item.id}
        titulo="Soportes PDF" descripcion="Adjunta documentos que lleguen después de la entrevista." puedeSubir escanear />}
      {item.soporteProfesional && puedeEditarEntrevista(item) && (
        <div className="en-support-box">
          <p className="en-muted">
            <strong>{item.firmas?.adjunto === "tarjeta_profesional" ? "Tarjeta profesional:" : "Soporte profesional:"}</strong>{" "}
            {item.soporteProfesional.name}
          </p>
          <button
            type="button"
            className="en-secondary"
            onClick={() => {
              const archivo = item.soporteProfesional;
              if (archivo) void descargarSoporte(archivo);
            }}
          >
            Descargar soporte
          </button>
        </div>
      )}
    </section>;
  }

  function vistaPreviaAbierta() {
    if (!entrevistaPrevia || !datosPrevia) return null;
    return (
        <section id={`vista-previa-${entrevistaPrevia.id}`} className="en-preview-inline" aria-label={`Vista previa de ${entrevistaPrevia.datos.nombre}`}>
          <div className="panel-heading">
            <div>
              <h2>Vista previa de la entrevista</h2>
              <p>{entrevistaPrevia.datos.nombre}</p>
            </div>
            <div className="en-actions">
              <button
                type="button"
                className="en-secondary"
                onClick={() => {
                  void descargarPDF(entrevistaPrevia);
                }}
              >
                Descargar PDF ↓
              </button>
              <button
                type="button"
                className="en-secondary"
                onClick={() => setPreviewId(null)}
              >
                Cerrar vista previa
              </button>
            </div>
          </div>
          <VistaPreviaEntrevista
            datos={datosPrevia}
            firmas={entrevistaPrevia.firmas}
          />
          {mostrarClasificacion && entrevistaPrevia.clasificacion && <section className="en-section">
            <h3>Anexo interno de clasificación</h3>
            <p className={`en-class-label en-class-${entrevistaPrevia.clasificacion}`}>
              {escalaAdmision[entrevistaPrevia.clasificacion][0]}
            </p>
            <p>{escalaAdmision[entrevistaPrevia.clasificacion][1]}</p>
          </section>}
        </section>
    );
  }

  function camposPrivados(notas: string, condiciones: string[], fuente: string, clasificacion: Clasificacion | "",
    setNotas: (valor: string) => void, cambiarCondicion: (condicion: string, seleccionada: boolean) => void,
    setFuente: (valor: string) => void, setClasificacion: (valor: Clasificacion) => void, grupo: string) {
    return <>
      <label className="en-field">
        Observaciones adicionales {grupo === "individual" && "*"}
        <textarea
          required={grupo === "individual"}
          rows={8}
          value={notas}
          onChange={(event) => {
            setNotas(event.target.value);
            setError("");
          }}
          placeholder="Escribe los aspectos privados que requieren seguimiento..."
        />
      </label>
      <fieldset className="en-conditions">
        <legend>Condiciones o antecedentes registrados</legend>
        <p className="en-muted">
          Registra antecedentes reportados o documentados. Esta selección
          no establece un diagnóstico nuevo.
        </p>
        <div className="en-checkbox-grid">
          {CONDICIONES.map((condicion) => (
            <label key={condicion}>
              <input
                type="checkbox"
                checked={condiciones.includes(condicion)}
                onChange={(event) =>
                  cambiarCondicion(condicion, event.target.checked)
                }
              />
              {condicion}
            </label>
          ))}
        </div>
      </fieldset>
      {condiciones.length > 0 && (
        <div className="en-section">
          <label className="en-field">
            Fuente de los antecedentes
            <select
              value={fuente}
              onChange={(event) => {
                setFuente(event.target.value);
                setError("");
              }}
            >
              {FUENTES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {mostrarClasificacion && <ClasificarAdmision valor={clasificacion} onChange={setClasificacion} grupo={grupo} />}
    </>;
  }

  const entrevistasPorGrado = gradoFiltro ? entrevistas.filter(item => codigoGrado(item.datos.grado) === gradoFiltro) : entrevistas;
  const conSeguimiento = entrevistasPorGrado.filter(
    (item) => !item.archivado && item.estado === "Pendiente" && !item.eliminando,
  );
  const sinSeguimiento = entrevistasPorGrado.filter(
    (item) => !item.archivado && item.estado === "Sin seguimiento" && !item.eliminando,
  );
  const archivadas = entrevistasPorGrado.filter((item) => item.archivado && !item.eliminando);
  const filtradas = entrevistasPorGrado.filter(
    (item) => item.estado !== "Borrador" && item.estado !== "No admitido" && !item.eliminando,
  );
  const barras = CONDICIONES.map((nombre) => ({
    nombre,
    cantidad: filtradas.filter((item) => item.condiciones.includes(nombre))
      .length,
  }));
  const maximo = Math.max(1, ...barras.map((item) => item.cantidad));
  const salonDoble = admisionPendiente
    ? /^(k[ií]nder|transici[oó]n|[1-6]|9)$/.test(admisionPendiente.datos.grado.trim().toLowerCase().replace(/[.°º]+$/, ""))
    : false;
  return (
    <section className="new-students">
      {activa && admisionPendiente && <dialog ref={dialogoAdmision} className="en-dialogo-admision"
        aria-labelledby="admitir-salon" onCancel={evento => {
          evento.preventDefault();
          if (!ocupado) setAdmisionPendiente(null);
        }}>
        <form onSubmit={evento => {
          evento.preventDefault();
          void decidir(admisionPendiente, "Admitido", salonDoble ? salonAdmision : "");
        }}>
          <h2 id="admitir-salon">Admitir a {admisionPendiente.datos.nombre}</h2>
          <p>{admisionPendiente.datos.grado} · Año lectivo {admisionPendiente.datos.ingreso}</p>
          {admisionPendiente.clasificacion && <p>Clasificación: {escalaAdmision[admisionPendiente.clasificacion][0]}</p>}
          {salonDoble ? <label>Salón de ingreso<select required value={salonAdmision} disabled={ocupado}
            onChange={e => setSalonAdmision(e.target.value)}>
            <option value="">Selecciona A o B</option><option value="A">A</option><option value="B">B</option>
          </select></label> : <p>Este grado tiene un único salón.</p>}
          {error && <p role="alert" className="en-error">{error}</p>}
          {ocupado && <p role="status">Guardando admisión y matrícula…</p>}
          <div className="en-actions">
            <button type="submit" className="primary-button" disabled={ocupado || (salonDoble && !salonAdmision)}>Admitir y matricular</button>
            <button type="button" className="en-secondary" disabled={ocupado} onClick={() => setAdmisionPendiente(null)}>Cancelar</button>
          </div>
        </form>
      </dialog>}
      <fieldset disabled={ocupado} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      {ocupado && <p className="en-message" role="status">Guardando admisión y matrícula en Supabase…</p>}
      <div className="page-heading">
        <div>
          <p className="eyebrow">ORIENTACIÓN ESCOLAR</p>
          <h1>Estudiantes nuevos</h1>
          <p>Entrevistas de aspirantes y seguimiento de admisión.</p>
        </div>
        {(vista === "lista" || vista === "dashboard") && (
          <div className="en-actions">
            {vista === "lista" ? (
              <>
                <button
                  type="button"
                  className="en-secondary"
                  onClick={() => {
                    setDetalleId(null);
                    setPreviewId(null);
                    setMensaje("");
                    setError("");
                    setVista("dashboard");
                  }}
                >
                  Dashboard
                </button>
                <button
                  type="button"
                  className="en-secondary"
                  aria-expanded={mostrarArchivo}
                  onClick={() => {
                    setMostrarArchivo((prev) => !prev);
                    setDetalleId(null);
                    setPreviewId(null);
                  }}
                >
                  {mostrarArchivo
                    ? "Cerrar archivo reservado"
                    : "Archivo reservado"}
                  {" · "}
                  {archivadas.length}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="en-secondary"
                onClick={volverLista}
              >
                Volver a entrevistas
              </button>
            )}
            <button type="button" className="en-secondary" onClick={() => void actualizar()}>Actualizar entrevistas</button>
            <button
              type="button"
              className="primary-button"
              onClick={nuevaEntrevista}
            >
              + Nueva entrevista
            </button>
          </div>
        )}
      </div>
      <p className="en-warning">
        Las entrevistas finalizadas, firmas, observaciones y soportes se guardan de forma permanente.
        Las observaciones privadas se consultan desde cada ficha de entrevista del equipo.
        El orientador y el acudiente pueden firmar en pantalla o en el PDF impreso.
      </p>
      {vistaDelegada && <p className="en-warning">
        Estás actuando como {vistaDelegada === "orientador" ? "orientador" : "superadministrador"} desde tu cuenta de desarrollador. Los cambios se guardan y quedan registrados a tu nombre.
      </p>}
      {mensaje && (
        <p className="en-message" role="status">
          {mensaje}
        </p>
      )}
      {error && (
        <p className="en-warning" role="alert">
          {error}
        </p>
      )}
      {vista === "lista" && activa && <EntrevistasEquipo revision={revisionEquipo}
        grado={gradoFiltro} onGrado={valor => { setGradoFiltro(valor); setDetalleId(null); setPreviewId(null); }}
        puedeDecidir={puedeDecidir} puedeBorrar={puedeDecidir}
        puedeClasificar={item => puedeEditarEntrevista(item) && !item.archivado && (item.estado === "Pendiente" || item.estado === "Sin seguimiento")}
        clasificar={item => controlClasificacion(item, "equipo")}
        onDecidir={(item, estado) => void decidir(item, estado)} onBorrar={item => void borrar(item)}
        onDescargar={descargarPDF} observaciones={observacionesDe}
        vistaPrevia={item => <VistaPreviaEntrevista datos={datosParaDocumento(item.datos)} firmas={item.firmas} />}
        onAbrirEstudiante={onAbrirEstudiante} />}
      {cargando && <p role="status">Consultando entrevistas guardadas…</p>}
      {vista === "lista" && entrevistasPorGrado.some(item => item.estado === "Borrador" || item.eliminando || item.estado === "No admitido") && <section className="panel en-section"><h2>Guardados o eliminaciones pendientes</h2>{entrevistasPorGrado.filter(item => item.estado === "Borrador" || item.eliminando || item.estado === "No admitido").map(item => <div className="en-archive-row" key={item.id}><div><strong>{item.datos.nombre}</strong><small>{item.borradoMotivo === "rechazo" || item.estado === "No admitido" ? "Rechazo pendiente de terminar" : item.eliminando ? "Eliminación pendiente" : "Borrador guardado sin finalizar"}</small></div><div>{puedeDecidir && (item.borradoMotivo === "rechazo" || item.estado === "No admitido") && <button type="button" className="en-secondary en-danger" onClick={() => void completarRechazo(item)}>Completar rechazo</button>}{!item.eliminando && item.estado === "Borrador" && (item.creadoPor === perfil.auth_user_id || perfil.rol === "desarrollador") && <button type="button" className="en-secondary" onClick={() => void continuarBorrador(item)}>Continuar borrador</button>}{["superadministrador", "desarrollador"].includes(rolAdmision) && <button type="button" className="en-secondary en-danger" onClick={() => void borrar(item)}>{item.eliminando ? "Reintentar eliminación" : "Eliminar borrador"}</button>}</div></div>)}</section>}
      {vista === "lista" && (
        <>
          <section className="panel">
            <div className="panel-heading">
              <div>
                <h2>Aspirantes pendientes de decisión</h2>
                <p>{conSeguimiento.length} entrevistas registradas</p>
              </div>
            </div>
            {conSeguimiento.length === 0 ? (
              <div className="en-empty">
                Aún no hay entrevistas pendientes de decisión. Empieza
                con «Nueva entrevista».
              </div>
            ) : (
              <div className="en-table-wrap">
                <table className="en-table">
                  <thead>
                    <tr>
                      <th scope="col">Nombre del estudiante</th>
                      <th scope="col">Observaciones</th>
                      <th scope="col">Condiciones registradas</th>
                      {mostrarClasificacion && <th scope="col">Clasificación interna</th>}
                      {puedeDecidir && <th scope="col">Decisión</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {conSeguimiento.map((item) => (
                      <Fragment key={item.id}>
                      <tr>
                        <td>
                          <strong className={mostrarClasificacion && item.clasificacion
                            ? `en-class-label en-class-name en-class-${item.clasificacion}` : undefined}>
                            {item.datos.nombre}
                          </strong>
                          <small>
                            Grado {item.datos.grado}{item.datos.grupo ? ` ${item.datos.grupo}` : ""} · {item.datos.ingreso}
                          </small>
                          <small>{item.datos.fecha}</small>
                          {["superadministrador", "desarrollador"].includes(rolAdmision) && <button type="button" className="en-secondary en-danger" onClick={() => void borrar(item)}>Eliminar entrevista</button>}
                          <BotonesDocumento
                            onVistaPrevia={() => abrirVistaPrevia(item.id)}
                            vistaPreviaId={`vista-previa-${item.id}`}
                            vistaPreviaAbierta={previewId === item.id}
                            onDescargar={() => {
                              void descargarPDF(item);
                            }}
                          />
                        </td>
                        <td>
                          <button
                            type="button"
                            className="en-secondary"
                            aria-expanded={detalleId === item.id}
                            aria-controls={detalleId === item.id ? `observaciones-${item.id}` : undefined}
                            onClick={() => abrirObservaciones(item.id)}
                          >
                            {detalleId === item.id ? "Ocultar observaciones" : "Ver observaciones"}
                          </button>
                          {item.soporteProfesional && (
                            <small>{item.firmas?.adjunto === "tarjeta_profesional" ? "Con tarjeta profesional adjunta" : "Con soporte profesional adjunto"}</small>
                          )}
                        </td>
                        <td>
                          {item.condiciones.length > 0
                            ? item.condiciones.join(" · ")
                            : "Sin condición especificada"}
                        </td>
                        {mostrarClasificacion && <td className="en-class-cell">
                          <span className={item.clasificacion ? `en-class-label en-class-${item.clasificacion}` : undefined}>
                            {item.clasificacion ? escalaAdmision[item.clasificacion][0] : "Pendiente de clasificación"}
                          </span>
                          {controlClasificacion(item)}
                        </td>}
                        {puedeDecidir && <td>
                          <div className="en-actions">
                            <button type="button" className="en-secondary" onClick={() => void decidir(item, "Admitido")}>Admitir</button>
                            <button type="button" className="en-secondary en-danger" onClick={() => void decidir(item, "No admitido")}>No admitir</button>
                          </div>
                        </td>}
                      </tr>
                      {(detalleId === item.id || previewId === item.id) && <tr className="en-observaciones-row">
                        <td colSpan={3 + Number(mostrarClasificacion) + Number(puedeDecidir)}>
                          {detalleId === item.id ? observacionesDe(item) : vistaPreviaAbierta()}
                        </td>
                      </tr>}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          {mostrarArchivo && (
            <section className="panel en-section">
              <div className="panel-heading">
                <div>
                  <h2>Archivo reservado</h2>
                  <p>
                    Entrevistas guardadas fuera del listado habitual, disponibles para las cuentas autorizadas de este apartado.
                  </p>
                </div>
              </div>
              {archivadas.length === 0 ? (
                <p className="en-muted">No hay entrevistas archivadas.</p>
              ) : (
                archivadas.map((item) => (
                  <Fragment key={item.id}>
                  <div className="en-archive-row">
                    <div>
                      <strong>{item.datos.nombre}</strong>
                      <small>
                        Grado {item.datos.grado}{item.datos.grupo ? ` ${item.datos.grupo}` : ""} · {item.datos.fecha}
                      </small>
                    </div>
                    <div>
                      {["superadministrador", "desarrollador"].includes(rolAdmision) && <button type="button" className="en-secondary en-danger" onClick={() => void borrar(item)}>Eliminar entrevista</button>}
                      <BotonesDocumento
                        onVistaPrevia={() => abrirVistaPrevia(item.id)}
                            vistaPreviaId={`vista-previa-${item.id}`}
                            vistaPreviaAbierta={previewId === item.id}
                        onDescargar={() => {
                          void descargarPDF(item);
                        }}
                      />
                      <button type="button" className="en-secondary" aria-expanded={detalleId === item.id}
                        onClick={() => abrirObservaciones(item.id)}>{detalleId === item.id ? "Ocultar observaciones" : "Ver observaciones y soportes"}</button>
                      <button
                        type="button"
                        className="en-archive-button"
                        onClick={() => restaurarEntrevista(item.id)}
                      >
                        Restaurar al listado
                      </button>
                    </div>
                  </div>
                  {detalleId === item.id && observacionesDe(item)}
                  {previewId === item.id && vistaPreviaAbierta()}
                  </Fragment>
                ))
              )}
            </section>
          )}
          <section className="panel en-section">
            <div className="panel-heading">
              <div>
                <h2>Entrevistas finalizadas sin seguimiento</h2>
                <p>
                  Sin observaciones adicionales ni condiciones registradas.
                  Puedes enviarlas al archivo reservado.
                </p>
              </div>
            </div>
            {sinSeguimiento.length === 0 ? (
              <p className="en-muted">Todavía no hay registros.</p>
            ) : (
              sinSeguimiento.map((item) => (
                <Fragment key={item.id}>
                <div className="en-archive-row">
                  <div>
                    <strong>{item.datos.nombre}</strong>
                    <small>
                      Grado {item.datos.grado}{item.datos.grupo ? ` ${item.datos.grupo}` : ""} · {item.datos.fecha}
                    </small>
                  </div>
                  <div>
                    {["superadministrador", "desarrollador"].includes(rolAdmision) && <button type="button" className="en-secondary en-danger" onClick={() => void borrar(item)}>Eliminar entrevista</button>}
                    {mostrarClasificacion && controlClasificacion(item)}
                    <BotonesDocumento
                      onVistaPrevia={() => abrirVistaPrevia(item.id)}
                            vistaPreviaId={`vista-previa-${item.id}`}
                            vistaPreviaAbierta={previewId === item.id}
                      onDescargar={() => {
                        void descargarPDF(item);
                      }}
                    />
                    <button type="button" className="en-secondary" aria-expanded={detalleId === item.id}
                      onClick={() => abrirObservaciones(item.id)}>{detalleId === item.id ? "Ocultar observaciones" : "Ver observaciones y soportes"}</button>
                    <button
                      type="button"
                      className="en-archive-button"
                      onClick={() => archivarEntrevista(item.id)}
                    >
                      Enviar al archivo reservado
                    </button>
                  </div>
                </div>
                {detalleId === item.id && observacionesDe(item)}
                  {previewId === item.id && vistaPreviaAbierta()}
                </Fragment>
              ))
            )}
          </section>
        </>
      )}
      {vista === "entrevista" && (
        <form className="panel" onSubmit={terminarFormato}>
          <div className="panel-heading">
            <div>
              <h2>Nueva entrevista</h2>
              <p>Proceso de admisión escolar</p>
            </div>
          </div>
          <p className="en-muted en-section">
            Este registro recoge observaciones y antecedentes reportados. No
            constituye un diagnóstico clínico. Los campos con * son
            obligatorios.
          </p>
          <div className="en-form-grid">
            <fieldset className="en-full en-conditions">
              <legend>{hermano ? "Primer aspirante" : "Datos del aspirante"}</legend>
              <DatosAspirante grados={GRADOS} datos={datos} cambiar={cambiar} />
            </fieldset>
            {hermano && <fieldset className="en-full en-conditions">
              <legend>Segundo aspirante</legend>
              <DatosAspirante grados={GRADOS} datos={hermano.datos} cambiar={cambiarHermano} />
            </fieldset>}
            <div className="en-full en-actions">
              <button type="button" className="en-secondary" onClick={alternarHermano}>
                {hermano ? "Quitar segundo aspirante" : "+ Agregar hermano"}
              </button>
            </div>
            {hermano && <h3 className="en-full">Datos compartidos del acudiente y de la familia</h3>}
            <label>
              Fecha de entrevista
              <input type="date" readOnly value={datos.fecha} />
            </label>
            <label className="en-full" style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <input type="checkbox" style={{ width: 18, height: 18 }} checked={datos.esPrueba === "true"} onChange={event => cambiar("esPrueba", String(event.target.checked))} />
              Registro ficticio para pruebas
            </label>
            {CAMPOS_CONTACTO.filter(campo => !hermano || (campo.clave !== "eps" && campo.clave !== "ips")).map((campo) => (
              <label
                key={campo.clave}
                className={campo.completo ? "en-full" : undefined}
              >
                {campo.etiqueta}
                {campo.obligatorio ? " *" : ""}
                <input
                  type={campo.tipo}
                  maxLength={campo.clave === "acudientes" ? 180 : campo.clave === "correo" ? 254 : campo.clave === "celular" ? 40 : 180}
                  required={campo.obligatorio}
                  value={datos[campo.clave]}
                  onChange={(event) => cambiar(campo.clave, event.target.value)}
                />
              </label>
            ))}
            <label className="en-full">
              Orientador responsable *
              <input
                required
                value={datos.orientador}
                readOnly
              />
            </label>
            {hermano ? <>
              <label className="en-full">Contexto familiar
                <textarea rows={4} value={datos.contextoFamiliar} onChange={event => cambiar("contextoFamiliar", event.target.value)} />
              </label>
              {[{ datos, cambiar }, { datos: hermano.datos, cambiar: cambiarHermano }].map((aspirante, indice) =>
                <fieldset className="en-full en-conditions" key={indice}>
                  <legend>Información individual de {aspirante.datos.nombre.trim() || (indice === 0 ? "primer aspirante" : "segundo aspirante")}</legend>
                  <div className="en-form-grid">
                    {CAMPOS_CONTACTO.filter(campo => campo.clave === "eps" || campo.clave === "ips").map(campo =>
                      <label key={campo.clave}>{campo.etiqueta}
                        <input maxLength={180} value={aspirante.datos[campo.clave]} onChange={event => aspirante.cambiar(campo.clave, event.target.value)} />
                      </label>)}
                    {SECCIONES.filter(([campo]) => campo !== "contextoFamiliar").map(([campo, titulo]) =>
                      <label className="en-full" key={campo}>{titulo}
                        <textarea rows={4} value={aspirante.datos[campo]} onChange={event => aspirante.cambiar(campo, event.target.value)} />
                      </label>)}
                  </div>
                </fieldset>)}
            </> : SECCIONES.map(([campo, titulo]) => (
              <label className="en-full" key={campo}>
                {titulo}
                <textarea
                  rows={4}
                  value={datos[campo]}
                  onChange={(event) => cambiar(campo, event.target.value)}
                />
              </label>
            ))}
          </div>
          <div className="en-actions en-section">
            <button type="submit" className="primary-button">
              Continuar a orientador y acudiente →
            </button>
            <button
              type="button"
              className="en-secondary"
              onClick={cancelarEntrevista}
            >
              Volver sin registrar
            </button>
          </div>
        </form>
      )}
      {vista === "firmas" && (
        <>
          {[datos, datosDelHermano()].map((aspirante, indice) => aspirante && <section key={indice} className="en-section">
            {hermano && <h3>{aspirante.nombre}</h3>}
            <VistaPreviaEntrevista datos={datosParaDocumento(aspirante)} />
          </section>)}
          <FirmasEntrevista
            nombreOrientador={perfil.nombre}
            inicial={firmas}
            aspirantes={hermano ? [datos.nombre, hermano.datos.nombre] : undefined}
            tarjetaProfesional={datos.tarjetaProfesional ?? ""}
            onTarjetaProfesional={(valor) => setDatos(prev => ({ ...prev, tarjetaProfesional: valor }))}
            onContinuar={(firmasCapturadas) => {
              setFirmas(firmasCapturadas);
              setError("");
              setVista("adicionales");
            }}
            onVolver={() => {
              setError("");
              setVista("entrevista");
            }}
          />
        </>
      )}
      {vista === "adicionales" && (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Observaciones adicionales privadas</h2>
              <p>
                {hermano ? `${datos.nombre} y ${hermano.datos.nombre}` : `${datos.nombre} · Grado ${datos.grado}`}
              </p>
            </div>
          </div>
          <p className="en-muted en-section">
            Las observaciones adicionales y los archivos adjuntos se guardan en el expediente privado.
          </p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void guardar(false);
            }}
          >
            {hermano ? <>
              <fieldset className="en-conditions"><legend>{datos.nombre}</legend>
                {camposPrivados(notas, condiciones, fuente, clasificacion, setNotas, cambiarCondicion, setFuente, setClasificacion, "primero")}
              </fieldset>
              <fieldset className="en-conditions"><legend>{hermano.datos.nombre}</legend>
                {camposPrivados(hermano.notas, hermano.condiciones, hermano.fuente, hermano.clasificacion,
                  valor => setHermano({ ...hermano, notas: valor }),
                  (condicion, seleccionada) => {
                    const nuevas = seleccionada ? [...hermano.condiciones, condicion] : hermano.condiciones.filter(item => item !== condicion);
                    setHermano({ ...hermano, condiciones: nuevas, fuente: nuevas.length ? hermano.fuente : FUENTES[0] });
                  },
                  valor => setHermano({ ...hermano, fuente: valor }),
                  valor => setHermano({ ...hermano, clasificacion: valor }), "segundo")}
              </fieldset>
            </> : camposPrivados(notas, condiciones, fuente, clasificacion, setNotas, cambiarCondicion, setFuente, setClasificacion, "individual")}
            <div className="en-actions en-section">
              <button type="submit" className="primary-button">
                Terminar
              </button>
              {!hermano && <button
                type="button"
                className="en-secondary"
                onClick={() => { void guardar(true); }}
              >
                No se agregan cosas adicionales
              </button>}
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setError("");
                  setVista("firmas");
                }}
              >
                Volver a orientador y acudiente
              </button>
            </div>
          </form>
        </section>
      )}
      {vista === "dashboard" && (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Aspirantes por grado y condición</h2>
              <p>
                Incluye las entrevistas guardadas a las que tu cuenta tiene acceso,
                también las del archivo reservado.
              </p>
            </div>
          </div>
          <label className="en-field">
            Seleccionar grado
            <select
              value={gradoFiltro}
              onChange={(event) => setGradoFiltro(event.target.value)}
            >
              <option value="">Todos los grados</option>
              {GRADOS.map((grado) => (
                <option key={grado} value={codigoGrado(grado)}>
                  {grado}
                </option>
              ))}
            </select>
          </label>
          <div className="en-grade-grid">
            {GRADOS.map((grado) => (
              <button
                type="button"
                key={grado}
                className={`en-grade ${
                  gradoFiltro === codigoGrado(grado) ? "selected" : ""
                }`}
                onClick={() => setGradoFiltro(codigoGrado(grado))}
              >
                <span>{grado}</span>
                <strong>
                  {
                    entrevistas.filter((item) => item.estado !== "Borrador" && item.estado !== "No admitido" && !item.eliminando && codigoGrado(item.datos.grado) === codigoGrado(grado))
                      .length
                  }
                </strong>
              </button>
            ))}
          </div>
          <h3>
            {gradoFiltro ? `Grado ${nombreGrado(gradoFiltro)}` : "Todos los grados"}
            {" · "}
            {filtradas.length} aspirantes
          </h3>
          <p className="en-muted en-section">
            Cada barra cuenta personas con ese antecedente. Un aspirante puede
            aparecer en varias barras.
          </p>
          {barras.map((barra) => (
            <div className="en-bar-row" key={barra.nombre}>
              <span>{barra.nombre}</span>
              <div className="en-bar-track">
                <div
                  className="en-bar-fill"
                  style={{ width: `${(barra.cantidad / maximo) * 100}%` }}
                />
              </div>
              <strong>{barra.cantidad}</strong>
            </div>
          ))}
          <p className="en-muted en-section">
            Sin condiciones registradas:{" "}
            {filtradas.filter((item) => item.condiciones.length === 0).length}
          </p>
        </section>
      )}
      </fieldset>
    </section>
  );
}
