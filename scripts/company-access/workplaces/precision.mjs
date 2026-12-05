// An anchor must already be linked to the disclosed site by name, doorplate or named campus.
// Avoid assigning the nearest POI, a district centre or another company's address by proximity.
const ranks=['building','address','campus'];
export function locate(choices,pins,ways){
 for(const c of [...choices].sort((a,b)=>ranks.indexOf(a.precision)-ranks.indexOf(b.precision))){
   if(!ranks.includes(c.precision))throw Error('Unknown precision');
   const way=ways.get(c.ref),pin=pins.get(c.ref);
   if(way&&c.precision!=='campus')throw Error('Campus geometry is not a building');
   if(!way&&!pin)continue;
   const [longitude,latitude]=way?.coordinates||[pin.longitude,pin.latitude];
   if(!Number.isFinite(longitude)||!Number.isFinite(latitude)||longitude<120||longitude>123||latitude<30||latitude>32)continue;
   return {...c,longitude,latitude,anchor_label:way?.name||pin.company_name,anchor_source:way?'https://www.openstreetmap.org/way/'+way.way_id:pin.source_url||null};
 }
 return null;
}
