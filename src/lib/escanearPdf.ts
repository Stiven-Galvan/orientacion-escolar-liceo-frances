export async function escanearPdf(fotos: readonly File[], titulo: string) {
  if (!fotos.length || fotos.length > 30) throw new Error("Selecciona entre 1 y 30 páginas.");
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
  for (const [indice, foto] of fotos.entries()) {
    if (!foto.type.startsWith("image/") || foto.size > 25 * 1024 * 1024) {
      throw new Error(`La página ${indice + 1} debe ser una imagen compatible de hasta 25 MB.`);
    }
    const imagen = await createImageBitmap(foto).catch(() => {
      throw new Error(`No se pudo abrir la página ${indice + 1}. Prueba con JPEG o PNG.`);
    });
    try {
      const escala = Math.min(1, 1800 / Math.max(imagen.width, imagen.height));
      const lienzo = document.createElement("canvas");
      lienzo.width = Math.max(1, Math.round(imagen.width * escala));
      lienzo.height = Math.max(1, Math.round(imagen.height * escala));
      const contexto = lienzo.getContext("2d");
      if (!contexto) throw new Error("El dispositivo no pudo preparar el escaneo.");
      contexto.fillStyle = "#fff";
      contexto.fillRect(0, 0, lienzo.width, lienzo.height);
      contexto.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
      if (indice) pdf.addPage();
      const ajuste = Math.min(190 / lienzo.width, 277 / lienzo.height);
      const ancho = lienzo.width * ajuste;
      const alto = lienzo.height * ajuste;
      pdf.addImage(lienzo.toDataURL("image/jpeg", 0.83), "JPEG", (210 - ancho) / 2, (297 - alto) / 2, ancho, alto);
    } finally {
      imagen.close();
    }
  }
  return new File([pdf.output("blob")], `${titulo.trim() || "Soporte escaneado"}.pdf`, { type: "application/pdf" });
}
