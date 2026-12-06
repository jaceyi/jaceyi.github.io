(function(root){
  function shuffle(items,random=Math.random){const out=items.slice();for(let i=out.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[out[i],out[j]]=[out[j],out[i]];}return out;}
  function create(options){return {cards:shuffle(options).map((text,i)=>({id:i+1,text,open:false})),selected:null,phase:'pick',swapped:false};}
  function remaining(s){return s.cards.filter(c=>!c.open&&c.id!==s.selected);}
  function pick(s,id){if(s.phase!=='pick'||!s.cards.some(c=>c.id===id))return false;s.selected=id;s.phase=s.cards.length===2?'final':'reveal';return true;}
  function reveal(s,id){const c=s.cards.find(c=>c.id===id);if(s.phase!=='reveal'||!c||c.open||id===s.selected)return false;c.open=true;if(remaining(s).length===1)s.phase='final';return true;}
  function finish(s,swap){if(s.phase!=='final')return false;if(swap){s.selected=remaining(s)[0].id;s.swapped=true;}s.phase='done';s.cards.forEach(c=>c.open=true);return true;}
  function restore(raw,options){
    try{
      const saved=JSON.parse(raw),s=saved?.state;
      if(saved?.version!==1||!s||!Array.isArray(s.cards)||s.cards.length!==options.length||typeof s.swapped!=='boolean')return null;
      if(!s.cards.every((c,i)=>c&&c.id===i+1&&typeof c.text==='string'&&typeof c.open==='boolean'))return null;
      if(JSON.stringify(s.cards.map(c=>c.text).sort())!==JSON.stringify(options.slice().sort()))return null;
      const closed=s.cards.filter(c=>!c.open).length,selected=s.cards.find(c=>c.id===s.selected);
      if(s.phase==='pick'){if(s.selected!==null||closed!==s.cards.length||s.swapped)return null;}
      else if(!selected)return null;
      else if(s.phase==='done'){if(closed!==0)return null;}
      else if(!['reveal','final'].includes(s.phase)||selected.open||s.swapped||(s.phase==='final'?closed!==2:closed<3))return null;
      return s;
    }catch{return null;}
  }
  const api={shuffle,create,remaining,pick,reveal,finish,restore};if(typeof module!=='undefined')module.exports=api;else root.Game=api;
})(typeof window!=='undefined'?window:globalThis);
