const norm=s=>String(s??'').normalize('NFKC').replace(/\s/g,'');
export const officialSites={
  'way/165792123':{name:'上海中心大厦',street:'银城中路501号',doc:'tower'},
  'way/10691100':{name:'上海环球金融中心',street:'世纪大道100号',doc:'swfc'}
};
// Globally unique named physical anchor, plus an independently matched civic number.
// No proximity geocoding, cross-tower extrapolation or fallback to a park centroid.
export function matchCivic(c,allNamed,nearby,meters,receipts){
 const address=norm(c.address),eligible=/会计师事务所/.test(c.name)&&/\d+(?:室|层|楼)|[A-Z]座\d+/.test(address);
 if(!eligible)return {reason:'city_directory_missing_unit_or_identity'};
 const names=[...allNamed.keys()].filter(n=>n.length>=4&&address.includes(n));
 if(names.length!==1||allNamed.get(names[0]).length!==1)return {reason:'no_unique_named_footprint'};
 const f=allNamed.get(names[0])[0],p=f.properties,coordinates=f.geometry.coordinates;
 const id=p.osm_way_id?'way/'+p.osm_way_id:'relation/'+p.osm_id,name=names[0];
 const prefix=address.slice(0,address.indexOf(name)),m=prefix.match(/([\p{Script=Han}]{2,}(?:路|街|大道))([0-9]+号)$/u);
 if(!m)return {reason:'street_number_not_bound'};
 const street=m[1].split(/(?:新区|[区市])/).at(-1)+m[2];if(street.length<4)return {reason:'street_number_not_bound'};
 const tag=k=>(p.other_tags||'').match(new RegExp('"addr:'+k+'"=>"([^"]+)"'))?.[1];
 const official=officialSites[id],fromOfficial=official?.name===name&&official.street===street&&receipts[official.doc]?.state==='ok';
 const streetTag=tag('street'),numTag=tag('housenumber');
 const osm=streetTag&&numTag&&norm(streetTag+numTag).replace(/号$/,'')===street.replace(/号$/,'');
 const pins=nearby.filter(h=>norm(h.address).includes(street)&&norm(h.address).includes(name)).filter(h=>meters(coordinates,[+h.longitude_wgs84,+h.latitude_wgs84])<100);
 if(!fromOfficial&&!osm&&!pins.length)return {reason:'no_independent_street_building_anchor'};
 return {id,name,coordinates,pins:pins.map(p=>p.amap_poi_id),official:fromOfficial?official.doc:null};
}

