import type { ReactNode } from "react";
import { Icono } from "./Icono";

export default function TarjetaProtocolo({ titulo, portada, etiqueta, distintivo, descripcion, datos, acciones }: {
  titulo: string;
  portada?: string;
  etiqueta: string;
  distintivo?: string;
  descripcion?: string;
  datos: { etiqueta: string; valor: string }[];
  acciones: ReactNode;
}) {
  return <article className="pr-documento">
    <div className="pr-portada">
      {portada ? <img src={portada} alt="" /> : <span className="pr-icono-grande"><Icono tipo="pdf" /></span>}
    </div>
    <div className="pr-presentacion">
      <div className="pr-etiquetas"><span><Icono tipo="pdf" />{etiqueta}</span>{distintivo && <span>{distintivo}</span>}</div>
      <h2>{titulo}</h2>
      {descripcion && <p>{descripcion}</p>}
      <dl className="pr-datos">{datos.map(({ etiqueta, valor }) => <div key={etiqueta}><dt>{etiqueta}</dt><dd>{valor}</dd></div>)}</dl>
      <div className="pr-acciones">{acciones}</div>
    </div>
  </article>;
}
