import { buscarCodigoPostal } from 'mx-codigos-postales';

export default function postal(request) {
  if (request.method !== 'GET') return new Response(null,{status:405,headers:{Allow:'GET'}});
  const cp = new URL(request.url).searchParams.get('cp');
  if (!/^\d{5}$/.test(cp || '')) return new Response(null,{status:400});
  const entry = buscarCodigoPostal(cp);
  if (!entry?.asentamientos?.length) return Response.json({found:false},{status:404});
  return Response.json({
    state:entry.estado.nombre,city:entry.municipio.nombre,
    neighborhoods:[...new Set(entry.asentamientos.map(a=>a.nombre))].sort((a,b)=>a.localeCompare(b,'es')),
  },{headers:{'Cache-Control':'public, max-age=86400'}});
}
