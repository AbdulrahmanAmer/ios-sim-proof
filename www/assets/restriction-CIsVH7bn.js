import{c as l,j as s,P as i,b as o,Q as u,a as d}from"./index-Nz__Ua63.js";/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const p=l("Check",[["path",{d:"M20 6 9 17l-5-5",key:"1gmf2c"}]]);function j({step:a,count:e,label:t,showLabel:n,className:c}){return s.jsxs("div",{className:o("lz-steps-wrap",c),role:"progressbar","aria-label":t,"aria-valuemin":1,"aria-valuemax":e,"aria-valuenow":a+1,children:[s.jsx("ol",{className:"lz-steps","aria-hidden":"true",children:Array.from({length:e},(x,r)=>s.jsxs("li",{className:r<a?"is-done":r===a?"is-now":void 0,children:[r>0?s.jsx("span",{className:"lz-steps__trail"}):null,s.jsx("span",{className:"lz-steps__paw",children:r<a?s.jsx(p,{strokeWidth:2.5}):s.jsx(i,{strokeWidth:2})})]},r))}),n?s.jsx("p",{children:t}):null]})}const h="/auth/account-restricted";function f(a,e){const t=u();d.useEffect(()=>{a&&(e(),t(h,{replace:!0,state:a}))},[a,e,t])}export{p as C,j as L,h as R,f as u};
