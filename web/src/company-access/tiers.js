export const labels={verified:'已核实办公室',mapped:'可靠地图标注',workplace:'有据企业工作地点',candidate:'未核实候选'};
export const colors={verified:'#12635d',mapped:'#b63d58',workplace:'#4d55a3',candidate:'#976717'};
const keys=Object.keys(labels);
export function tierInventory(base,osm,ov,refs,cached){
 const allowed=new Set(refs), candidates=cached.filter(r=>allowed.has(r.id));
 if(candidates.length!==refs.length||candidates.some(r=>!['pending','needs_review'].includes(r.review_status)||r.validation_status==='quarantined'))throw Error('Candidate reference mismatch');
 const rows=[...base.offices.features.map(({properties:r})=>({...r,tier:r.location_confidence==='verified'?'verified':'mapped'})),...osm,...ov,...candidates.map(r=>({...r,tier:'candidate',provider:'AMap'}))];
 if(new Set(rows.map(r=>r.id)).size!==rows.length||rows.some(r=>!keys.includes(r.tier)||!Number.isFinite(r.longitude)||!Number.isFinite(r.latitude)||!Array.isArray(r.reach_minutes)))throw Error('Invalid confidence inventory');
 return rows;
}
export function tierView(rows,limit,enabled){const n=limit==='all'?50:limit;
 const groups=Object.fromEntries(keys.map(k=>[k,[]]));
 for(const r of rows)if(r.reach_minutes.includes(n))groups[r.tier].push(r);
 return {groups,shown:keys.flatMap(k=>enabled.has(k)?groups[k]:[])};
}
const collection=features=>({type:'FeatureCollection',features});
const feature=r=>({type:'Feature',id:r.id,geometry:{type:'Point',coordinates:[r.longitude,r.latitude]},properties:{id:r.id}});
export class TierLayers{
 constructor(map,select,panOffset=()=>[0,0]){this.panOffset=panOffset;this.map=map;this.select=select;this.bound=new Set();this.data=new Map();this.revision=0;}
 setView(view,enabled,visible,key,hubs=[]){
  const m=this.map;if(!m.getStyle()||!m.getLayer('station-circle'))return;
  if(this.key!==key){this.revision++;this.key=key;}
  this.visible=visible;this.rows=new Map((visible?view.shown:[]).map(r=>[r.id,r]));
  const sync=(id,geo,options={},stamp=key)=>{
   const src=m.getSource(id);if(!src)m.addSource(id,{type:'geojson',data:geo,...options});
   else if(this.data.get(id)!==stamp)src.setData(geo);this.data.set(id,stamp);
  };
  const layer=(spec,show)=>{if(!m.getLayer(spec.id))m.addLayer(spec,'station-circle');m.setLayoutProperty(spec.id,'visibility',show?'visible':'none');};
  for(const k of ['candidate','mapped','verified','workplace']){
   const id='tier-'+k,show=visible&&enabled.has(k),rows=show?view.groups[k]:[];
   sync(id,collection(rows.map(feature)),{cluster:true,clusterRadius:42,clusterMaxZoom:14});
   for(const [suffix,isCluster] of [['cluster',true],['point',false]]){
    const lid=id+'-'+suffix;layer({id:lid,type:'circle',source:id,filter:isCluster?['has','point_count']:['!',['has','point_count']],paint:{'circle-color':colors[k],'circle-radius':isCluster?['step',['get','point_count'],14,10,18,50,23]:['interpolate',['linear'],['zoom'],9,5,15,7,17,9],'circle-stroke-width':k==='candidate'?2:1.5,'circle-stroke-color':k==='candidate'&&!isCluster?colors[k]:'#fff','circle-opacity':k==='candidate'&&!isCluster?0.2:0.95}},show);
    if(!this.bound.has(lid)){
     m.on('click',lid,async e=>{const p=e.features?.[0]?.properties;if(!p||!this.visible)return;
       // When layers overlap, only the topmost rendered point/cluster handles the click.
       if(e.point&&m.queryRenderedFeatures(e.point,{layers:keys.flatMap(t=>['point','cluster'].map(s=>'tier-'+t+'-'+s)).filter(l=>m.getLayer(l))})[0]?.layer.id!==lid)return;
       if(!isCluster){const r=this.rows.get(p.id);if(r){this.highlight(r.id,false);this.select(r);}return;}
       const src=m.getSource(id),rev=this.revision;try{const leaves=await src.getClusterLeaves(p.cluster_id,p.point_count,0);
       if(rev!==this.revision||src!==m.getSource(id))return;
       const offices=leaves.map(f=>this.rows.get(f.properties.id)).filter(Boolean);if(offices.length)this.select({kind:'cluster',tier:k,offices});}catch{/* obsolete cluster */}
     });m.on('mouseenter',lid,()=>{m.getCanvas().style.cursor='pointer';});m.on('mouseleave',lid,()=>{m.getCanvas().style.cursor='';});this.bound.add(lid);
    }
   }
   layer({id:id+'-count',type:'symbol',source:id,filter:['has','point_count'],layout:{'text-field':['to-string',['get','point_count']],'text-font':['Noto Sans Regular'],'text-size':13,'text-allow-overlap':true},paint:{'text-color':'#fff'}},show);
  }
  const hubIds=new Set(view.shown.filter(r=>r.tier!=='candidate').map(r=>r.hub_id).filter(Boolean));
  sync('tier-hubs',collection(hubs.filter(f=>hubIds.has(f.properties.hub_id)&&f.properties.hub_kind!=='spatial_cluster')));
  layer({id:'tier-hub-label',type:'symbol',source:'tier-hubs',minzoom:11,layout:{'text-field':['get','hub_name'],'text-font':['Noto Sans Regular'],'text-offset':[0,1.5],'text-size':11},paint:{'text-halo-color':'#fff','text-halo-width':2}},visible);
  sync('tier-selection',collection([]),{},'init');layer({id:'tier-selected',type:'circle',source:'tier-selection',paint:{'circle-radius':12,'circle-opacity':0,'circle-stroke-color':'#203748','circle-stroke-width':2}},visible||Boolean(this.inspected));this.paintSelection(this.inspected||this.rows.get(this.selected),false);
 }
 highlight(id,pan=true){this.inspected=null;this.paintSelection(this.rows?.get(id),pan);}
 inspect(r){this.inspected=Number.isFinite(r?.longitude)&&Number.isFinite(r?.latitude)&&r.kind!=='address'?r:null;this.paintSelection(this.inspected,true);}
 paintSelection(r,pan){this.selected=r?.id;if(this.map.getLayer('tier-selected'))this.map.setLayoutProperty('tier-selected','visibility',r?'visible':'none');this.map.getSource('tier-selection')?.setData(collection(r?[feature(r)]:[]));if(r&&pan)this.map.easeTo({center:[r.longitude,r.latitude],zoom:Math.max(this.map.getZoom(),15),offset:this.panOffset(),duration:450});}
 highlightCandidate(r){this.highlight(r.id);}
}
