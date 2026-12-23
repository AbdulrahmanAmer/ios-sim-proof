const o={en:", ",ar:"، "},s="⁨",r="⁩",e=(a,n)=>a.filter(t=>!!t).map(t=>`${s}${t}${r}`).join(o[n.startsWith("ar")?"ar":"en"]);export{e as p};
