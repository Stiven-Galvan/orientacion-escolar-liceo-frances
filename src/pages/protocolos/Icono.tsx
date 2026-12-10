export function Icono({ tipo }: { tipo: 'pdf' | 'descarga' | 'externo' | 'ojo' }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {tipo === 'pdf' ? <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></> : tipo === 'descarga' ? <><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></> : tipo === 'externo' ? <><path d="M14 3h7v7m0-7L10 14M10 3H4v17h17v-6"/></> : <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></>}
  </svg>;
}
