import { etiquetaSalon, type Salon } from "../lib/salones";

export default function SelectorSalon({ salones, valor, onChange, etiqueta = "Salón", clase, error }: {
  salones: Salon[];
  valor: string;
  onChange: (valor: string) => void;
  etiqueta?: string;
  clase?: string;
  error?: string;
}) {
  return <label className={clase}>{etiqueta}
    <select value={valor} onChange={evento => onChange(evento.target.value)}>
      <option value="">Todos los salones</option>
      {valor && !salones.some(salon => salon.clave === valor) && <option value={valor}>{etiquetaSalon(valor)}</option>}
      {salones.map(salon => <option key={salon.clave} value={salon.clave}>{etiquetaSalon(salon.clave)}</option>)}
    </select>
    {error && <small role="status">No se pudo consultar el catálogo de salones.</small>}
  </label>;
}
