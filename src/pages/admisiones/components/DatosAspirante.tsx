type Props = {
  datos: Record<string, string>;
  grados: readonly string[];
  cambiar: (campo: string, valor: string) => void;
};
function edadCalculada(nacimiento: string, referencia: string) {
  if (!nacimiento || !referencia) return "";
  const [anioNacimiento, mesNacimiento, diaNacimiento] = nacimiento
    .split("-")
    .map(Number);
  const [anioActual, mesActual, diaActual] = referencia.split("-").map(Number);
  let edad = anioActual - anioNacimiento;
  if (
    mesActual < mesNacimiento ||
    (mesActual === mesNacimiento && diaActual < diaNacimiento)
  ) {
    edad--;
  }
  return Number.isFinite(edad) && edad >= 0 ? `${edad} años` : "";
}
export default function DatosAspirante({ datos, cambiar, grados }: Props) {
  return <div className="en-form-grid">
    <label>
      Nombre completo del estudiante *
      <input
        required
        minLength={2}
        maxLength={180}
        value={datos.nombre}
        onChange={(event) => cambiar("nombre", event.target.value)}
      />
    </label>
    <label>
      Fecha de nacimiento *
      <input
        required
        type="date"
        min="1900-01-01"
        max={datos.fecha}
        value={datos.nacimiento}
        onChange={(event) => cambiar("nacimiento", event.target.value)}
      />
    </label>
    <label>
      Edad calculada
      <input
        readOnly
        value={edadCalculada(datos.nacimiento, datos.fecha)}
      />
    </label>
    <label>
      Tipo de documento *
      <select
        value={datos.tipoDocumento}
        onChange={(event) =>
          cambiar("tipoDocumento", event.target.value)
        }
      >
        {["RC", "TI", "CC", "CE", "PPT", "Pasaporte", "Otro"].map(
          (tipo) => (
            <option key={tipo} value={tipo}>
              {tipo}
            </option>
          ),
        )}
      </select>
    </label>
    <label>
      Número de documento *
      <input
        required
        minLength={3}
        maxLength={30}
        pattern="[A-Za-z0-9-]{3,30}"
        title="Entre 3 y 30 letras, números o guiones, sin espacios"
        value={datos.documento}
        onChange={(event) => cambiar("documento", event.target.value)}
      />
    </label>
    <label>
      Grado al que aspira *
      <select
        required
        value={datos.grado}
        onChange={(event) => cambiar("grado", event.target.value)}
      >
        <option value="">Selecciona un grado</option>
        {grados.map((grado) => (
          <option key={grado} value={grado}>
            {grado}
          </option>
        ))}
      </select>
    </label>
    <label>
      Año de ingreso *
      <input
        required
        type="number"
        min="2020"
        max="2100"
        step="1"
        value={datos.ingreso}
        onChange={(event) => cambiar("ingreso", event.target.value)}
      />
    </label>
    <label>Grupo de ingreso (opcional)
      <input maxLength={30} value={datos.grupo} onChange={event => cambiar("grupo", event.target.value.toUpperCase())} placeholder="Ejemplo: A o B" />
    </label>
  </div>;
}
